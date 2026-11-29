// ゲームの仕組み。物語や地図は data/scenario.js に書く（ここは直さなくてよい）。
(function () {
  'use strict';
  // 1マスの大きさ。室内は 16（2倍で表示）、町（地図に tile: 32）は 32（その半分の倍率で表示して マスの見た目の大きさを そろえる）
  let T = 16;
  const SC = window.SCENARIO;
  const SAVE_KEY = 'tq_save';
  const STEP_MS = 170;
  const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
  const ROW = { down: 0, left: 1, right: 2, up: 3 };
  const BACK = { up: 'down', down: 'up', left: 'right', right: 'left' };

  const canvas = document.getElementById('view');
  const ctx = canvas.getContext('2d');
  const dialog = document.getElementById('dialog');

  // ---------- 絵（無いときは 色の四角で代わりに描く） ----------
  const FALLBACK = { grass: '#c0d470', partition: '#5c4648', sidewalk: '#c4c0b6', road: '#5c5c64', road_line: '#8a8248', floor_wood: '#b98a5a', wall_top: '#d8ccb0', wall_bottom: '#c8bc9c', mat: '#963c3c' };
  // 絵は 2枚: 室内（window.ATLAS）と 町（window.TOWN）。地図の tile で 使い分ける
  [window.ATLAS, window.TOWN].forEach((a) => {
    if (!a) return;
    const img = new Image();
    img.onload = () => { a.sheet = img; };
    img.src = a.src;
  });
  const artOf = (m) => (m.tile === 32 ? window.TOWN : window.ATLAS) || { f: {}, meta: {} };
  const frameIn = (a, name) => (a && a.sheet && a.f[name]) || null;
  const frame = (name) => frameIn(artOf(map()), name);

  // ---------- セーブ ----------
  // アプリでは本体に保存する（ネット版と内蔵版のどちらを開いても同じセーブになる）
  const storage = window.Android && window.Android.getSave
    ? { get: () => window.Android.getSave(), set: (v) => window.Android.setSave(v) }
    : { get: () => localStorage.getItem(SAVE_KEY), set: (v) => localStorage.setItem(SAVE_KEY, v) };
  const fresh = () => ({ v: SC.version, map: SC.start.map, x: SC.start.x, y: SC.start.y, dir: SC.start.dir || 'down', spent: 0, opened: {}, earned: 0, tasks: [] });
  let save = fresh();
  try {
    const raw = JSON.parse(storage.get() || 'null');
    if (raw) {
      save = Object.assign(fresh(), raw);
      // 地図を作り直したとき（version が違う・地図が無い）は 場所だけ最初に戻す（ポイントやタスクは残す）
      if (raw.v !== SC.version || !SC.maps[save.map]) Object.assign(save, { v: SC.version, map: SC.start.map, x: SC.start.x, y: SC.start.y });
    }
  } catch (e) { /* こわれていたら 最初から */ }
  const store = () => storage.set(JSON.stringify(save));

  // 使えるポイント = TaskLog の合計 + ゲーム内のタスクでためた分 − 使った分
  const available = () => Math.max(0, Points.total + save.earned - save.spent);
  function showPoints() {
    document.getElementById('points').textContent = available() + ' pt';
    document.getElementById('nolink').hidden = Points.linked;
  }

  // ---------- 地図 ----------
  const map = () => SC.maps[save.map];
  const tileAt = (x, y) => {
    const row = map().tiles[y];
    return row && x >= 0 && x < row.length ? SC.legend[row[x]] : null;
  };
  const warpAt = (x, y) => (map().warps || []).find((w) => w.x === x && w.y === y);
  // ---------- 事件（順番に 1件ずつ。中身は scenario.js の cases と events） ----------
  const currentCase = () => (SC.cases || []).find((c) => !save.opened[c.id]) || null;
  // only: '事件名' の人は その事件のときだけ いる（stay: true なら 解決後も 残る）
  const present = (n) => {
    if (!n.only) return true;
    const cur = currentCase();
    return (cur && cur.id === n.only) || (!!n.stay && !!save.opened[n.only]);
  };
  const people = (m) => (m.npcs || []).filter(present);
  // この人に話しかけると 始まる事件（いまの事件の 相手でなければ null）
  const eventOf = (n) => {
    const cur = currentCase();
    return cur && (n.only === cur.id || (n.cases || []).includes(cur.id)) && SC.events[cur.id] ? cur.id : null;
  };
  // いまの事件の 目撃者（cases の witness.who が その人の名前）。事件の相手には しない
  const witnessCase = (n) => {
    const cur = currentCase();
    return cur && cur.witness && cur.witness.who === n.name && people(map()).includes(n) ? cur : null;
  };
  function witnessOnMap(c) {
    return c.witness ? people(map()).find((n) => n.name === c.witness.who) : null;
  }
  // 目撃者の説明（2〜3言）。聞いたことは save.heard に残る
  function tellWitness(c, w, done) {
    save.heard = save.heard || {};
    save.heard[c.id] = true;
    store();
    say(w.name + '【目撃者】', c.witness.lines, done, [w]);
  }
  const npcAt = (x, y) => people(map()).find((n) => n.x === x && n.y === y);
  const inRect = (x, y, rx, ry, w, h) => x >= rx && x < rx + w && y >= ry && y < ry + h;
  const gateAt = (x, y) => (map().gates || []).find((g) => !save.opened[g.id] && inRect(x, y, g.x, g.y, g.w || 1, g.h || 1));
  function objectBlocks(x, y) {
    return (map().objects || []).some(([name, ox, oy]) => {
      const m = artOf(map()).meta[name];
      // 町の物は 通れないマスを 1つずつ（cells）、室内の物は 四角（solid）で 決めてある
      if (m && m.cells) return m.cells.some(([cx, cy]) => x === ox + cx && y === oy + cy);
      if (!m || !m.solid) return false;
      const [l, t, r, b] = m.solid;
      if ((m.open || []).some(([px, py]) => x === ox + px && y === oy + py)) return false;
      return x >= ox + l && x <= ox + r && y >= oy + t && y <= oy + b;
    });
  }
  function passable(x, y) {
    const tile = tileAt(x, y);
    if (!tile || gateAt(x, y) || npcAt(x, y) || Life.carAt(map(), x, y)) return false;
    if (warpAt(x, y)) return true;
    return !tile.solid && !objectBlocks(x, y);
  }

  // ---------- 勝手に動くもの（車と 人。仕組みは life.js） ----------
  const carFrame = (name) => frame(name);
  // 主人公が いるマス（歩いている途中は 前と先の 両方）
  const heroCells = () => (walk ? [[save.x, save.y], [walk.fx, walk.fy]] : [[save.x, save.y]]);
  function npcCanStep(x, y, self) {
    const tile = tileAt(x, y);
    if (!tile || tile.solid || gateAt(x, y) || warpAt(x, y) || objectBlocks(x, y)) return false;
    if (heroCells().some(([hx, hy]) => hx === x && hy === y)) return false;
    return !people(map()).some((n) => n !== self && n.x === x && n.y === y);
  }
  let lastTick = 0;
  let livingMap = null;
  function live(now) {
    const m = map();
    const dt = Math.min(0.05, (now - (lastTick || now)) / 1000); // アプリに戻った直後に 飛ばないように
    lastTick = now;
    const art = artOf(m);
    if (m.traffic && art.sheet) {
      if (livingMap !== m) {
        livingMap = m;
        Life.clearOf(m, save.x, save.y, carFrame);
      }
      Life.updateCars(m, dt, heroCells(), carFrame);
    } else if (!m.traffic) livingMap = null;
    people(m).forEach((n) => Life.updateNpc(n, now, save.opened, !!talking, npcCanStep));
  }

  // ---------- 会話 ----------
  let talking = null; // { lines, i, name, done }
  let choosing = false;
  // 文字は 1文字ずつ出す。出ている途中のタップは 全部表示、出きったあとのタップで 次へ
  const TYPE_MS = 45;
  const WAIT_MS = 300; // 出きってから この間のタップは 無視する（連打で飛ばさないように）
  let typing = null; // { el, text, n, timer }
  let shownAt = 0;

  function finishTyping() {
    if (!typing) return;
    clearInterval(typing.timer);
    typing.el.textContent = typing.text;
    typing = null;
    shownAt = performance.now();
    dialog.classList.add('ready');
  }
  function type(el, text) {
    if (typing) clearInterval(typing.timer);
    dialog.classList.remove('ready');
    typing = { el, text, n: 0 };
    typing.timer = setInterval(() => {
      typing.n += 1;
      el.textContent = text.slice(0, typing.n);
      if (typing.n >= text.length) finishTyping();
    }, TYPE_MS);
  }

  // ---------- いま 話している人 ----------
  // 名前から 画面の人を さがす。見つかった人は 跳ねて、頭の上に 吹き出しが出る
  //   'ラリー' … 主人公／'2人' … いまの事件の相手 全員／'ドロシー' は 「ドロシー（受付）」にも当たる
  //   npcs の voice: ['別の呼び名'] にも当たる。'ドロシー（無線）' や 電話の声は 画面にいないので だれも跳ねない
  let speakers = [];
  function speakersOf(name) {
    if (!name) return [];
    if (name === 'ラリー') return ['hero'];
    const here = people(map()).filter((n) => !n.critter);
    if (name === '2人') return here.filter((n) => eventOf(n));
    const exact = here.filter((n) => n.name === name || (n.voice || []).includes(name));
    return exact.length ? exact : here.filter((n) => n.name.replace(/（.*）$/, '') === name).slice(0, 1);
  }
  // 画面にいない声には 印をつける
  const label = (name) => (/（無線）$/.test(name) ? '📻 ' + name : /^電話の/.test(name) ? '📞 ' + name : name);

  function render(name, text, choices, who) {
    speakers = who || speakersOf(name);
    dialog.innerHTML = '';
    const box = document.createElement('div');
    box.className = 'box';
    if (name) {
      const n = document.createElement('div');
      n.className = 'name';
      n.textContent = label(name);
      box.appendChild(n);
    }
    const p = document.createElement('p');
    box.appendChild(p);
    (choices || []).forEach(([label, fn]) => {
      const b = document.createElement('button');
      b.className = 'choice';
      b.textContent = label;
      // この ボタンの上で 指を下ろしたときだけ 選ぶ（前のタップが 選択肢に当たらないように）
      let armed = false;
      b.addEventListener('pointerdown', (e) => { e.stopPropagation(); armed = true; });
      b.addEventListener('click', (e) => { e.stopPropagation(); if (armed) { Sound.sfx('select'); fn(); } });
      b.dataset.choice = label;
      box.appendChild(b);
    });
    dialog.appendChild(box);
    dialog.classList.add('show');
    document.body.classList.add('talking');
    type(p, text);
    if (choices) finishTyping();
  }
  function close() {
    finishTyping();
    talking = null;
    choosing = false;
    speakers = [];
    dialog.classList.remove('show');
    document.body.classList.remove('talking');
  }
  function say(name, lines, done, who) {
    talking = { name, lines: [].concat(lines), i: 0, done, who };
    render(name, talking.lines[0], null, who);
  }
  function next() {
    if (!talking || choosing) return;
    if (typing) return finishTyping();
    if (performance.now() - shownAt < WAIT_MS) return;
    Sound.sfx('talk');
    talking.i += 1;
    if (talking.i < talking.lines.length) return render(talking.name, talking.lines[talking.i], null, talking.who);
    const done = talking.done;
    close();
    if (done) done();
  }
  // click ではなく pointerdown。click だと A を押した同じタップが 出たばかりの枠に当たって 1つ目が飛ぶ
  dialog.addEventListener('pointerdown', (e) => { e.preventDefault(); next(); });

  // ---------- タスクロック ----------
  // 必要な pt。決まっていなければ 1〜3 の どれかを選んで 覚えておく（開けるまで 同じ）
  function costOf(g) {
    if (g.cost) return g.cost;
    save.costs = save.costs || {};
    if (!save.costs[g.id]) {
      save.costs[g.id] = 1 + Math.floor(Math.random() * 3);
      store();
    }
    return save.costs[g.id];
  }
  // ロックされている所の バー（黄色と黒の しま）。横長なら 横向き、そうでなければ 縦向き
  function drawLocks(m, cx, cy) {
    const groups = {};
    (m.gates || []).filter((g) => !save.opened[g.id]).forEach((g) => {
      const r = groups[g.id] || (groups[g.id] = { x0: g.x, y0: g.y, x1: g.x + (g.w || 1), y1: g.y + (g.h || 1), sign: null, gate: g });
      Object.assign(r, { x0: Math.min(r.x0, g.x), y0: Math.min(r.y0, g.y), x1: Math.max(r.x1, g.x + (g.w || 1)), y1: Math.max(r.y1, g.y + (g.h || 1)) });
      if (g.mark !== false) r.sign = g;
    });
    const u = T / 16;
    Object.values(groups).forEach((r) => {
      const flat = r.x1 - r.x0 >= r.y1 - r.y0;
      const thick = 5 * u;
      const bx = flat ? r.x0 * T - cx : Math.round(((r.x0 + r.x1) / 2) * T - thick / 2) - cx;
      const by = flat ? Math.round(((r.y0 + r.y1) / 2) * T - thick / 2) - cy : r.y0 * T - cy;
      const len = (flat ? r.x1 - r.x0 : r.y1 - r.y0) * T;
      const rect = (a, b, l, t, color) => { // a: バーに沿った位置、b: 太さ方向
        ctx.fillStyle = color;
        if (flat) ctx.fillRect(bx + a, by + b, l, t);
        else ctx.fillRect(bx + b, by + a, t, l);
      };
      rect(0, -u, len, thick + 2 * u, '#3a3446');
      for (let a = 0; a < len; a += 8 * u) rect(a, 0, Math.min(4 * u, len - a), thick, '#ffd23c');
      for (let a = 0; a <= len; a += 3 * T) rect(Math.min(a, len - 3 * u), -3 * u, 3 * u, thick + 6 * u, '#3a3446'); // 支柱
      // 鍵の札と 必要な pt
      const s = r.sign || r.gate;
      const mx = ((s.x + (s.w || 1) / 2) * T) - cx;
      const my = ((s.y + (s.h || 1) / 2) * T) - cy;
      const label = '🔒 ' + costOf(r.gate) + 'pt';
      ctx.font = 'bold ' + (T === 32 ? 14 : 8) + 'px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const w = Math.ceil(ctx.measureText(label).width) + 8 * u;
      const h = 12 * u;
      ctx.fillStyle = '#3a3446';
      ctx.fillRect(Math.round(mx - w / 2), Math.round(my - h / 2), w, h);
      ctx.fillStyle = '#fffaf2';
      ctx.fillRect(Math.round(mx - w / 2) + u, Math.round(my - h / 2) + u, w - 2 * u, h - 2 * u);
      ctx.fillStyle = '#3a3446';
      ctx.fillText(label, Math.round(mx), Math.round(my) + 1);
      ctx.textBaseline = 'alphabetic';
    });
  }
  function tryGate(g) {
    Points.refresh();
    showPoints();
    say('', g.ask || [], () => {
      const have = available();
      const cost = costOf(g);
      if (have < cost) {
        Sound.sfx('no');
        say('', 'ここを進むには ' + cost + ' pt 必要です。（今は ' + have + ' pt）\nTaskLog のタスクをクリアしよう。');
        return;
      }
      choosing = true;
      render('', cost + ' pt 使って 先へ進みますか？（今は ' + have + ' pt）', [
        ['使う', () => {
          save.spent += cost;
          save.opened[g.id] = true;
          store();
          showPoints();
          close();
          Sound.sfx('open');
          if (g.done) say('', g.done);
        }],
        ['やめる', close],
      ]);
      talking = { lines: [], i: 0 };
    });
    if (!(g.ask && g.ask.length)) { finishTyping(); shownAt = 0; next(); }
  }

  // ---------- 町の できごと（くだらないケンカなど。中身は scenario.js の events） ----------
  // lines: [[話す人, せりふ], …] → 選ぶ → えらんだ分と end を話して おしまい（save.opened[名前] に残る）
  function play(lines, done) {
    let i = 0;
    const step = () => {
      if (i >= lines.length) return done && done();
      const [name, text] = lines[i];
      i += 1;
      say(name, [text], step);
    };
    step();
  }
  function runEvent(id) {
    // はじめに 目撃者が 状況を 説明する（先に 目撃者と話していたら とばす）
    const c = currentCase();
    const w = c && c.id === id && !(save.heard && save.heard[id]) && witnessOnMap(c);
    if (w) return tellWitness(c, w, () => startEvent(id));
    startEvent(id);
  }
  function startEvent(id) {
    const ev = SC.events[id];
    const solved = () => {
      save.opened[id] = true;
      store();
      Sound.sfx('point');
      const next = currentCase();
      say('ドロシー（無線）', next ? next.radio : 'ラリー、今日の通報は これで全部よ。……平和な町でしょ。');
    };
    if (!ev.choices) return play(ev.lines.concat(ev.end || []), solved);
    play(ev.lines, () => {
      choosing = true;
      render('', ev.ask, ev.choices.map((c) => [c.label, () => {
        close();
        play(c.lines.concat(ev.end || []), solved);
      }]));
      talking = { lines: [], i: 0 };
    });
  }

  // 警察署の ロッカー：制帽を かぶる／ぬぐ
  function hatLocker() {
    choosing = true;
    render('', save.hat ? '俺のロッカーだ。制帽を しまう？' : '俺のロッカーだ。制帽が 入っている。', [
      [save.hat ? '帽子をぬぐ' : '帽子をかぶる', () => {
        save.hat = !save.hat;
        store();
        close();
        say('', save.hat ? '制帽を かぶった。……うん、事件が起きそうな気がする。' : '制帽を ロッカーに しまった。');
      }],
      ['やめる', close],
    ]);
    talking = { lines: [], i: 0 };
  }

  // ---------- 主人公 ----------
  let walk = null; // { fx, fy, start }
  let step = 0;

  function pressA() {
    if (choosing) return;
    if (talking) return next();
    if (walk) return;
    const [dx, dy] = DIRS[save.dir];
    const x = save.x + dx;
    const y = save.y + dy;
    // reach: 2 や 3 の人は、受付や カウンター、鉄格子ごしに 離れていても 話せる
    let n = npcAt(x, y);
    for (let k = 1; !n && k < 3; k++) {
      const far = npcAt(x + dx * k, y + dy * k);
      if (far && far.reach > k) n = far;
    }
    const wc = n && witnessCase(n);
    if (wc) {
      n.facing = BACK[save.dir];
      Life.setUp(n, save.opened);
      return tellWitness(wc, n, () => { n.life.until = performance.now() + 1200; });
    }
    const ev = n && eventOf(n);
    if (ev) {
      if (n.mark !== 'anger' && !n.critter) n.facing = BACK[save.dir];
      return runEvent(ev);
    }
    if (n) {
      n.facing = BACK[save.dir];
      Life.setUp(n, save.opened);
      // 話し終わったら 少し間をおいて 自分の用事に戻る
      return say(n.name, Life.linesFor(n, save.opened), () => { n.life.until = performance.now() + 1200; });
    }
    const g = gateAt(x, y);
    if (g) return tryGate(g);
    const look = (map().looks || []).find((l) => inRect(x, y, l.x, l.y, l.w || 1, l.h || 1));
    if (look) {
      if (look.action === 'hat') return hatLocker();
      say('', look.text);
    }
  }

  let bumped = null;
  // 移動（ドア・階段）の直後は、押したままの向きでは 歩かない（着いた先で すぐ戻らないように）
  let latch = null;
  function update(now) {
    if (walk && now - walk.start >= STEP_MS) {
      walk = null;
      const w = warpAt(save.x, save.y);
      if (w) {
        save.map = w.to;
        save.x = w.tx;
        save.y = w.ty;
        save.dir = w.dir || save.dir;
        latch = Pad.held;
      }
      store();
    }
    const d = Pad.held;
    if (!d) bumped = null;
    if (latch) {
      if (d === latch) return;
      latch = null;
    }
    if (walk || talking || !d || document.body.classList.contains('menu-open')) return;
    save.dir = d;
    const nx = save.x + DIRS[d][0];
    const ny = save.y + DIRS[d][1];
    if (passable(nx, ny)) {
      walk = { fx: save.x, fy: save.y, start: now };
      save.x = nx;
      save.y = ny;
      step += 1;
    } else {
      // 関門は ぶつかっただけでも 話が出る（押しっぱなしでは 1回だけ）
      const g = gateAt(nx, ny);
      if (g && bumped !== g.id) {
        bumped = g.id;
        tryGate(g);
      }
    }
  }

  // ---------- 描く ----------
  let scale = 3;
  let sized = 0; // いまの画面の大きさを決めたときの 1マスの大きさ
  function resize() {
    sized = map().tile || 16;
    T = sized;
    const indoor = Math.max(2, Math.floor(Math.min(window.innerWidth / (11 * 16), window.innerHeight / (13 * 16))));
    scale = T === 32 ? Math.max(1, Math.floor(indoor / 2)) : indoor;
    canvas.width = Math.ceil(window.innerWidth / scale);
    canvas.height = Math.ceil(window.innerHeight / scale);
    ctx.imageSmoothingEnabled = false;
  }
  window.addEventListener('resize', resize);
  resize();

  // 同じ場所は いつも同じ模様になるように、場所から番号を作る
  // [[名前, 割合]] から 場所ごとに 1つ選ぶ（total のうち割合ぶん。どれでもなければ null）
  function pick(list, x, y, total) {
    let n = ((x * 374761393 + y * 668265263) >>> 0);
    n = (Math.imul(n ^ (n >>> 13), 1274126177) >>> 0) % total;
    for (const [name, share] of list) {
      if (n < share) return name;
      n -= share;
    }
    return null;
  }
  const tileImage = (tile, x, y) => (tile.mix && pick(tile.mix, x, y, 100)) || (tile.odd && x % 2 ? tile.odd : tile.img);
  // 部屋の仕切り。1マスずつ枠を描くと ブロックが並んで見えるので、
  // 全面を同じ色でぬり、線は 仕切りではないマスと接する辺にだけ引く
  function drawPartition(m, style, x, y, px, py) {
    const open = (dx, dy) => {
      const row = m.tiles[y + dy];
      const t = row && SC.legend[row[x + dx]];
      return !!t && !t.edge;
    };
    ctx.fillStyle = style.fill;
    ctx.fillRect(px, py, T, T);
    ctx.fillStyle = style.line;
    if (open(0, -1)) ctx.fillRect(px, py, T, 1);
    if (open(0, 1)) ctx.fillRect(px, py + T - 1, T, 1);
    if (open(-1, 0)) ctx.fillRect(px, py, 1, T);
    if (open(1, 0)) ctx.fillRect(px + T - 1, py, 1, T);
    // 内側の角の 点
    [[-1, -1, 0, 0], [1, -1, T - 1, 0], [-1, 1, 0, T - 1], [1, 1, T - 1, T - 1]].forEach(([dx, dy, cx, cy]) => {
      if (open(dx, dy)) ctx.fillRect(px + cx, py + cy, 1, 1);
    });
  }
  function drawImage(name, x, y, h) {
    const a = artOf(map());
    const f = frameIn(a, name);
    if (f) {
      const hh = h === undefined ? f[3] : Math.min(h, f[3]); // h: 上から この高さだけ描く
      ctx.drawImage(a.sheet, f[0], f[1], f[2], hh, x, y, f[2], hh);
    }
    return !!f;
  }
  // 町の家の 通路と車庫の前: 家ごとの幅の舗装を、階段の下から 歩道の手前（草でなくなる所）まで くり返す
  function drawWays(m, cx, cy) {
    (m.objects || []).forEach(([name, ox, oy]) => {
      const meta = artOf(m).meta[name];
      (meta && meta.ways || []).forEach((w) => {
        const f = frame(w.img);
        if (!f) return;
        const x = ox * T + w.x;
        const top = oy * T + w.y;
        let row = Math.floor(top / T);
        const col = Math.floor((x + f[2] / 2) / T);
        while (m.tiles[row] && m.tiles[row][col] === '.') row += 1;
        for (let y = top; y < row * T; y += f[3]) drawImage(w.img, x - cx, y - cy, row * T - y);
      });
    });
  }
  // walkFrame: 0=立ち 1=片足 2=立ち 3=もう片方の足
  function drawChara(name, x, y, dir, walkFrame) {
    // art/差し替え/<名前>.png を置いたときは その絵（横3コマ×縦4方向、1コマ 16×32）
    const k = T / 16; // 町では 2倍で描く
    const f = frameIn(window.ATLAS, name);
    if (f) {
      const col = walkFrame === 1 ? 1 : walkFrame === 3 ? 2 : 0;
      ctx.drawImage(window.ATLAS.sheet, f[0] + col * 16, f[1] + ROW[dir] * 32, 16, 32, x, y - T, T, 32 * k);
      return;
    }
    // ふつうは 六層クエストと同じ ドット絵（16×24）。足元を マスの下に そろえる
    let look = SC.looks[name] || SC.looks.hero;
    if (name === 'hero' && save.hat) look = Object.assign({}, look, { policeCap: true }); // 制帽を かぶっている
    const sp = Chara.sprite(look, dir, walkFrame);
    ctx.drawImage(sp, x, y + T - sp.height * k, sp.width * k, sp.height * k);
  }
  // 話している人は ぴょこぴょこ 跳ねる
  const hop = (now) => Math.round(Math.abs(Math.sin(now / 130)) * ((3.5 * T) / 16));
  // 頭の上の 吹き出し（点が 3つ、順に ふえる）
  function drawBubble(cx_, y, now) {
    const u = T / 16;
    const box = (a, b, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(Math.round(cx_ + a * u), Math.round(y + b * u), w * u, h * u); };
    box(-7, -2, 14, 9, '#3a3446');
    box(-6, -1, 12, 7, '#fffaf2');
    box(-2, 7, 3, 2, '#3a3446');
    box(-1, 6, 2, 2, '#fffaf2');
    const dots = 1 + (Math.floor(now / 280) % 3);
    for (let i = 0; i < dots; i++) box(-4 + i * 3, 2, 2, 2, '#7c5ce0');
  }
  // 目撃者の 目印（白い札に「？」）
  function drawAsk(cx_, y) {
    const u = T / 16;
    const box = (a, b, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(Math.round(cx_ + a * u), Math.round(y + b * u), w * u, h * u); };
    box(-4, -1, 8, 10, '#3a3446');
    box(-3, 0, 6, 8, '#fffaf2');
    box(-2, 1, 4, 1, '#3a3446'); box(1, 2, 1, 2, '#3a3446'); box(-1, 4, 2, 1, '#3a3446'); box(-1, 6, 2, 1, '#3a3446'); box(-2, 2, 1, 1, '#3a3446');
  }
  // 事件の目印（黄色い札に「！」）
  function drawNotice(cx_, y) {
    const u = T / 16;
    const box = (a, b, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(Math.round(cx_ + a * u), Math.round(y + b * u), w * u, h * u); };
    box(-4, -1, 8, 10, '#3a3446');
    box(-3, 0, 6, 8, '#ffd23c');
    box(-1, 1, 2, 4, '#3a3446');
    box(-1, 6, 2, 1, '#3a3446');
  }
  // 小さな動物（16×16 の ドット。1文字 = 1ドット）
  const CRITTERS = {
    dog: ['................', '................', '................', '................', '................', '..oo......oo....', '.obbo....obbo...', '.obboooooobbo...', '..obbbbbbbbo....', '..obebbbbebo..o.', '..obbbnnbbbo.obo', '...obbwwbbo..obo', '..obbbwwbbboobo.', '..obbbbbbbbbbbo.', '..obo.obo.obbo..', '..oo..oo..oo.o..'],
    rabbit: ['................', '................', '....oo..oo......', '...owwoowwo.....', '...owpoowpo.....', '...owpoowpo.....', '...owwoowwo.....', '..owwwwwwwwo....', '..owewwwwewo....', '..owwwppwwwo....', '...owwwwwwo.....', '..owwwwwwwwo....', '..owwwwwwwwwo...', '..owwwwwwwwwwo..', '..owoowwwoowo...', '...o..ooo..o....'],
  };
  function drawCritter(kind, x, y) {
    const u = T / 16;
    const pal = { o: '#4a3844', b: '#c8935c', e: '#2a2230', n: '#3a2830', w: '#f8f4ee', p: '#f0a0ac' };
    (CRITTERS[kind] || []).forEach((row, j) => {
      for (let i = 0; i < row.length; i++) {
        if (row[i] === '.') continue;
        ctx.fillStyle = pal[row[i]];
        ctx.fillRect(x + i * u, y + j * u, u, u);
      }
    });
  }
  // 怒っている印（赤い 4つの かぎ形）
  function drawAnger(x, y) {
    const u = T / 16;
    ctx.fillStyle = '#d8363a';
    [[0, 2, 3, 1], [2, 0, 1, 3], [4, 0, 1, 3], [4, 2, 3, 1], [0, 4, 3, 1], [2, 4, 1, 3], [4, 4, 3, 1], [4, 4, 1, 3]].forEach(([a, b, w, h]) => ctx.fillRect(x + a * u, y + b * u, w * u, h * u));
  }
  function camera(pos, view, size) {
    return size <= view ? Math.round((size - view) / 2) : Math.round(Math.max(0, Math.min(size - view, pos + T / 2 - view / 2)));
  }

  let view = null; // カメラの いまの位置
  function draw(now) {
    const m = map();
    if ((m.tile || 16) !== sized) resize(); // 室内と町を 行き来した
    const p = walk ? Math.min(1, (now - walk.start) / STEP_MS) : 1;
    const hx = (walk ? walk.fx + (save.x - walk.fx) * p : save.x) * T;
    const hy = (walk ? walk.fy + (save.y - walk.fy) * p : save.y) * T;
    // 話し手が 画面の外（や 会話の枠の下）にいるときは、その人の方へ カメラを向ける
    let tx = camera(hx, canvas.width, m.tiles[0].length * T);
    let ty = camera(hy, canvas.height, m.tiles.length * T);
    const far = talking && speakers.find((s) => s !== 'hero');
    if (far) {
      const sx = far.x * T - tx;
      const sy = far.y * T - ty;
      const bottom = canvas.height - 190 / scale; // 会話の枠の ぶん
      if (sx < T / 2 || sx > canvas.width - T * 1.5) tx = camera(far.x * T, canvas.width, m.tiles[0].length * T);
      if (sy < T * 1.5 || sy > bottom - T) ty = camera(far.y * T, canvas.height, m.tiles.length * T);
    }
    if (!view || view.map !== m || view.t !== T) view = { map: m, t: T, x: tx, y: ty, sliding: false };
    if (far) view.sliding = true;
    if (view.sliding) {              // 話し手へ 向けるとき・戻るときだけ なめらかに
      view.x += (tx - view.x) * 0.22;
      view.y += (ty - view.y) * 0.22;
      if (!far && Math.abs(tx - view.x) < 1 && Math.abs(ty - view.y) < 1) view.sliding = false;
    } else { view.x = tx; view.y = ty; }
    const cx = Math.round(view.x);
    const cy = Math.round(view.y);
    ctx.fillStyle = '#16131c';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    m.tiles.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        const tile = SC.legend[row[x]];
        if (!tile) continue;
        if (tile.edge) {
          drawPartition(m, tile.edge, x, y, x * T - cx, y * T - cy);
          continue;
        }
        if (!drawImage(tileImage(tile, x, y), x * T - cx, y * T - cy)) {
          ctx.fillStyle = FALLBACK[tile.img] || '#888';
          ctx.fillRect(x * T - cx, y * T - cy, T, T);
        }
        // 草の上に ところどころ 花や草むらを置く
        const extra = tile.deco && pick(tile.deco, x + 101, y + 57, 1000);
        if (extra) drawImage(extra, x * T - cx, y * T - cy);
      }
    });

    drawWays(m, cx, cy);

    // 下にあるものほど 手前に描く
    const list = [];
    (m.objects || []).forEach(([name, ox, oy]) => {
      const f = frame(name);
      const meta = artOf(m).meta[name] || {};
      let bottom = oy * T + (f ? f[3] : T);
      if (meta.base !== undefined) bottom = (oy + meta.base + 1) * T - 0.5;
      if (meta.flat) bottom = -1;
      list.push([bottom, () => {
        if (!drawImage(name, ox * T - cx, oy * T - cy)) {
          ctx.fillStyle = '#6a5a80';
          ctx.fillRect(ox * T - cx, oy * T - cy, T, T);
        }
      }]);
    });
    people(m).forEach((n) => {
      const q = Life.npcPose(n, now);
      list.push([(q.y + 1) * T, () => {
        const px = Math.round(q.x * T) - cx;
        const py = Math.round(q.y * T) - cy;
        const talkingNow = !!talking;
        const mine = talkingNow && speakers.includes(n);
        const dy = mine ? hop(now) : 0;
        if (n.critter) drawCritter(n.critter, px, py);
        else drawChara(n.img, px, py - dy, n.facing || n.dir || 'down', q.frame);
        const angry = n.mark === 'anger' && eventOf(n);
        if (mine) {
          // 話している人：吹き出し。怒っていれば 怒りの印も 点滅
          drawBubble(px + T / 2, py - dy - (T * (n.critter ? 6 : 15)) / 16, now);
          if (angry && Math.floor(now / 180) % 2) drawAnger(px + T - (3 * T) / 16, py - dy - (T * 8) / 16);
        } else if (!talkingNow && n.mark !== false && Math.floor(now / 450) % 3) {
          if (eventOf(n)) {
            if (angry) drawAnger(px + T - (6 * T) / 16, py - (T * 10) / 16);
            else drawNotice(px + T / 2, py - (T * 13) / 16);
          }
        }
        // 目撃者の「？」（まだ 話を聞いていないとき）
        const wc = !talkingNow && witnessCase(n);
        if (wc && !(save.heard && save.heard[wc.id])) drawAsk(px + T / 2, py - (T * 13) / 16);
      }]);
    });
    if (m.traffic && artOf(m).sheet) Life.drawCars(m, list, ctx, artOf(m).sheet, carFrame, cx, cy);
    const pose = walk && p < 0.75 ? (step % 2 ? 1 : 3) : 0;
    list.push([hy + T + 0.1, () => {
      const mine = !!talking && speakers.includes('hero');
      const dy = mine ? hop(now) : 0;
      drawChara('hero', Math.round(hx) - cx, Math.round(hy) - cy - dy, save.dir, pose);
      if (mine) drawBubble(Math.round(hx) - cx + T / 2, Math.round(hy) - cy - dy - (T * 15) / 16, now);
    }]);
    list.sort((a, b) => a[0] - b[0]).forEach((e) => e[1]());
    drawLocks(m, cx, cy);
  }

  function loop(now) {
    update(now);
    live(now);
    Sound.bgm(map().bgm || null);
    draw(now);
    requestAnimationFrame(loop);
  }

  // ---------- ボタン ----------
  function onResume() {
    Points.refresh();
    showPoints();
  }
  window.onAppResume = onResume; // アプリに戻ったとき（TaskLog でチェックしてきた分を反映）

  if (Points.isBrowser) {
    const tools = document.getElementById('debug');
    tools.hidden = false;
    document.getElementById('addPt').addEventListener('click', (e) => { Points.addDebug(1); showPoints(); e.target.blur(); });
    document.getElementById('reset').addEventListener('click', () => {
      if (!window.confirm('セーブ（場所・ポイント・ゲーム内タスク）を消して 最初からにしますか？')) return;
      localStorage.removeItem(SAVE_KEY);
      localStorage.removeItem('tq_debug_points');
      location.reload();
    });
  }

  Pad.mount(document.getElementById('stage'), pressA);
  // ブラウザは 一度さわるまで 音を出せない
  ['pointerdown', 'keydown'].forEach((n) => document.addEventListener(n, () => Sound.unlock(), true));
  onResume();
  requestAnimationFrame(loop);

  // 動作確認用
  window.Game = { get save() { return save; }, get talking() { return !!talking; }, get speaking() { return speakers.map((n) => (n === 'hero' ? 'ラリー' : n.name)); }, get cam() { return view && { x: view.x, y: view.y, w: canvas.width, h: canvas.height, scale, t: T }; }, available, pressA, store, refresh: showPoints };
})();
