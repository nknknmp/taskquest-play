// ラリー編（漫画『おとなり』の脚本）。台本は ラリー編_ゲーム用.txt。
//
// scenario.js・chapter1.js のあと、layout.js のまえに 読みこむ。
//   ・山中の トレーラー集落（町の 北西の 林を 切り開く）と、トレーラーの 中の 地図
//   ・（あとで）ラリー編の 事件と せりふ
// 町の マスは 地図の 左上から 数えた 町全体の 座標（layout.js の 手直しが 済んだ あとの 座標）。
(function () {
  'use strict';
  const S = window.SCENARIO;

  // ---------- 道（Sprout Lands の 少し濃い草。縁・外の角・内側の角） ----------
  //   地図には ぜんぶ 'd' と 書いて、あとで autotile() が まわり 8マスを 見て 合う絵に 置きかえる。
  //   絵の名前は path_<番号>。番号は 上1・右2・下4・左8・右上16・右下32・左下64・左上128 の 足し算（ななめは 両どなりが 道のときだけ）
  // 道の まわりに 草の かたまりや 小石を ちらして、縁の まっすぐな 感じを なくす（歩くのは じゃましない 平たい物。毎回 同じ場所）
  const SIDE = ['tuft_small', 'tuft_pair', 'tuft_small', 'tuft', 'tuft', 'flower_white_small', 'tuft_pair', 'pebble', 'flower_yellow_small', 'tuft_small', 'tuft_pair'];
  function roadside(tiles, x0, y0, x1, y1) {
    const at = (x, y) => tiles[y] && tiles[y][x];
    const out = [];
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const here = at(x, y);
        if (here !== 'd' && here !== '.' && here !== 'F') continue;
        const near = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => at(x + dx, y + dy));
        const edge = here === 'd' ? near.some((c) => c === '.' || c === 'F') : near.includes('d');
        if (!edge) continue;
        const h = (Math.imul(x * 374761393 + y * 668265263, 1274126177) >>> 8) % 100;
        if (h < (here === 'd' ? 5 : 30)) out.push([here === 'd' ? (h % 4 ? 'tuft_small' : 'pebble') : SIDE[h % SIDE.length], x, y]);
      }
    }
    return out;
  }
  const pathCh = (mask) => String.fromCharCode(0x100 + mask);
  function autotile(m) {
    const src = m.tiles.map((r) => r.split(''));
    const H = src.length, W = src[0].length;
    // となりも 道か。地図の外へ 続くのと、下の 車道に 出る所は、縁を 付けない
    const on = (x, y) => x < 0 || y < 0 || x >= W || y >= H || src[y][x] === 'd' || (src[y][x] === '#' && y > 0 && src[y - 1][x] !== '.');
    m.tiles = src.map((r, y) => r.map((ch, x) => {
      if (ch !== 'd') return ch;
      const n = on(x, y - 1), e = on(x + 1, y), s = on(x, y + 1), w = on(x - 1, y);
      let mask = (n ? 1 : 0) + (e ? 2 : 0) + (s ? 4 : 0) + (w ? 8 : 0);
      if (n && e && on(x + 1, y - 1)) mask += 16;
      if (s && e && on(x + 1, y + 1)) mask += 32;
      if (s && w && on(x - 1, y + 1)) mask += 64;
      if (n && w && on(x - 1, y - 1)) mask += 128;
      S.legend[pathCh(mask)] = { img: 'path_' + mask };
      return pathCh(mask);
    }).join(''));
  }

  // ---------- 山中の トレーラー集落 ----------
  //   町の 北西（x 3〜30, y 1〜17）の 林を 切り開く。南の歩道（y 18）から 土の道（x 31〜33）を 北へ、
  //   y 7〜9 の 土の道を 西へ。道の 北に 3軒、南に 3軒。車で 来られる 舗装していない 道（ユーザー指示）
  //   入口（x 31〜33, y 17）には 門（event: ラリー編の 最初の 事件 lr1 が 解決する まで 入れない。札は 出さない）
  const TRAILERS = [
    ['trailer_a', 4, 1],   // コーディの 家（ドアは (6, 5)）
    ['trailer_b', 13, 1],
    ['trailer_e', 22, 1],
    ['trailer_d', 4, 10],
    ['trailer_f', 14, 10],
    ['trailer_c', 23, 10],
  ];
  const DOOR = (t) => [t[1] + 2, t[2] + 4];   // ドアの マス（絵の 左から 3マス目、上から 5段目）
  const L = window.LARRY_SCRIPT || {};
  const W = 'ラリー編';


  // ---------- ラリーの家の探索（おまけ。台本の「ラリーの家の探索」。場所ごとに 調べると 行が出る） ----------
  //   名前（台本の ＜…＞）→ 調べる所（faced tile の 範囲）。もとの look と同じ場所なら、もとの文のあとに つなげる
  const HOUSE_SPOTS = {
    'ラリーの部屋・ベッドの下': ['floor2', 2, 2, 1, 2], 'ラリーの部屋・サイドボードの引き出し': ['floor2', 3, 2], 'ラリーの部屋・机の引き出し': ['floor2', 5, 2],
    'ラリーの部屋・戸棚の中': ['floor2', 6, 2], 'ラリーの部屋・窓': ['floor2', 7, 3],
    '主寝室・鏡台': ['floor2', 1, 10, 1, 2], '主寝室・ダブルベッド': ['floor2', 4, 7, 2, 3], '主寝室・左のサイドボード': ['floor2', 3, 7, 1, 2], '主寝室・右のサイドボード': ['floor2', 6, 7, 1, 2], '主寝室・洋服ダンス': ['floor2', 1, 8, 2],
    '予備の部屋・洋服ダンス': ['floor2', 14, 8, 2], '予備の部屋・本棚': ['floor2', 16, 8, 2], '予備の部屋・ベッド': ['floor2', 19, 7, 1, 3], '予備の部屋・サイドボード': ['floor2', 18, 8],
    'バスルーム・トイレ': ['floor2', 18, 1], 'バスルーム・タオル': ['floor2', 14, 1], 'バスルーム・観葉植物': ['floor2', 19, 2], 'バスルーム・バスタブの足元': ['floor2', 17, 4],
    '2階廊下・床': ['floor2', 10, 7], '2階廊下・壁': ['floor2', 13, 9], '2階廊下・階段': ['floor2', 8, 11],
    '居間・暖炉': ['floor1', 5, 8, 2], '居間・テレビ': ['floor1', 3, 8, 2], '居間・ソファ': ['floor1', 2, 12, 3, 2], '居間・ローテーブル': ['floor1', 3, 10, 2, 2], '居間・本棚': ['floor1', 1, 8, 2], '居間・窓': ['floor1', 7, 8, 1, 2],
    '玄関・ドア': ['floor1', 9, 14, 3], '玄関・マット': ['floor1', 10, 13], '玄関・階段のそばの壁': ['floor1', 8, 2, 1, 3],
    '台所・冷蔵庫': ['floor1', 14, 2], '台所・蛇口': ['floor1', 15, 2], '台所・食器棚': ['floor1', 16, 2], '台所・バケツ': ['floor1', 17, 3], '台所・窓': ['floor1', 18, 2, 2],
    'ダイニング・テーブル': ['floor1', 15, 10, 3, 2],
  };
  S.maps.floor2.objects.push(['dresser', 1, 10]);   // 主寝室の鏡台（日記の引き出し）
  Object.entries(L._house || {}).forEach(([key, lines]) => {
    const sp = HOUSE_SPOTS[key];
    if (!sp) { console.warn('家の探索: 場所が決まっていない', key); return; }
    const [map, x, y, w = 1, h = 1] = sp;
    const m = S.maps[map];
    const ex = m.looks.find((l) => l.x === x && l.y === y && (l.w || 1) === w && (l.h || 1) === h && l.text);
    if (ex) { ex.lines = ex.text.map((t) => ['', t]).concat(lines); return; }
    m.looks.push({ x, y, w, h, lines });
  });

  // ---------- 事件（story: 1。1つの場所に つき 1つ）----------
  //   found: true … 町で 出くわす（しばらく 見つからないと 無線で 知らせる）／ chain: true … 前の 事件の すぐあとに 続く
  //   hint の 無線は 足した 行（台本の 末尾の 一覧に 載せる）
  const first = (id) => L[id][0][1];
  const rest = (id) => L[id].slice(1);
  const lr = [
    // ---------- オープニング（L0a〜L0h）。台本: ラリー編_ゲーム用.txt ----------
    { id: 'lr0a', title: 'この町に閉じ込められている', place: 'ラリーの家（2階）。調べる', lines: L.lr0a, groups: L._groups_lr0a, intro: { map: 'floor2', dark: true },
      inspect: { map: 'floor2', need: 3, after: '3つ調べたあと', points: [
        { key: '洗面台', x: 16, y: 1, w: 2 }, { key: 'バスタブまわり', x: 18, y: 4, w: 2, h: 2 }, { key: '廊下の窓', x: 13, y: 3 },
        { key: 'ベッド', x: 2, y: 2, h: 2 }, { key: '本棚', x: 6, y: 2 }, { key: '机', x: 4, y: 3 } ] } },
    { id: 'lr0w', chain: true, title: '出勤', place: '警察署（出勤する）', lines: L.lr0w, groups: L._groups_lr0w, enterStart: { map: 'police' }, approach: { map: 'town', x: 50, y: 14, w: 5, h: 2, key: '外に出たとき' } },
    { id: 'lr0b', chain: true, title: 'バーロー不動産', place: 'メインストリートのバーロー不動産（中）', lines: L.lr0b, groups: L._groups_lr0b, approach: { map: 'town', x: 17, y: 41, w: 5, h: 2, key: '外観' } },
    { id: 'lr0c', chain: true, radioBy: "ドロシー（無線）", radio: "ラリー、どこほっつき歩いてるの。署に戻りなさい。", title: '空振り', place: '警察署のラリーの机', lines: L.lr0c, desk: { map: 'police', x: 2, y: 10, w: 2, stand: { x: 2, y: 11, dir: 'up' } } },
    { id: 'lr0d', chain: true, radioBy: "", radio: "（……今夜は、飲まないとやってられない。バーに寄っていこう。）", time: 'evening', title: 'あきらめろよ', place: 'バー（アイアンホース）', lines: L.lr0d },
    { id: 'lr0e', chain: true, radioBy: "", radio: "（訴えるにしても、やり方が分からない。裁判所で聞いてみよう。）", title: '名簿', place: '裁判所の受付', lines: L.lr0e },
    { id: 'lr0e1', chain: true, radioBy: "", radio: "（名簿の番号に、署の電話からかけてみよう。）", title: '着手金', place: '警察署のラリーの机', lines: L.lr0e1, desk: { map: 'police', x: 2, y: 10, w: 2, stand: { x: 2, y: 11, dir: 'up' } } },
    { id: 'lr0e2', chain: true, radioBy: "", radio: "（弁護士を雇う金はない。……自分でやる手はないのか。本屋で調べてみよう。）", title: '弁護士はいらない', place: 'モール（本屋）', lines: L.lr0e2, gives: { books: ["弁護士はいらない　自分でできる訴訟","法廷で勝つ10の方法","悪い業者と戦う本","はじめての民事裁判","陪審員を味方につける話し方","法律用語の辞典"] } },
    { id: 'lr0e3', chain: true, radioBy: "", radio: "（買った本を読んでみよう。家の机に置いてある。）", time: 'night', title: '第1章', place: 'ラリーの家（2階の机）', lines: L.lr0e3, groups: L._groups_lr0e3, notice: { map: 'floor2', x: 4, y: 3 } },
    { id: 'lr0f', chain: true, radioBy: "", radio: "（建築士からの返事がない。署の机から、もう一度電話してみよう。）", title: 'それどころじゃねえ', place: '警察署のラリーの机（建築士に電話）', lines: L.lr0f, desk: { map: 'police', x: 2, y: 10, w: 2, choice: '建築士に電話をかける', stand: { x: 2, y: 11, dir: 'up' } } },
    { id: 'lr0g', chain: true, radioBy: "", radio: "（今夜は、もう家に帰ろう。）", time: 'night', title: '分け合える', place: 'ラリーの家（1階の居間）。調べる', lines: L.lr0g, groups: L._groups_lr0g, intro: { map: 'floor1' },
      inspect: { map: 'floor1', need: 2, after: '2つ調べたあと', points: [
        { key: '手帳', x: 3, y: 10, w: 3, h: 2 }, { key: '封筒', x: 15, y: 10, w: 3, h: 2 }, { key: '台所のバケツ', x: 14, y: 2, w: 3 } ] } },
    { id: 'lr0h', chain: true, radioBy: "", radio: "（……ひとりで戦うのは無理だ。だれか、一緒にやってくれる人はいないか。バーで聞いてみよう。）", time: 'night', title: '一人目', place: 'バー（アイアンホース）', lines: L.lr0h },
    { id: 'lr1', title: '万引きの苦情', place: 'スーパー（オスカー店長）', radioBy: 'ガイ（車でくる）', radio: first('lr1'), lines: rest('lr1') },
    { id: 'lr2', chain: true, title: '山のトレーラー', place: 'スーパー（となりのガイに話しかける）', stand: { map: 'mountain', x: 8, y: 9, dir: 'up' }, lines: L.lr2 },
    { id: 'lr3', found: true, title: '父親を待つ', place: 'コーディのトレーラーの中', radioBy: 'ロレッタ（無線）', radio: 'ロレッタよ。仕事じゃないんだけどね。あの山の中のコーディって子、どうなったの？', lines: L.lr3 },
    { id: 'lr4', found: true, title: 'もう一度訪ねる', place: 'コーディのトレーラーの中', radioBy: 'ロレッタ（無線）', radio: 'ロレッタよ。ねえ、コーディって子のお父さんは、もう帰ってきたの？', lines: L.lr4 },
    { id: 'lr5', chain: true, title: 'レストラン', place: 'ダイナー', radioBy: '', radio: '（ラリーはコーディを連れて、ダイナーへ行くことにした。）', lines: L.lr5 },
    { id: 'lr6a', chain: true, title: '掃除用具を貸す', place: 'ラリーの家（1階）', radioBy: '', radio: first('lr6a'), lines: rest('lr6a') },
    { id: 'lr6b', chain: true, title: '一緒に買い物', place: 'スーパー', radioBy: '', radio: L._radio_lr6b, lines: L.lr6b },
    { id: 'lr7', title: '床が抜けた', place: 'コーディのトレーラーの中', lines: L.lr7 },  // 洗剤を買ったあと。行き先は 明らかなので 無線は なし
    { id: 'lr8', found: true, title: 'バー「アイアンホース」', place: 'バーの中（メインストリートの東）', radioBy: 'ロレッタ（無線）', radio: 'ロレッタよ。コーディのお父さん、まだ見つからないの？夜になれば、バーにでもいるんじゃない？', lines: L.lr8 },
    { id: 'lr9', chain: true, title: '父親の帰宅', place: 'コーディのトレーラーの中', radioBy: '', radio: first('lr9'), lines: rest('lr9') },
    { id: 'lr10a', time: 'night', title: '散らかった夜', place: 'ラリーの家（探し回る）', lines: L.lr10a, search: { map: 'floor1', call1At: 12, call2At: 30, dawnAt: 70, wake: { map: 'floor2', x: 4, y: 4 }, marks: L._search_lr10a } },
    { id: 'lr10c', time: 'evening', endsDay: true, endsMsg: '（今日はもう寝よう。2階のベッドで寝られる。）', title: '説教', place: 'ラリーの家（コーディに話しかける）', lines: L.lr10c },
    { id: 'lr10b', time: 'morning', title: '今日の行き先', place: 'ラリーの家（コーディに話しかける）', lines: L.lr10b },
    { id: 'lr10', chain: true, title: 'ラリーの家の夜', place: 'ラリーの家（1階）', radioBy: '', radio: first('lr10'), lines: rest('lr10') },
    { id: 'lr11', time: 'night', title: '教会の爆発', place: '教会の前（メインストリートの西）', lines: L.lr11 },
    { id: 'lr11b', chain: true, title: 'コーディの説明', place: 'ラリーの家（1階）', radioBy: '', radio: first('lr11b'), lines: rest('lr11b') },
    { id: 'lr11c', chain: true, title: '署での伝聞', place: '警察署（ロレッタ）', radioBy: '', radio: L._radio_lr11c, lines: L.lr11c },
    { id: 'lr12a', title: 'パーティの招待状', place: 'ラリーの家（コーディに話しかける）', lines: L.lr12a },
    { id: 'lr12', title: 'ホームパーティ', place: 'リアムの家（住宅の通り）', lines: L.lr12 },
    { id: 'lr13', time: 'night', title: '片付けない居候', place: 'ラリーの家（1階）', lines: L.lr13 },
    { id: 'lr14a', chain: true, title: '車の中', place: 'ラリーの家の前の通り', radioBy: '', radio: first('lr14a'), lines: rest('lr14a') },
    { id: 'lr14b', chain: true, title: 'ジョージの部屋', place: 'ジョージの家（住宅の通りのれんがの家）', radioBy: '', radio: L._radio_lr14b, lines: L.lr14b },
    { id: 'lr15', title: '一週間後', place: 'ラリーの家（コーディに話しかける）', lines: L.lr15 },
    { id: 'lr16', found: true, title: '暇つぶし', place: 'コーディのトレーラーの中', radioBy: 'ロレッタ（無線）', radio: 'ロレッタよ。暇でしょ？あの山の子、元気にしてるのかしら。気になるわ。', lines: L.lr16 },
  ];
  if (L.lr1) {
    const byId = {};
    S.cases.forEach((c) => { byId[c.id] = c; });
    const mk = (c) => { const o = Object.assign({ story: 1, chap: W }, c); delete o.lines; delete o.groups; return o; };
    lr.forEach((c) => { S.events[c.id] = { lines: c.lines, groups: c.groups }; byId[c.id] = mk(c); });
    // 並び: 前の 単発 9件 → ラリー編（のこりの 単発4件を まぜる）。第1章（g…）は ここで 外す（データは 残す）
    const order = ['lr0a', 'lr0w', 'lr0b', 'fishfight', 'lr0c', 'lr0d', 'cans', 'lr0e', 'lr0e1', 'rabbit', 'lr0e2', 'lr0e3', 'book', 'lr0f', 'lr0g', 'lemonade', 'lr0h',
      'bigman', 'where', 'cuffs', 'shirt',
      'lr1', 'lr2', 'neighbors', 'lr3', 'ball', 'lr4', 'lr5', 'newspaper', 'lr6a', 'lr6b', 'lr7', 'pupil',
      'lr8', 'lr9', 'lr10', 'lr10a', 'lr10c', 'lr10b', 'lr11', 'lr11b', 'lr11c', 'lr12a', 'lr12', 'lr13', 'lr14a', 'lr14b', 'lr15', 'lr16'];
    S.cases = order.map((id) => byId[id]);
    // 序盤の事件の前に、ロレッタの私用の雑談無線が1本ずつ入る（コーディが出る前から、こういう人にしておく）
    (L._chat || []).forEach((t, i) => { const c = byId[['fishfight', 'cans', 'rabbit', 'book', 'lemonade', 'bigman'][i]]; if (c) c.chat = t; });
  }

  // ---------- 人（建物の 中。町の 中は 下の zone で 足す） ----------
  const npcs = (map, list) => list.forEach((n) => S.maps[map].npcs.push(n));
  const by = (name, extra) => (n) => n.name === name && !n.only && (!extra || extra(n));
  const cody = (id, x, y, dir, target) => Object.assign({ img: 'cody', x, y, dir: dir || 'down', name: 'コーディ', only: id }, target ? {} : { bystander: true, mark: false, talk: [['……']] });
  const bystander = (img, name, id, x, y, dir, voice) => ({ img, x, y, dir: dir || 'down', name, voice: voice || [], only: id, bystander: true, mark: false, talk: [['……']] });
  if (L.lr1) {
    // スーパー: 店主（オスカー店長）に 話しかけると lr1。ガイは そばに いる
    const oscar = S.maps.market.npcs.find(by('オスカー店長'));
    oscar.cases = (oscar.cases || []).concat(['lr1']);
    oscar.voice = (oscar.voice || []).concat('店主');
    npcs('market', [
      bystander('guy', 'ガイ', 'lr1', 11, 5, 'left', ['ガイ']),
      { img: 'guy', x: 11, y: 5, dir: 'left', name: 'ガイ', voice: ['ガイ'], only: 'lr2' },
      { img: 'bookman', x: 10, y: 10, dir: 'down', name: 'バイトの店員', voice: ['店員'], only: 'lr6b' },
      cody('lr6b', 11, 10, 'left', false),
    ]);
    // ダイナー: コーディに 話しかけると lr5。ウェイトレスと お客さん3人（怒りマークが ふえる）
    npcs('diner', [
      cody('lr5', 10, 10, 'down', true),
      bystander('betty', 'ウェイトレス', 'lr5', 12, 10, 'left', ['店員']),
      bystander('norm', 'お客さんA', 'lr5', 6, 10, 'right'),
      bystander('sal', 'お客さんB', 'lr5', 14, 7, 'down'),
      bystander('gus', 'お客さんC', 'lr5', 16, 10, 'left'),
    ]);
    // ラリーの家: コーディが いる
    ['lr6a', 'lr10', 'lr10c', 'lr10b', 'lr11b', 'lr12a', 'lr13'].forEach((id) => npcs('floor1', [cody(id, 10, 9, 'down', true)]));
    // lr15: コーディは 居間で ものを 集めて 歩き回っている（話しかけると 始まる）
    npcs('floor1', [Object.assign(cody('lr15', 2, 9, 'down', true), {
      walking: true,
      route: [{ x: 2, y: 9, wait: 1600, face: 'down' }, { x: 5, y: 9, wait: 1600, face: 'down' }, { x: 6, y: 11, wait: 1800, face: 'left' }, { x: 2, y: 10, wait: 1600, face: 'up' }],
    })]);
    // オープニングの人
    npcs('police', [bystander('guy', 'ガイ', ['lr0c', 'lr0f'], 5, 10, 'left', ['ガイ'])]);
    npcs('court', [{ img: 'clerk', x: 13, y: 4, dir: 'down', name: '書記官', cases: ['lr0e'], away: 'shirt', talk: [['ご用ですか？']] }]);   // 受付の書記官（裁判のあいだは 席を外す）
    // 警察署: ロレッタに 話しかけると lr11c
    const maggie = S.maps.police.npcs.find(by('ロレッタ巡査'));
    maggie.cases = (maggie.cases || []).concat(['lr11c']);
  }

  S.larry = {
    ground(g) {
      const fill = (x0, y0, x1, y1, c) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) g[y][x] = c; };
      // 山の中（トレーラー集落）は 別の地図 mountain。町の北は 林にして、3か所の入口だけ あける
      fill(34, 0, 36, 18, '.');         // 白い柵まで 草（すきまの『通れない 透明な ブロック』を なくす）
      fill(31, 0, 34, 20, '.');
      // 西の入口: 道を 北の端まで（車の道。山の地図の 集落へつづく）。まっすぐに せず、少し 曲げる
      [[31, 0, 34, 4], [30, 4, 33, 8], [31, 8, 34, 11], [32, 11, 35, 14], [31, 14, 34, 20]].forEach(([x0, y0, x1, y1]) => fill(x0, y0, x1, y1, 'd'));
      for (let x = 34; x < g[0].length; x++) if (x !== 47 && x !== 66) g[0][x] = 'F';   // 北の端は ふさぐ（入口 2か所は 家と家の すきま）
    },
    zone(z) {
      z.npcs = z.npcs || [];
      // 住宅街の 東の 2軒は くっついていて 通り抜けられないので、右の家（house_138 と その車道）を 1マス 右へ
      for (const o of z.objects) if (/^house_138/.test(o[0])) o[1] += 1;
      for (const l of z.looks) if (l.y === 13 && l.x >= 89 && l.x <= 98) l.x += 1;
      // 住宅街（y 18 より北）: 柵は 通りづらくするだけなので、全部 どかす（ユーザー指示）。山への入口に かかる木と、家と家の すきまの 小さい木も
      for (let i = z.objects.length - 1; i >= 0; i--) {
        const [n, ox, oy] = z.objects[i];
        if (/^(fence|recycle_bin|bush|basket_hoop)/.test(n) && oy < 18) z.objects.splice(i, 1);   // 柵・ごみ箱・植え込みは 通り道を ふさぐ
        else if (/^tree/.test(n) && n !== 'tree_big' && oy >= 4 && oy < 18) z.objects.splice(i, 1);
        else if (/^tree/.test(n) && oy <= 3 && ((ox >= 45 && ox <= 48) || (ox >= 64 && ox <= 67))) z.objects.splice(i, 1);
      }
      // バーの ドア（昼は閉まっている、の 札を はずして 入れるように）／ジョージの 家（れんがの 家）の ドア
      const dropLook = (x, y) => { const i = z.looks.findIndex((l) => l.x === x && l.y === y); if (i >= 0) z.looks.splice(i, 1); };
      dropLook(101, 40); dropLook(41, 13);
      z.warps.push({ x: 101, y: 40, to: 'bar', tx: 10, ty: 12, dir: 'up' });
      z.warps.push({ x: 41, y: 13, to: 'george', tx: 10, ty: 12, dir: 'up' });
      // モール（本屋とレンタルビデオ）。公園の南の空き地。ドアは (19, 71)
      // 空き地に置いてあった小物（ベンチなど）は、建物にかかるものをどかす
      const T0 = window.TOWN && window.TOWN.f;
      for (let i = z.objects.length - 1; i >= 0; i--) {
        const [n, ox, oy] = z.objects[i];
        const f = T0 && T0[n];
        const ow = f ? Math.ceil(f[2] / 32) : 1, oh = f ? Math.ceil(f[3] / 32) : 1;
        if (n === 'tree_big' || n === 'bball_court' || n === 'play_fort' || n === 'play_slide') continue;
        if (ox < 28 && ox + ow > 18 && oy < 72 && oy + oh > 64) z.objects.splice(i, 1);
      }
      z.objects.push(['bld_mall', 18, 64]);
      // バーロー不動産（モールの東どなり）。ドアは (24, 71)
      // バーロー不動産は メインストリートの 釣りえさ屋の場所（16, 32）。ドアは (19, 40)
      for (let i = z.objects.length - 1; i >= 0; i--) if (z.objects[i][0] === 'bld_bait') z.objects.splice(i, 1);
      dropLook(19, 40);
      z.objects.push(['bld_realty', 16, 32]);
      z.warps.push({ x: 19, y: 40, to: 'realty', tx: 10, ty: 12, dir: 'up' });
      // オープニングで 順に 開く 扉（イベントで 開く所なので 札は出さない）: 不動産屋 lr0a / バー lr0c / 裁判所 lr0d / モール lr0e1
      const doorText = ['（いまは 行く用事がない。）'];
      const workText = ['（出勤の時間だ。先に署へ行かないと。）'];
      [['lr0w', 19, 40], ['lr0c', 101, 40], ['lr0d', 65, 67], ['lr0e1', 19, 71]].forEach(([id, gx, gy]) => z.gates.push({ id, x: gx, y: gy, w: 1, h: 1, event: true, mark: false, text: id === 'lr0w' ? workText : doorText }));
      z.warps.push({ x: 19, y: 71, to: 'mall', tx: 10, ty: 12, dir: 'up' });
      // お隣の奥さん: ラリーの家の前にいて、家を売る話に 嫌味を言う
      z.npcs.push({ img: 'clara', x: 55, y: 15, dir: 'left', name: 'お隣の奥さん', mark: false, route: [{ x: 55, y: 15, wait: 2500, face: 'left' }, { x: 55, y: 17, wait: 800 }, { x: 59, y: 17, wait: 2500, face: 'up' }, { x: 59, y: 15, wait: 800 }, { x: 62, y: 16, wait: 1500, face: 'left' }, { x: 59, y: 15, wait: 600 }], talk: [['早く売れるといいわね。……その値段じゃ、無理でしょうけど。'], ['出ていくなら、挨拶くらいしてちょうだいね。']] });
      // 町の中の 人（コーディ・ガイ・リアム・ジェイミー）
      const tn = (id, img, name, x, y, dir, o) => z.npcs.push(Object.assign({ img, x, y, dir, name, only: id }, o || {}));
      const tby = (id, img, name, x, y, dir, voice) => z.npcs.push(bystander(img, name, id, x, y, dir, voice));
      tn('lr11', 'cody', 'コーディ', 9, 41, 'down');
      tby('lr11', 'liam', 'リアム', 7, 41, 'right', ['リアム']);
      tn('lr12', 'cody', 'コーディ', 53, 15, 'down');
      tby('lr12', 'jamie', 'ジェイミー', 55, 15, 'left', ['ジェイミー']);
      tn('lr14a', 'cody', 'コーディ', 50, 16, 'down');
    },
    after() {
      // ---------- 山の中（赤い道の網と、遠くに見えるトレーラー集落） ----------
      //   町の北の 3か所（西=車の道・家と家のすきま2か所）から 入る。集落は 木の向こうに 見えるだけ。
      //   集落への 土の道は、万引きの事件（lr1）が 終わるまで 門で とじている
      const MW = 80, MH = 46, SX = 2, SY = 2;
      const mt = Array.from({ length: MH }, () => Array(MW).fill('F'));
      const rect = (x0, y0, x1, y1, c) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (mt[y] && mt[y][x] !== undefined) mt[y][x] = c; };
      rect(5, 3, 35, 17, '.');           // 集落の 空き地（南の トレーラーの 前まで）
      // 道は「踏み固めて できた道」に 見えるよう、少しずつ 曲げて、太い所と 細い所を 作る（[x0, y0, x1, y1]）。となり合う 区切りは かならず 重ねる
      [
        // 集落の 道（東西）
        [5, 9, 35, 10], [9, 11, 15, 11], [22, 11, 28, 11], [31, 11, 35, 11],
        // 車の道（町の 西の入口から 集落へ）。12〜25 は 道をふさぐ木の 所なので 横に ずらさない
        [33, 12, 34, 15], [33, 16, 35, 27], [33, 28, 34, 30], [32, 31, 34, 33], [32, 34, 35, 35], [34, 36, 35, 39], [33, 40, 35, 45],
        // 山道（赤い道）
        [36, 26, 39, 27], [40, 27, 43, 28], [43, 26, 47, 27],
        // 集落のそばを とおる 山道
        [40, 6, 41, 9], [41, 10, 42, 13], [40, 14, 42, 16], [40, 17, 41, 21], [41, 22, 42, 24], [40, 25, 41, 27],
        // 北を まわる道
        [40, 6, 44, 7], [45, 5, 49, 6], [50, 5, 53, 7], [54, 7, 57, 8], [58, 6, 62, 7],
        // 東を 下る道
        [61, 6, 62, 11], [62, 12, 63, 15], [61, 16, 63, 18], [60, 19, 61, 24], [61, 25, 62, 28], [62, 29, 63, 32], [61, 33, 62, 38],
        [61, 36, 63, 37], [64, 37, 66, 38],
        // 中の入口（家と家のすきま）から
        [46, 28, 47, 30], [45, 31, 46, 34], [45, 35, 47, 37], [47, 38, 48, 41], [46, 42, 47, 45],
        // 東の入口から
        [65, 38, 66, 40], [64, 41, 66, 42], [65, 43, 66, 45],
      ].forEach(([x0, y0, x1, y1]) => rect(x0, y0, x1, y1, 'd'));
      rect(32, 3, 35, 8, 'F');           // 木で うめる所（ユーザーの指示）: 集落の 東の はし
      const mobj = [];
      for (let j = 0, y = 0; y <= MH - 3; y += 2, j++) {
        for (let x = -(j % 2); x < MW; x += 3) {
          let wood = true;
          for (let yy = y; yy < y + 3 && wood; yy++) for (let xx = Math.max(0, x); xx < Math.min(MW, x + 3); xx++) if (mt[yy][xx] !== 'F') { wood = false; break; }
          if (wood && x >= 0) mobj.push(['tree_big', x, y]);
        }
      }
      TRAILERS.forEach(([n, x, y]) => mobj.push([n, x + SX, y + SY]));
      // 木で うめる所（ユーザーが オレンジで 囲った所）。まわりの林と 同じ並び（2行ごと・3マス間隔・1行おきに 1マスずらす）で うめる。
      // 車の道に かかる木は、万引きの事件（lr1）が 終わると なくなる
      for (let j = 1; j <= 8; j++) {
        const y = j * 2;
        for (let k = 10; k <= 13; k++) {
          const x = 3 * k - (j % 2);
          if (x < 32 || x + 2 > 39 || mobj.some((o) => o[1] === x && o[2] === y)) continue;
          let road = false;
          for (let yy = y; yy < y + 3; yy++) for (let xx = x; xx < x + 3; xx++) if (mt[yy][xx] === 'd') road = true;
          mobj.push(road ? ['tree_big', x, y, { hideAfter: 'lr1' }] : ['tree_big', x, y]);
        }
      }
      // 集落への 車の道は、木が おいしげって 通れない（万引きの事件 lr1 が 終わると 木が なくなる）。
      // ここも まわりと 同じ並び（同じ密度）の 3本。道の まん中の 木だけでは 両はしを 通れてしまうので、
      // 枝葉の 下の 両はし（also）も 通れなくする
      [[32, 18], [35, 18]].forEach(([x, y]) => mobj.push(['tree_big', x, y, { hideAfter: 'lr1' }]));
      mobj.push(['tree_big', 33, 20, { hideAfter: 'lr1', also: [[0, 1], [2, 1]] }]);
      // 道が 曲がって できた すきまにも 木を 足す。並びを 左右に ずらして、道に かからない 所だけに 置く
      //   （道に 枝が かかると、通れるのに ふさがって 見える）。集落と 道をふさぐ木の まわりは 足さない
      for (let y = 0; y <= MH - 3; y += 2) {
        for (let x = 0; x + 3 <= MW; x++) {
          if ((x < 39 && y < 24) || mobj.some((o) => o[0] === 'tree_big' && o[2] === y && Math.abs(o[1] - x) < 3)) continue;
          let wood = true;
          for (let yy = y; yy < y + 3 && wood; yy++) for (let xx = x; xx < x + 3; xx++) if (mt[yy][xx] !== 'F') { wood = false; break; }
          if (wood) mobj.push(['tree_big', x, y]);
        }
      }
      mobj.push(...roadside(mt, 0, 0, MW, MH));
      const md = DOOR(TRAILERS[0]);
      const mwarps = [{ x: md[0] + SX, y: md[1] + SY, to: 'trailer', tx: 10, ty: 12, dir: 'up' }];
      const mlooks = TRAILERS.slice(1).map((t) => { const p = DOOR(t); return { x: p[0] + SX, y: p[1] + SY, text: ['留守のようだ。ドアは閉まっている。'] }; });
      S.maps.mountain = {
        bgm: 'outside',
        tile: 32,
        tiles: mt.map((r) => r.join('')),
        objects: mobj,
        warps: mwarps,
        looks: mlooks,
        gates: [],
        npcs: [
          bystander('cody', 'コーディ', 'lr2', 8, 8, 'down', []),
          bystander('guy', 'ガイ', 'lr2', 10, 10, 'left', ['ガイ']),
        ],
        edges: { down: [{ max: 40, to: 'town', tx: 32, ty: 1 }, { max: 56, to: 'town', tx: 47, ty: 1 }, { to: 'town', tx: 66, ty: 1 }] },
      };
      S.maps.town.edges = { up: [{ max: 40, to: 'mountain', tx: 34, ty: 44 }, { max: 56, to: 'mountain', tx: 47, ty: 44 }, { to: 'mountain', tx: 66, ty: 44 }] };
      S.maps.town.objects.push(...roadside(S.maps.town.tiles, 29, 1, 36, 18));
      autotile(S.maps.town);
      autotile(S.maps.mountain);
      const exitTo = DOOR(TRAILERS[0]);
      // コーディの トレーラーの 中（小さな 部屋を 画面の まん中に）
      const W = 21, H = 15;
      const t = Array.from({ length: H }, () => Array(W).fill('x'));
      for (let x = 6; x <= 14; x++) { t[2][x] = 'w'; t[3][x] = 'W'; for (let y = 4; y <= 12; y++) t[y][x] = 'f'; }
      t[13][10] = 'm';
      S.maps.trailer = {
        bgm: 'cozy',
        tiles: t.map((r) => r.join('')),
        objects: [
          ['kitchen_run', 6, 2],
          ['table', 8, 7], ['chair', 7, 8], ['chair', 11, 8],
          ['bed', 14, 6], ['dresser', 13, 4], ['plant', 6, 11],
          ['doormat', 10, 12],
        ],
        warps: [{ x: 10, y: 13, to: 'mountain', tx: exitTo[0] + SX, ty: exitTo[1] + SY + 1, dir: 'down' }],
        looks: [],
        npcs: [
          cody('lr3', 10, 6, 'down', true), cody('lr4', 10, 6, 'down', true), cody('lr7', 10, 6, 'down', true), cody('lr16', 10, 6, 'down', true),
          { img: 'arthur', x: 10, y: 6, dir: 'down', name: 'アーサー', only: 'lr9' }, cody('lr9', 11, 6, 'left', false),
        ],
      };
      // 部屋の 地図を 作る道具（小さな 部屋を 画面の まん中に）
      const room = (x0, x1, y0, y1, floor) => {
        const g = Array.from({ length: H }, () => Array(W).fill('x'));
        for (let x = x0; x <= x1; x++) { g[y0][x] = 'w'; g[y0 + 1][x] = 'W'; for (let y = y0 + 2; y <= y1; y++) g[y][x] = floor; }
        g[y1 + 1][10] = 'm';
        return g.map((r) => r.join(''));
      };
      // バー（アイアンホース）: カウンターと ブース。カイルと 客
      S.maps.bar = {
        bgm: 'shop',
        tiles: room(2, 18, 2, 12, 'f'),
        objects: [
          ['dn_counter', 3, 4], ['dn_stool', 4, 6], ['dn_stool', 6, 6], ['dn_stool', 8, 6], ['dn_stool', 10, 6], ['dn_stool', 12, 6],
          ['dn_booth', 3, 9], ['dn_booth', 14, 9], ['dn_jukebox', 17, 4], ['plant', 2, 11], ['doormat', 10, 12],
        ],
        warps: [{ x: 10, y: 13, to: 'town', tx: 101, ty: 41, dir: 'down' }],
        looks: [],
        npcs: [
          { img: 'kyle', x: 10, y: 9, dir: 'down', name: 'カイル', only: 'lr8' },
          bystander('walker', 'バーの客', 'lr8', 7, 10, 'right', ['バーの客']), bystander('gardener', 'バーの客', 'lr8', 13, 8, 'left', ['バーの客']), bystander('postman', 'バーの客', 'lr8', 8, 8, 'down', ['バーの客']),
          cody('lr8', 11, 9, 'left', false),
          // オープニング: ハンク（話しかける人）と 客
          { img: 'hank', x: 9, y: 4, dir: 'down', name: 'ハンク', cases: ['lr0d', 'lr0h'], reach: 2, talk: [['……いらっしゃい。']] },   // バーテンダー（カウンターの向こう。ずっといる）
          Object.assign({ img: 'walker', x: 6, y: 6, dir: 'up', name: '客（となりの男）', voice: ['客（となりの男）'], mark: false }, { talk: [['屋根の話なら、もう何度もしたよ。'], ['うちは、もうあきらめてる。']] }),
          Object.assign({ img: 'mom', x: 8, y: 6, dir: 'up', name: '客（奥の女）', voice: ['客（奥の女）'], mark: false }, { talk: [['台所の床がね、また沈んだのよ。'], ['直してもらうたびに、ひどくなるの。']] }),
          Object.assign({ img: 'gardener', x: 12, y: 6, dir: 'up', name: '客（別の男）', voice: ['客（別の男）'], mark: false }, { talk: [['サンシャイン工務店の名前は、この町じゃ大きな声で出さないほうがいい。']] }),
          Object.assign({ img: 'postman', x: 4, y: 6, dir: 'up', name: '客（カウンターの端の男）', voice: ['客（カウンターの端の男）'], mark: false }, { talk: [['判事の話は、ここだけにしてくれよ。']] }),
        ],
      };
      // バーロー不動産: カウンターと 机。バーロー
      S.maps.realty = {
        bgm: 'shop',
        tiles: room(2, 18, 2, 12, 'f'),
        objects: [
          ['dn_counter', 7, 6], ['desk', 14, 2], ['chair', 14, 4], ['bookshelf', 3, 2], ['bookshelf', 5, 2], ['plant', 2, 11], ['plant', 18, 11], ['doormat', 10, 12],
        ],
        warps: [{ x: 10, y: 13, to: 'town', tx: 19, ty: 41, dir: 'down' }],
        looks: [],
        npcs: [{ img: 'barlow', x: 10, y: 5, dir: 'down', name: 'バーロー', cases: ['lr0b'], reach: 3, talk: [['ご用でしたら、どうぞ。']] }],   // カウンターの向こう側。話が終わっても店にいる
      };
      // モール: 左が本屋、右がレンタルビデオ。店員は 1人
      S.maps.mall = {
        bgm: 'cozy',
        tiles: room(1, 19, 2, 12, 'f'),
        objects: [
          ['bookshelf', 2, 2], ['bookshelf', 4, 2], ['bookshelf', 6, 2], ['bookshelf', 8, 2],
          ['table', 4, 7],
          ['sm_shelf_a', 12, 2], ['sm_shelf_b', 14, 2], ['sm_shelf_c', 16, 2], ['sm_shelf_d', 18, 2],
          ['dn_counter', 12, 8], ['plant', 1, 11], ['plant', 19, 11], ['doormat', 10, 12],
        ],
        warps: [{ x: 10, y: 13, to: 'town', tx: 19, ty: 72, dir: 'down' }],
        looks: [
          { x: 2, y: 4, w: 8, text: ['本棚だ。法律・実用の札が下がっている。'] },
          { x: 12, y: 4, w: 8, text: ['レンタルビデオの棚だ。'] },
        ],
        npcs: [{ img: 'bookman', x: 11, y: 9, dir: 'down', name: 'モールの店員', voice: ['店員'], only: 'lr0e2', stay: true, talk: [['いらっしゃいませ。']] }],
      };
      // ジョージの 部屋（れんがの 家）
      S.maps.george = {
        bgm: 'home',
        tiles: room(5, 15, 2, 12, 'f'),
        objects: [
          ['bed', 6, 4], ['desk', 8, 2], ['chair', 9, 4], ['bookshelf', 11, 2], ['rug_big', 8, 8], ['plant', 14, 4], ['doormat', 10, 12],
        ],
        warps: [{ x: 10, y: 13, to: 'town', tx: 41, ty: 14, dir: 'down' }],
        looks: [],
        npcs: [{ img: 'george', x: 8, y: 7, dir: 'down', name: 'ジョージ', only: 'lr14b' }],
      };
      // 話しかけたときの 一言: 仮の「……」を、その場面で 本人が言うせりふに 置きかえる（言わない人は 一言を 決めておく）
      const FALLBACK = {
        'diner|お客さんA|lr5': ['あの警官、声が大きいな。'],
        'diner|お客さんB|lr5': ['食事のときくらい、静かにしてほしいわね。'],
        'diner|お客さんC|lr5': ['この町が嫌なら、帰ればいいのに。'],
        'market|コーディ|lr6b': ['（店員の顔を、ちらちら見ている。）'],
        'trailer|コーディ|lr9': ['（おびえた顔で、父親の方を見ている。）'],
      };
      const seenCount = {};
      Object.entries(S.maps).forEach(([mk, m]) => (m.npcs || []).forEach((n) => {
        if (!n.bystander || JSON.stringify(n.talk) !== '[["……"]]') return;
        const ids = [].concat(n.only || []);
        const key = mk + '|' + n.name + '|' + ids[0];
        if (FALLBACK[key]) { n.talk = [FALLBACK[key]]; return; }
        const said = [];
        ids.forEach((id) => ((S.events[id] || {}).lines || []).forEach((l) => { if (l[0] === n.name || (n.voice || []).includes(l[0])) said.push(l[1]); }));
        if (!said.length) return;
        const i = (seenCount[key] = (seenCount[key] || 0) + 1) - 1;   // 同じ名前が 何人かいるときは ずらす
        const a = said[i % said.length], b2 = said[(i + 3) % said.length];
        n.talk = a === b2 ? [[a]] : [[a], [b2]];   // 1行しか言わない人は 同じ文を 2回ならべない
      }));
    },
  };
})();
