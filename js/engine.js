// ゲームの仕組み。物語や地図は data/scenario.js に書く（ここは直さなくてよい）。
(function () {
  'use strict';
  // 1マスの大きさ。室内は 16（2倍で表示）、町（地図に tile: 32）は 32（その半分の倍率で表示して マスの見た目の大きさを そろえる）
  let T = 16;
  const SC = window.SCENARIO;
  const SAVE_KEY = 'tq_save';
  const STEP_MS = 170; // 1マス歩く時間
  const DASH_MS = 90;  // ダッシュのとき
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
      // 章が 増える前の セーブで 次が 長い話なら、少し歩くと 無線が来る
      if (raw.day === undefined && !(save.calm > 0)) {
        const next = (SC.cases || []).find((c) => !save.opened[c.id]);
        if (next && next.story) save.calm = 5;
      }
    }
  } catch (e) { /* こわれていたら 最初から */ }
  let replaying = false; // 事件簿からの 見返し中（現場を 再現している。この間は 保存しない）
  const store = () => { if (!replaying) storage.set(JSON.stringify(save)); };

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
  // 解決したあとは 少し 静かな時間（save.calm = 次の無線まで 歩くマス数。0 なら 事件中）
  const nextCase = () => (SC.cases || []).find((c) => !save.opened[c.id]) || null;
  // save.rest: その日の仕事は おしまい（ベッドで寝るまで 次は起きない）／ save.paper: まだ出していない書類
  const currentCase = () => (save.calm > 0 || save.rest || save.paper ? null : nextCase());
  const caseOf = (id) => (SC.cases || []).find((c) => c.id === id) || null;
  const PER_DAY = 2; // 単発の事件は 1日に この数まで
  const ALL_DONE = 'ラリー、今日の通報は これで全部よ。……平和な町でしょ。';
  // 次の事件までの マス数を くじで決める
  function drawCalm() {
    const list = SC.calm || [];
    let r = Math.random() * list.reduce((a, c) => a + c.weight, 0);
    const hit = list.find((c) => (r -= c.weight) < 0);
    return hit ? hit.steps[0] + Math.floor(Math.random() * (hit.steps[1] - hit.steps[0] + 1)) : 0;
  }
  function ring(c) {
    store();
    if (!c.radio) return;
    Sound.sfx('point');
    scene = '次の通報の無線';
    say(c.radioBy || 'ドロシー（無線）', c.radio);
  }
  // 事件が 起きた。found の事件は だまって始まる（しばらく 見つからなければ 無線で知らせる）
  function begin(c) {
    if (c.found) { save.hunt = SC.hintSteps || 0; if (save.hunt) return store(); }
    ring(c);
  }
  // 1マス 歩くたびに 数える
  function quietStep() {
    const c = nextCase();
    if (!c || save.rest || save.paper) return;
    if (save.calm > 0) {
      save.calm -= 1;
      if (!save.calm) begin(c);
    } else if (save.hunt > 0) {
      save.hunt -= 1;
      if (!save.hunt) ring(c);
    }
  }
  // only: '事件名' の人は その事件のときだけ いる（stay: true なら 解決後も 残る）
  // since: '事件名' の人は その事件を 解決したあとに いる（until: '事件名' の事件が 始まったら いなくなる）
  const has = (v, id) => (Array.isArray(v) ? v.includes(id) : v === id);
  const present = (n) => {
    // gone: '事件名' の人は その事件を解決したら もういない
    if (n.gone && save.opened[n.gone]) return false;
    // trip: ['出る事件', '戻る事件'] … 前を解決してから、後が起きるまで 町にいない
    if (n.trip && save.opened[n.trip[0]] && !save.opened[n.trip[1]]) {
      const now = currentCase();
      if (!now || now.id !== n.trip[1]) return false;
    }
    if (n.since) {
      const now = currentCase();
      return !!save.opened[n.since] && !(n.until && (save.opened[n.until] || (now && now.id === n.until)));
    }
    // away: '事件名' の人は その事件の間だけ 席を外す
    if (n.away) { const now = currentCase(); if (now && has(n.away, now.id)) return false; }
    if (!n.only) return true;
    const cur = currentCase();
    return (cur && has(n.only, cur.id)) || (!!n.stay && !!save.opened[n.only]);
  };
  const people = (m) => (m.npcs || []).filter(present);
  // この人に話しかけると 始まる事件（いまの事件の 相手でなければ null）
  const eventOf = (n) => {
    const cur = currentCase();
    // bystander: true の人は その場に いるだけ（話しかけても 事件は 始まらず、ふだんの talk を話す）
    return cur && !n.bystander && (has(n.only, cur.id) || (n.cases || []).includes(cur.id)) && SC.events[cur.id] ? cur.id : null;
  };
  // いまの事件の 目撃者（cases の witness.who が その人の名前）。事件の相手には しない
  const witnessCase = (n) => {
    const cur = currentCase();
    return cur && cur.witness && cur.witness.who === n.name && people(map()).includes(n) ? cur : null;
  };
  // 目撃者の説明（2〜3言）。聞いたことは save.heard に残る
  function tellWitness(c, w, done) {
    save.heard = save.heard || {};
    save.heard[c.id] = true;
    store();
    scene = '目撃者「' + c.title + '」';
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
    // 事件の相手は その間 立ち止まる（歩き回られると 追いかけることに なるので）
    people(m).forEach((n) => Life.updateNpc(n, now, save.opened, !!talking || !!eventOf(n), npcCanStep));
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
  // 名前から 画面の人を さがす。2人以上が話す場面では 話している人の頭の上に 吹き出し。怒った せりふでは 跳ねる
  //   'ラリー' … 主人公／'2人' … いまの事件の相手 全員／'ドロシー' は 「ドロシー（受付）」にも当たる
  //   npcs の voice: ['別の呼び名'] にも当たる。'ドロシー（無線）' や 電話の声は 画面にいないので だれも跳ねない
  let speakers = [];
  let angryLine = false; // いまの せりふが 怒っている（跳ねるのは そのときだけ）
  let lineAt = 0;        // その せりふが 出はじめた時刻
  let manyTalk = false;  // 2人以上が 話す場面（吹き出しを出すのは そのときだけ）
  function speakersOf(name) {
    if (!name) return [];
    if (name === 'ラリー') return ['hero'];
    const here = people(map()).filter((n) => !n.critter);
    if (name === '2人') return here.filter((n) => eventOf(n));
    const exact = here.filter((n) => n.name === name || (n.voice || []).includes(name));
    return exact.length ? exact : here.filter((n) => n.name.replace(/（.*）$/, '') === name).slice(0, 1);
  }
  let scene = '';        // メモに 自動で付ける「何の場面か」
  const caseTitle = (id) => ((SC.cases || []).find((c) => c.id === id) || {}).title || id;
  // いまいる場所（地図の名前と マス）と 進み具合
  function where() {
    const now = nextCase();
    return (save.day || 1) + '日目・' + TIME_NAMES[timeOfDay()] + '／場所 ' + save.map + ' (' + save.x + ', ' + save.y + ')／' + (now ? (save.calm > 0 ? '静かな時間（次は「' : 'いまの事件「') + now.title + (save.calm > 0 ? '」）' : '」') : '事件は全部解決');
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
    const note = document.createElement('button');
    note.className = 'memobtn';
    note.textContent = '📝';
    note.setAttribute('aria-label', 'メモ');
    const here = (scene ? scene + '／' : '') + (name ? name + '「' + text + '」' : text);
    note.addEventListener('pointerdown', (e) => e.stopPropagation());
    note.addEventListener('click', (e) => { e.stopPropagation(); window.Memo.open(here + '\n' + where()); });
    box.appendChild(note);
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
    angryLine = false;
    dialog.classList.remove('show');
    document.body.classList.remove('talking');
  }
  function say(name, lines, done, who) {
    manyTalk = false;
    angryLine = false;
    lift = 0;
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
      const key = g.id + (g.part || ''); // part が違えば 離れた所の 別のバー（鍵は同じ）
      const r = groups[key] || (groups[key] = { x0: g.x, y0: g.y, x1: g.x + (g.w || 1), y1: g.y + (g.h || 1), sign: null, gate: g });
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
    scene = '';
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
  function play(lines, done, many) {
    let i = 0;
    const step = () => {
      if (i >= lines.length) return done && done();
      const [name, text, mood] = lines[i];
      i += 1;
      say(name, [text], step);
      manyTalk = many;
      angryLine = mood === 'angry';
      lineAt = performance.now();
    };
    step();
  }
  // この事件で 話す 画面の人（主人公も）が 2人以上か。電話の声や 地の文は 数えない
  function isCrowd(ev) {
    const lines = [].concat(ev.lines, ...(ev.choices || []).map((c) => c.lines), ev.end || []);
    const who = new Set();
    lines.forEach(([name]) => speakersOf(name).forEach((s) => who.add(s)));
    return who.size >= 2;
  }
  // cases の stand: { map, x, y, dir, dy } … その事件の間 主人公が立つ場所（裁判の証言台）。dy は 絵を下へ ずらす量
  let standing = null;
  function takeStand(c) {
    if (!c || !c.stand) return;
    standing = c.stand;
    Object.assign(save, { map: standing.map, x: standing.x, y: standing.y, dir: standing.dir });
    const dark = document.getElementById('fade');
    dark.classList.add('on');
    setTimeout(() => dark.classList.remove('on'), 350);
  }
  function startEvent(id) {
    takeStand(caseOf(id));
    scene = '事件「' + caseTitle(id) + '」';
    const ev = SC.events[id];
    const many = isCrowd(ev);
    const solved = () => {
      const c = caseOf(id) || {};
      save.opened[id] = true;
      save.hunt = 0;
      save.calm = 0;
      save.busy = true; // この日に 何か片づけた（朝 → 昼）
      if (!c.story) save.today = (save.today || 0) + 1;
      Sound.sfx('point');
      const next = nextCase();
      if (c.paper) {           // 書類が たまる。出すまで 帰れない
        save.rest = true;
        save.late = true;      // 書類のあった日は 寝るまで 夜
        save.paper = id;
        store();
        return say('マギー（無線）', c.paper.radio);
      }
      if (next && next.chain) return ring(next); // 続きの 場面
      if (c.endsDay || (!c.story && save.today >= PER_DAY)) {
        save.rest = true;
        store();
        return say('', '（今日の仕事は ここまで。家に帰って、2階の ベッドで 寝よう。）');
      }
      if (next) save.calm = drawCalm();
      store();
      if (!next) return say('ドロシー（無線）', ALL_DONE);
      if (!save.calm) begin(next);
    };
    if (!ev.choices) return play(ev.lines.concat(ev.end || []), solved, many);
    play(ev.lines, () => {
      choosing = true;
      render('', ev.ask, ev.choices.map((c) => [c.label, () => {
        close();
        play(c.lines.concat(ev.end || []), solved, many);
      }]));
      talking = { lines: [], i: 0 };
    }, many);
  }

  // 事件簿の「もう一度見る」：現場へ 移って、そのときの人が いる状態で 再現する（動き・吹き出し・跳ね方も 同じ）。
  // ほかの選択肢も 選べる。終わると 元の場所に戻る。見返し中は 保存しないので、セーブは 変わらない
  function resetPeople() {
    Object.values(SC.maps).forEach((m) => (m.npcs || []).forEach((n) => {
      if (!n.born) n.born = { x: n.home ? n.home.x : n.x, y: n.home ? n.home.y : n.y };
      Object.assign(n, n.born);
      delete n.life;
      delete n.home;
      n.facing = null;
    }));
  }
  // その事件の相手の いる地図と、話しかける 立ち位置
  function stageOf(id) {
    for (const [key, m] of Object.entries(SC.maps)) {
      save.map = key;
      const c = caseOf(id);
      const witness = c && c.witness && c.witness.who;
      const n = people(m).find((p) => !p.critter && p.name !== witness && eventOf(p) === id);
      if (!n) continue;
      Life.setUp(n, save.opened);
      for (const [dir, dx, dy] of [['up', 0, 1], ['left', 1, 0], ['right', -1, 0], ['down', 0, -1]]) {
        for (let k = 1; k <= (n.reach || 1); k++) {
          if (passable(n.x + dx * k, n.y + dy * k) && !warpAt(n.x + dx * k, n.y + dy * k)) return { key, x: n.x + dx * k, y: n.y + dy * k, dir, n };
        }
      }
    }
    return null;
  }
  function replay(id) {
    const c = (SC.cases || []).find((x) => x.id === id);
    const ev = SC.events[id];
    if (!c || !ev || talking || walk) return;
    const keep = { map: save.map, x: save.x, y: save.y, dir: save.dir, opened: save.opened, calm: save.calm, hunt: save.hunt, rest: save.rest, paper: save.paper, late: save.late };
    replaying = true;
    // この事件が 起きていたときの 進み具合（前の事件までは 解決ずみ）
    const order = SC.cases.map((x) => x.id);
    save.opened = Object.fromEntries(Object.entries(keep.opened).filter(([k]) => order.indexOf(k) < 0 || order.indexOf(k) < order.indexOf(id)));
    order.slice(0, order.indexOf(id)).forEach((k) => { save.opened[k] = true; });
    save.calm = 0;
    save.hunt = 0;
    save.rest = false;
    save.paper = null;
    save.late = false;
    resetPeople();
    const stage = stageOf(id);
    if (stage) Object.assign(save, { map: stage.key, x: stage.x, y: stage.y, dir: stage.dir });
    else save.map = keep.map;
    if (stage && stage.n.mark !== 'anger') stage.n.facing = BACK[stage.dir];
    const back = () => {
      Object.assign(save, keep);
      standing = null;
      replaying = false;
      resetPeople();
      scene = '';
    };
    const end = () => say('', '（見返しは ここまで。元の場所に 戻ります）', back);
    const many = isCrowd(ev);
    const body = () => {
      scene = '見返し「' + c.title + '」';
      if (!ev.choices) return play(ev.lines.concat(ev.end || []), end, many);
      play(ev.lines, () => {
        choosing = true;
        render('', ev.ask, ev.choices.map((ch) => [ch.label, () => { close(); play(ch.lines.concat(ev.end || []), end, many); }]));
        talking = { lines: [], i: 0 };
      }, many);
    };
    takeStand(c);
    scene = '見返し「' + c.title + '」';
    // 目撃者の話は、遊んだときに 聞いていた場合だけ
    const witness = () => {
      const w = c.witness && save.heard && save.heard[id] && people(map()).find((n) => n.name === c.witness.who);
      if (c.witness && save.heard && save.heard[id]) return say(c.witness.who + '【目撃者】', c.witness.lines, body, w ? [w] : []);
      body();
    };
    say('', '【見返し】' + c.title + '\n場所: ' + c.place, () => (c.radio ? say(c.radioBy || 'ドロシー（無線）', c.radio, witness) : witness()));
  }

  // ---------- 書類と 1日の 区切り ----------
  function choose(text, options) {
    choosing = true;
    render('', text, options);
    talking = { lines: [], i: 0 };
  }
  // 署の机か マギーに 話しかけると、たまった書類を 書ける（現実のタスクで ためた pt を使う）
  function offerPaper() {
    const c = caseOf(save.paper);
    if (!c || !c.paper) { save.paper = null; store(); return; }
    scene = '書類「' + c.paper.title + '」';
    Points.refresh();
    showPoints();
    const have = available();
    const cost = c.paper.cost;
    if (have < cost) {
      Sound.sfx('no');
      return say('', '【書類】' + c.paper.title + '\n仕上げるには ' + cost + ' pt 必要。（今は ' + have + ' pt）\nTaskLog のタスクを クリアしよう。');
    }
    choose('【書類】' + c.paper.title + '\n' + cost + ' pt 使って 書き上げる？（今は ' + have + ' pt）', [
      ['書く', () => {
        close();
        save.spent += cost;
        save.paper = null;
        store();
        showPoints();
        Sound.sfx('open');
        play((c.paper.done || []).concat([['', '（書類は 出した。今日は もう帰れる。家の 2階の ベッドで 寝よう。）']]), null);
      }],
      ['あとで', close],
    ]);
  }
  function bed() {
    if (save.paper) return say('', '（書類を 出していないのに 寝たら、あしたの マギーが こわい。）');
    if (!save.rest) return say('', ['俺のベッドだ。', 'まだ 寝るには 早い。']);
    choose('今日は もう 寝る？', [
      ['寝る', () => {
        close();
        save.day = (save.day || 1) + 1;
        save.rest = false;
        save.late = false;
        save.busy = false;
        save.today = 0;
        // 朝は 少し歩いてから 次の事件
        save.calm = nextCase() ? 6 + Math.floor(Math.random() * 18) : 0;
        store();
        const dark = document.getElementById('fade');
        dark.classList.add('on');
        setTimeout(() => {
          dark.classList.remove('on');
          say('', '（' + save.day + '日目の 朝だ。）');
        }, 900);
      }],
      ['まだ起きている', close],
    ]);
  }

  // ---------- 時間帯（現実の時計ではなく、事件の進みで 変わる） ----------
  const TIME_NAMES = { morning: '朝', day: '昼', evening: '夕方', night: '夜' };
  function timeOfDay() {
    const now = currentCase();
    if (now && now.time) return now.time;
    if (save.paper || save.late) return 'night';
    if (save.rest) return 'evening';
    return save.busy ? 'day' : 'morning';
  }
  let clockText = '';
  function showClock() {
    const t = (save.day || 1) + '日目・' + TIME_NAMES[timeOfDay()];
    if (t === clockText) return;
    clockText = t;
    document.getElementById('clock').textContent = t;
  }
  // 時間帯の 色を かぶせる。夜の外では 街灯が ともる
  const SKY = { morning: ['source-over', 'rgba(255, 206, 150, 0.12)'], evening: ['multiply', '#ffb27a'], night: ['multiply', '#5a66a8'] };
  function drawSky(m, cx, cy) {
    const time = timeOfDay();
    const outside = m.tile === 32;
    let sky = SKY[time];
    if (!outside) sky = time === 'night' ? ['multiply', '#b4b4d8'] : time === 'evening' ? ['multiply', '#ffe0c4'] : null;
    if (!sky) return;
    ctx.save();
    ctx.globalCompositeOperation = sky[0];
    ctx.fillStyle = sky[1];
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (outside && time === 'night') {
      ctx.globalCompositeOperation = 'lighter';
      (m.objects || []).forEach(([name, ox, oy]) => {
        if (name !== 'lamp') return;
        const x = (ox + 0.5) * T - cx;
        const y = oy * T + 10 - cy;
        if (x < -90 || y < -90 || x > canvas.width + 90 || y > canvas.height + 90) return;
        const glow = ctx.createRadialGradient(x, y, 2, x, y + 20, 84);
        glow.addColorStop(0, 'rgba(255, 214, 130, 0.55)');
        glow.addColorStop(1, 'rgba(255, 214, 130, 0)');
        ctx.fillStyle = glow;
        ctx.fillRect(x - 90, y - 70, 180, 180);
      });
    }
    ctx.restore();
  }

  // 直した所を 見に行く（メモの「確認する」）。見ている間は 保存しない。「確認を終わる」で 全部 元に戻る
  function peek(go) {
    if (talking || walk || replaying) return;
    const before = JSON.stringify(save);
    replaying = true;
    resetPeople();
    Object.assign(save, go, { paper: null });
    const bar = document.createElement('button');
    bar.id = 'peekbar';
    bar.textContent = '確認を終わる（元の場所に戻る）';
    bar.addEventListener('click', () => {
      if (talking) close();
      save = JSON.parse(before);
      replaying = false;
      resetPeople();
      bar.remove();
    });
    document.getElementById('stage').appendChild(bar);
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
    if (document.body.classList.contains('memo-open')) return;
    if (choosing) return;
    if (talking) return next();
    if (walk) return;
    scene = '';
    const [dx, dy] = DIRS[save.dir];
    const x = save.x + dx;
    const y = save.y + dy;
    // reach: 2 や 3 の人は、受付や カウンター、鉄格子ごしに 離れていても 話せる
    let n = npcAt(x, y);
    for (let k = 1; !n && k < 3; k++) {
      const far = npcAt(x + dx * k, y + dy * k);
      if (far && far.reach > k) n = far;
    }
    if (n && save.paper && n.name === 'マギー巡査') return offerPaper();
    const wc = n && witnessCase(n);
    if (wc) {
      n.facing = BACK[save.dir];
      Life.setUp(n, save.opened);
      return tellWitness(wc, n, () => { n.life.until = performance.now() + 1200; });
    }
    const ev = n && eventOf(n);
    if (ev) {
      if (n.mark !== 'anger' && !n.critter) n.facing = BACK[save.dir];
      return startEvent(ev);
    }
    if (n) {
      n.facing = BACK[save.dir];
      Life.setUp(n, save.opened);
      // 話し終わったら 少し間をおいて 自分の用事に戻る
      return say(n.name, Life.linesFor(n, save.opened), () => { n.life.until = performance.now() + 1200; }, [n]);
    }
    const g = gateAt(x, y);
    if (g) return tryGate(g);
    const look = (map().looks || []).find((l) => inRect(x, y, l.x, l.y, l.w || 1, l.h || 1));
    if (look) {
      if (look.action === 'hat') return hatLocker();
      if (look.action === 'bed') return bed();
      if (look.action === 'paper' && save.paper) return offerPaper();
      say('', look.text);
    }
  }

  // 地図の端から 外へ歩いたら 隣の地図へ（行き先は 地図の edges）
  //   '地図名' … 同じ高さの 反対側の端へ（通りの 左右）
  //   { to, tx, ty } … 決まった場所へ。配列なら x が max 以下の 最初の物
  // 着く所が ふさがっていたら、いちばん近い 歩ける所へ
  function leaveByEdge(d, nx, ny) {
    let spec = (map().edges || {})[d];
    const w = map().tiles[0].length;
    const h = map().tiles.length;
    if (!spec || (nx >= 0 && nx < w && ny >= 0 && ny < h)) return false;
    if (Array.isArray(spec)) spec = spec.find((e) => e.max === undefined || save.x <= e.max);
    const fixed = typeof spec !== 'string';
    const from = save.map;
    save.map = fixed ? spec.to : spec;
    const tx = fixed ? spec.tx : d === 'left' ? map().tiles[0].length - 1 : 0;
    const ty = fixed ? spec.ty : save.y;
    const wide = map().tiles[0].length;
    const high = map().tiles.length;
    for (let k = 0; k < Math.max(wide, high); k++) {
      // 左右の端へ着くときは 高さを、上下の端へ着くときは 横を ずらして さがす
      const spots = d === 'left' || d === 'right' ? (fixed && ty === high - 1 ? [[tx - k, ty], [tx + k, ty]] : [[tx, ty - k], [tx, ty + k]]) : [[tx - k, ty], [tx + k, ty]];
      const spot = spots.find(([x, y]) => passable(x, y));
      if (spot) {
        [save.x, save.y] = spot;
        if (fixed) latch = Pad.held; // 広場の 出入りは いったん 止まる
        store();
        return true;
      }
    }
    save.map = from; // 着ける所が 無い
    return false;
  }

  let bumped = null;
  // 移動（ドア・階段）の直後は、押したままの向きでは 歩かない（着いた先で すぐ戻らないように）
  let latch = null;
  function update(now) {
    if (walk && now - walk.start >= walk.ms) {
      walk = null;
      const w = warpAt(save.x, save.y);
      if (w && w.to === 'floor1' && save.map === 'town' && save.paper) {
        save.y += 1;
        save.dir = 'down';
        latch = Pad.held;
        store();
        say('マギー（無線）', 'ラリー、書類。出すまで 帰さないって 言ったでしょ。署の あんたの机で 書けるから。');
        return;
      }
      if (w) {
        save.map = w.to;
        save.x = w.tx;
        save.y = w.ty;
        save.dir = w.dir || save.dir;
        latch = Pad.held;
      }
      quietStep();
      store();
    }
    const d = Pad.held;
    if (!d) bumped = null;
    if (latch) {
      if (d === latch) return;
      latch = null;
    }
    if (walk || talking || !d || document.body.classList.contains('menu-open') || document.body.classList.contains('memo-open')) return;
    save.dir = d;
    const nx = save.x + DIRS[d][0];
    const ny = save.y + DIRS[d][1];
    if (leaveByEdge(d, nx, ny)) return;
    if (passable(nx, ny)) {
      walk = { fx: save.x, fy: save.y, start: now, ms: Pad.dash ? DASH_MS : STEP_MS };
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
  const tileImage = (tile, x, y) => (tile.mix && pick(tile.mix, x, y, 100)) || (tile.alt && (x + y) % 2 ? tile.alt : tile.odd && x % 2 ? tile.odd : tile.oddY && y % 2 ? tile.oddY : tile.img);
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
  // 怒った せりふが 出た直後に 小さく 2回だけ 跳ねる（ずっと動いていると 見ていて疲れる）
  const HOP_MS = 300; // 1回ぶん
  let lift = 0;       // いま 跳ねている高さ（確認用）
  function hop(now) {
    const t = now - lineAt;
    lift = t >= 0 && t < HOP_MS * 2 ? Math.round(Math.abs(Math.sin((t / HOP_MS) * Math.PI)) * ((3 * T) / 16)) : 0;
    return lift;
  }
  // 頭の上の 吹き出し（点が 3つ）
  function drawBubble(cx_, y, now) {
    const u = T / 16;
    const box = (a, b, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(Math.round(cx_ + a * u), Math.round(y + b * u), w * u, h * u); };
    box(-7, -2, 14, 9, '#3a3446');
    box(-6, -1, 12, 7, '#fffaf2');
    box(-2, 7, 3, 2, '#3a3446');
    box(-1, 6, 2, 2, '#fffaf2');
    for (let i = 0; i < 3; i++) box(-4 + i * 3, 2, 2, 2, '#7c5ce0');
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
    gnome: ['................', '.......oo.......', '......orro......', '.....orrrro.....', '.....orrrro.....', '....orrrrrro....', '...oooooooooo...', '....osesseso....', '....owsppswo....', '...owwwwwwwwo...', '...obwwwwwwbo...', '..obbbwwwwbbbo..', '..osbbbwwbbbso..', '...obbbbbbbbo...', '...oddo..oddo...', '...oooo..oooo...'],
    rabbit: ['................', '................', '....oo..oo......', '...owwoowwo.....', '...owpoowpo.....', '...owpoowpo.....', '...owwoowwo.....', '..owwwwwwwwo....', '..owewwwwewo....', '..owwwppwwwo....', '...owwwwwwo.....', '..owwwwwwwwo....', '..owwwwwwwwwo...', '..owwwwwwwwwwo..', '..owoowwwoowo...', '...o..ooo..o....'],
  };
  function drawCritter(kind, x, y) {
    const u = T / 16;
    // 小人は 服の色が ちがう（r: 赤い帽子、b: 青い服、s: はだ、d: くつ）
    const pal = Object.assign({ o: '#4a3844', b: '#c8935c', e: '#2a2230', n: '#3a2830', w: '#f8f4ee', p: '#f0a0ac' }, kind === 'gnome' ? { b: '#4a74b8', r: '#d0403c', s: '#f2c4a0', d: '#6a4630' } : {});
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
    const p = walk ? Math.min(1, (now - walk.start) / walk.ms) : 1;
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
        const angryNow = mine && angryLine;
        const dy = angryNow ? hop(now) : 0;
        if (n.critter) drawCritter(n.critter, px, py);
        else drawChara(n.img, px, py - dy, n.facing || n.dir || 'down', q.frame);
        const angry = n.mark === 'anger' && (eventOf(n) || n.bystander);
        if (mine) {
          // 話している人：吹き出し。怒っている せりふなら 跳ねて、怒りの印も 点滅
          if (manyTalk) drawBubble(px + T / 2, py - dy - (T * (n.critter ? 6 : 15)) / 16, now);
          if (angryNow) drawAnger(px + T - (3 * T) / 16, py - dy - (T * 8) / 16);
        } else if (!talkingNow && n.mark !== false) {
          // 怒りの印は 事件の相手と その場の怒っている人。「！」は 事件の相手だけ
          if (angry) drawAnger(px + T - (6 * T) / 16, py - (T * 10) / 16);
          else if (eventOf(n)) drawNotice(px + T / 2, py - (T * 13) / 16);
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
      const dy = mine && angryLine ? hop(now) : 0;
      // 証言台に 立っている間は 少し下にずらして、足が 台に隠れるように
      const onStand = standing && save.map === standing.map && save.x === standing.x && save.y === standing.y && !walk;
      const low = onStand ? Math.round(((standing.dy || 0) * T) / 16) : 0;
      drawChara('hero', Math.round(hx) - cx, Math.round(hy) - cy - dy + low, save.dir, pose);
      if (mine) {
        if (manyTalk) drawBubble(Math.round(hx) - cx + T / 2, Math.round(hy) - cy - dy - (T * 15) / 16, now);
        if (angryLine) drawAnger(Math.round(hx) - cx + T - (3 * T) / 16, Math.round(hy) - cy - dy - (T * 8) / 16);
      }
    }]);
    list.sort((a, b) => a[0] - b[0]).forEach((e) => e[1]());
    drawSky(m, cx, cy);
    drawLocks(m, cx, cy);
    showClock();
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
  const spot = () => { const c = currentCase(); if (!c) return null; const keepMap = save.map; const st = stageOf(c.id); save.map = keepMap; return st && { map: st.key, x: st.x, y: st.y, dir: st.dir, name: st.n.name }; }; // テスト用
  window.Game = { spot, peek, replay, where, get time() { return timeOfDay(); }, get save() { return save; }, get talking() { return !!talking; }, get angry() { return angryLine; }, get bubble() { return manyTalk && speakers.length > 0; }, get lift() { return lift; }, get speaking() { return speakers.map((n) => (n === 'hero' ? 'ラリー' : n.name)); }, get cam() { return view && { x: view.x, y: view.y, w: canvas.width, h: canvas.height, scale, t: T }; }, available, pressA, store, refresh: showPoints };
})();
