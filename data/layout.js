// 町の外を 1枚の地図にする。
// scenario.js の maps.street（住宅）・maps.town（メインストリート）・maps.park（公園の通り）は
// 「地区の部品」で、中の x, y は地区の中のマス。ここで切り分けて並べ、maps.town 1枚にする。
//
//                 住宅（ラリーの家）
//                       │
//   教会・えさ屋・スタンド・ダイナー ─┼─ 警察署・スーパー・バー
//                       │
//                 公園・学校 │ 裁判所
//
// 守ること: 道はどこでも同じ向きでつながる（画面の切り替えで向きが変わらない）。
(function () {
  'use strict';
  const S = window.SCENARIO;
  const src = { street: S.maps.street, town: S.maps.town, park: S.maps.park };

  const W = 110;
  const H = 82;
  const ROAD_X = 52;   // 縦の道の左はしのマス（はば 9: 歩道2 + 車道5 + 歩道2）
  const ROAD_W = 9;

  // 切り分け方: [地区の中の x0, x1（x1 は含まない）, 町の x0]。dy は町の y = 地区の y + dy
  const PARTS = {
    street: { dy: 0, segs: [[0, 64, 36]] },
    town: {
      dy: 26, top: 2, // 上の 2行は住宅の通りと重なるので使わない
      segs: [
        [3, 15, 2],    // 教会
        [25, 34, 14],  // えさ屋
        [34, 50, 26],  // ガソリンスタンド（えさ屋との間の 3マスが抜け道A）
        [15, 25, 42],  // ダイナー（十字路のすぐ西）
        [84, 94, 61],  // 警察署（十字路のすぐ東）
        [63, 84, 74],  // スーパー（警察署との間の 3マスが抜け道B）
        [50, 63, 95],  // 路地とバー
      ],
    },
    park: { dy: 54, segs: [[0, 43, 9], [43, 56, 61]] }, // 学校と裁判所の間を縦の道が通る
  };
  const segOf = (key, x) => PARTS[key].segs.find((s) => x >= s[0] && x < s[1]);
  // 地区の x → 町の x（切れはしの外は左どなりの切れはしのずれを使う）
  function toX(key, x) {
    const s = segOf(key, x) || PARTS[key].segs.find((p) => p[0] >= x) || PARTS[key].segs[0];
    return x - s[0] + s[2];
  }
  const toY = (key, y) => y + PARTS[key].dy;
  const move = (key, o) => Object.assign({}, o, { x: toX(key, o.x), y: toY(key, o.y) });

  // ---------- 地区の中の手直し（並べかえに合わせて） ----------
  const town = src.town;
  const named = (name) => town.npcs.find((n) => n.name === name);
  // （座標はどれも地区の中のマス）
  // 大男は消火栓に怒っているので一緒に警察署の前へ
  Object.assign(named('大男'), { x: 84 });
  Object.assign(named('買い物帰りの人'), { x: 87, dir: 'left' });
  town.objects.forEach((o) => {
    if (o[0] === 'hydrant' && o[1] === 84) o[1] = 85;
    if (o[0] === 'car_police') o[1] = 89;           // パトカーは警察署の玄関の右
  });
  town.looks.forEach((l) => { if (l.x === 80 && l.y === 16) l.x = 89; });

  // ---------- 地面 ----------
  const g = Array.from({ length: H }, () => Array(W).fill('F')); // F = 林（通れない）
  const fill = (x0, y0, x1, y1, c) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) g[y][x] = c; };
  Object.entries(PARTS).forEach(([key, part]) => {
    const m = src[key];
    part.segs.forEach(([a, b, at]) => {
      for (let y = part.top || 0; y < m.tiles.length; y++) {
        for (let x = a; x < b; x++) g[toY(key, y)][at + x - a] = m.tiles[y][x];
      }
    });
  });
  // メインストリートのすきま（抜け道の所）と縦の道のまわりは、同じ行の舗装でうめる
  for (let y = 28; y < 54; y++) {
    const c = town.tiles[y - 26][90];
    fill(23, y, 26, y + 1, c);
    fill(71, y, 74, y + 1, c);
  }
  for (let y = 72; y < 82; y++) fill(ROAD_X, y, ROAD_X + ROAD_W, y + 1, src.park.tiles[y - 54][52]);
  // 3本の車道と歩道は地図のはしまで伸ばす（町の外へ続いていく。車ははしで出入りする）
  [[0, src.street], [26, town], [54, src.park]].forEach(([dy, m]) => {
    for (let y = 18; y <= 26; y++) {
      const c = m.tiles[y][m.tiles[y].length - 1];
      for (let x = 0; x < W; x++) if (g[y + dy][x] === 'F') g[y + dy][x] = c;
    }
  });
  // 縦の道より東は、建物の裏から回りこめないように住宅との境目をふさぐ（通れるのは抜け道B と E だけ）
  // [左はし, はば]。71 = 警察署の横（抜け道B）、105 = バーの横（抜け道E。柵をどかしただけ）
  const EXITS = [[71, 3], [105, 5]];
  const isExit = (x) => EXITS.some(([e, w]) => x >= e && x < e + w);
  fill(105, 27, 110, 29, '.');
  for (let y = 27; y < 29; y++) for (let x = ROAD_X + ROAD_W; x < W; x++) if (!isExit(x)) g[y][x] = 'F';
  // 抜け道A: 住宅の下の草地を西へ（その先はえさ屋とスタンドの間を南へ）
  fill(23, 27, 36, 28, '.');
  // 縦の道（住宅の通り → 十字路 → 公園の通り）
  const V = ['1', '2', '#', '#', '|', '#', '#', '3', '4'];
  const vertical = (y0, y1) => { for (let y = y0; y < y1; y++) V.forEach((c, i) => { g[y][ROAD_X + i] = c; }); };
  vertical(27, 44);
  vertical(53, 72);
  // 交差する所は車道のはばだけ歩道を切る
  [25, 26, 44, 45, 51, 52, 72, 73].forEach((y) => fill(ROAD_X + 2, y, ROAD_X + 7, y + 1, '#'));

  // ---------- 置き物 ----------
  const isTree = (n) => /^(tree|dw_fir)/.test(n);
  const widthOf = (n) => { const f = window.TOWN && window.TOWN.f[n]; return f ? f[2] / 32 : 3; };
  // 抜け道と切れ目にかかる木は置かない（地区の中の x で）
  const CUTS = { street: [], town: [15, 25, 34, 50, 61, 63, 84, 94], park: [23.5, 43, 54.2] };
  const objects = [];
  Object.keys(PARTS).forEach((key) => {
    src[key].objects.forEach(([name, x, y]) => {
      if (!segOf(key, x)) return;
      if (isTree(name) && CUTS[key].some((c) => x < c + 1.2 && x + widthOf(name) > c - 1.2)) return;
      if (key === 'town' && name === 'tree_big' && y < 2) {  // 並木は 1列だけ。バーより後ろに
        if (y === 0) objects.push([name, toX(key, x), 28]);
        return;
      }
      if (toX(key, x) >= ROAD_X - 2 && toX(key, x) < ROAD_X + ROAD_W && isTree(name)) return;
      objects.push([name, toX(key, x), toY(key, y)]);
    });
  });
  // 山中の 集落（larry.js）: 林を 切り開く（木を 置く前に）
  if (S.larry && S.larry.ground) S.larry.ground(g);
  // 林の木（F の所にならべる。通り道にはかけない）
  for (let j = 0, y = 0; y <= H - 3; y += 2, j++) {
    for (let x = -(j % 2); x < W; x += 3) {
      let wood = true;
      for (let yy = y; yy < y + 3 && wood; yy++) for (let xx = Math.max(0, x); xx < Math.min(W, x + 3); xx++) if (g[yy][xx] !== 'F') { wood = false; break; }
      if (wood && x >= 0) objects.push(['tree_big', x, y]);
    }
  }

  // 通れない境目は柵を立てて見えるようにする
  for (let x = ROAD_X + ROAD_W; x < W; x++) if (!isExit(x)) objects.push(['fence_picket_brown', x, 27]);

  // ---------- 出入り口・調べる所・車・人・鍵 ----------
  const all = (field) => Object.keys(PARTS).flatMap((key) => (src[key][field] || []).map((o) => [key, o]));
  const warps = all('warps').map(([key, w]) => move(key, w));
  const looks = all('looks').map(([key, l]) => move(key, l));
  const traffic = all('traffic').map(([key, lane]) => ({
    rows: lane.rows.map((y) => toY(key, y)),
    dir: lane.dir,
    cars: lane.cars.map((c) => Object.assign({}, c, { x: toX(key, c.x) })),
  }));
  const route = (key, list) => list && list.map((p) => move(key, p));
  const npcs = all('npcs').map(([key, n]) => {
    const o = move(key, n);
    if (n.route) o.route = route(key, n.route);
    if (n.after) o.after = n.after.map((a) => (a.route ? Object.assign({}, a, { route: route(key, a.route) }) : a));
    return o;
  });
  const gates = all('gates').map(([key, gt]) => move(key, gt));
  // 抜け道B は住宅の鍵の東側に出るので、同じ鍵のバーを置く（part が違うバーは別々に描く）
  const east = gates.find((gt) => gt.id === 'east');
  EXITS.forEach(([x, w], i) => gates.push(Object.assign({}, east, { part: 'exit' + i, x, y: 28, w, h: 1, mark: true })));

  // 山中の 集落（larry.js）: トレーラー・出入り口・人・門を 足す
  if (S.larry && S.larry.zone) S.larry.zone({ objects, warps, looks, npcs, gates });
  S.maps.town = { bgm: 'outside', tile: 32, tiles: g.map((row) => row.join('')), objects, warps, looks, traffic, npcs, gates };
  delete S.maps.street;
  delete S.maps.park;

  // 室内の出口と、最初の場所を町のマスに直す
  const OLD = { street: 'street', town: 'town', park: 'park' };
  Object.entries(S.maps).forEach(([key, m]) => {
    if (key === 'town') return;
    (m.warps || []).forEach((w) => {
      const part = OLD[w.to];
      if (part) Object.assign(w, { to: 'town', tx: toX(part, w.tx), ty: toY(part, w.ty) });
    });
  });
  // 室内の出入り口（下の壁の 'm'）には、すぐ内側の床に玄関マットを敷く
  Object.values(S.maps).forEach((m) => {
    (m.tiles || []).forEach((row, y) => {
      const x = row.indexOf('m');
      if (x >= 0 && y > 0) m.objects = (m.objects || []).concat([['doormat', x, y - 1]]);
    });
  });
  // 山中の 集落の 中の 地図など（larry.js）。町の マスへの 直しが 済んだあとに 足す
  if (S.larry && S.larry.after) S.larry.after();
  S.town = { toX, toY }; // テスト用
})();
