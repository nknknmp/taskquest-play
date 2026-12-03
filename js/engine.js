// ゲームの仕組み。物語や地図は data/scenario.js に書く（ここは直さなくてよい）。
(function () {
  'use strict';
  // 1マスの大きさ。室内は 16（2倍で表示）、町（地図に tile: 32）は 32（その半分の倍率で表示してマスの見た目の大きさをそろえる）
  let T = 16;
  const SC = window.SCENARIO;
  const SAVE_KEY = 'tq_save';
  const STEP_MS = 170; // 1マス歩く時間
  const DASH_MS = 90;  // ダッシュのとき
  const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
  const BACK = { up: 'down', down: 'up', left: 'right', right: 'left' };

  const canvas = document.getElementById('view');
  const ctx = canvas.getContext('2d');
  const dialog = document.getElementById('dialog');

  // ---------- 絵（無いときは色の四角で代わりに描く） ----------
  const FALLBACK = { grass: '#c0d470', partition: '#5c4648', sidewalk: '#c4c0b6', road: '#5c5c64', road_line: '#8a8248', floor_wood: '#b98a5a', wall_top: '#d8ccb0', wall_bottom: '#c8bc9c', mat: '#963c3c' };
  // 絵は 2枚: 室内（window.ATLAS）と町（window.TOWN）。地図の tile で使い分ける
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
  const fresh = () => ({ v: SC.version, map: SC.start.map, x: SC.start.x, y: SC.start.y, dir: SC.start.dir || 'down', spent: 0, opened: {}, earned: 0, tasks: [], items: {} });
  let save = fresh();
  try {
    const raw = JSON.parse(storage.get() || 'null');
    if (raw) {
      save = Object.assign(fresh(), raw);
      // オープニング（lr0〜）が増える前のセーブは、オープニングを済ませたことにする
      if (Object.keys(save.opened || {}).length && !save.opened.lr0a) (SC.cases || []).filter((c) => /^lr0/.test(c.id)).forEach((c) => { save.opened[c.id] = true; });
      // 地図を作り直したとき（version が違う・地図が無い）は場所だけ最初に戻す（ポイントやタスクは残す）
      if (raw.v !== SC.version || !SC.maps[save.map]) Object.assign(save, { v: SC.version, map: SC.start.map, x: SC.start.x, y: SC.start.y });
      // 章が増える前のセーブで次が長い話なら、少し歩くと無線が来る
      if (raw.day === undefined && !raw.slots && !(save.calm > 0)) {
        const next = (SC.cases || []).find((c) => !save.opened[c.id]);
        if (next && next.story) save.calm = 5;
      }
    }
  } catch (e) { /* こわれていたら最初から */ }
  let replaying = false; // 事件簿からの見返し中（現場を再現している。この間は保存しない）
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
  // 買った飾り（SC.shop）を地図の objects に足した一覧。古いセーブ（items なし）でも空
  const objectsOf = (m) => {
    const own = (SC.shop || []).filter((s) => save.items && save.items[s.id] && SC.maps[s.map] === m);
    // 4つ目 { hideAfter: '事件名' } の物は、その事件が終わると 消える（道をふさぐ木）
    const base = (m.objects || []).filter((o) => !(o[3] && o[3].hideAfter && save.opened[o[3].hideAfter]));
    return own.length ? base.concat(own.map((s) => [s.obj, s.x, s.y])) : base;
  };
  const warpAt = (x, y) => (map().warps || []).find((w) => w.x === x && w.y === y);
  // ---------- 事件（順番に 1件ずつ。中身は scenario.js の cases と events） ----------
  // 解決したあとは少し静かな時間（save.calm = 次の無線まで歩くマス数。0 なら事件中）
  const nextCase = () => (SC.cases || []).find((c) => !save.opened[c.id]) || null;
  // save.rest: その日の仕事はおしまい（ベッドで寝るまで次は起きない）／ save.paper: まだ出していない書類
  const currentCase = () => (save.calm > 0 || save.rest || save.paper ? null : nextCase());
  const caseOf = (id) => (SC.cases || []).find((c) => c.id === id) || null;
  const PER_DAY = 2; // 単発の事件は 1日にこの数まで
  const ALL_DONE = 'ラリー、今日の通報はこれで全部よ。……平和な町でしょ。';
  // 次の事件までのマス数をくじで決める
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
    say(c.radioBy === undefined ? 'ドロシー（無線）' : c.radioBy, c.radio);   // radioBy: '' は 地の文（話す人なし）
  }
  // 事件が起きた。found の事件はだまって始まる（しばらく見つからなければ無線で知らせる）
  function begin(c) {
    // chat: ロレッタの私用の雑談無線（序盤。そのあとに事件の無線）
    if (c.chat) { Sound.sfx('point'); scene = '雑談の無線'; return say('ロレッタ（無線）', c.chat, () => { const rest = Object.assign({}, c, { chat: null }); beginRest(rest); }); }
    beginRest(c);
  }
  function beginRest(c) {
    if (c.found) { save.hunt = SC.hintSteps || 0; if (save.hunt) return store(); }
    ring(c);
  }
  // 1マス歩くたびに数える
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
  // only: '事件名' の人はその事件のときだけいる（stay: true なら解決後も残る）
  // since: '事件名' の人はその事件を解決したあとにいる（until: '事件名' の事件が始まったらいなくなる）
  const has = (v, id) => (Array.isArray(v) ? v.includes(id) : v === id);
  const present = (n) => {
    // gone: '事件名' の人はその事件を解決したらもういない
    if (n.gone && save.opened[n.gone]) return false;
    // trip: ['出る事件', '戻る事件'] … 前を解決してから、後が起きるまで町にいない
    if (n.trip && save.opened[n.trip[0]] && !save.opened[n.trip[1]]) {
      const now = currentCase();
      if (!now || now.id !== n.trip[1]) return false;
    }
    // when: ['morning','day'] … その時間帯だけいる（夜の公園や学校に子供がいないように）。いまの事件の相手は消さない
    if (n.when && !has(n.when, timeOfDay())) {
      const cur = currentCase();
      if (!(cur && n.only && has(n.only, cur.id))) return false;
    }
    if (n.since) {
      const now = currentCase();
      return !!save.opened[n.since] && !(n.until && (save.opened[n.until] || (now && now.id === n.until)));
    }
    // away: '事件名' の人はその事件の間だけ席を外す
    if (n.away) { const now = currentCase(); if (now && has(n.away, now.id)) return false; }
    if (!n.only) return true;
    const cur = currentCase();
    return (cur && has(n.only, cur.id)) || (!!n.stay && !!save.opened[n.only]);
  };
  const people = (m) => (m.npcs || []).filter(present);
  // この人に話しかけると始まる事件（いまの事件の相手でなければ null）
  const eventOf = (n) => {
    const cur = currentCase();
    // bystander: true の人はその場にいるだけ（話しかけても事件は始まらず、ふだんの talk を話す）
    return cur && !n.bystander && (has(n.only, cur.id) || (n.cases || []).includes(cur.id)) && SC.events[cur.id] ? cur.id : null;
  };
  // いまの事件の目撃者（cases の witness.who がその人の名前）。事件の相手にはしない
  const witnessCase = (n) => {
    const cur = currentCase();
    return cur && cur.witness && cur.witness.who === n.name && people(map()).includes(n) ? cur : null;
  };
  // 目撃者の説明。聞いたことは save.heard に残る。
  //   witness.lines だけ … 全部まとめて話す（今までどおり）
  //   witness.topics: [{ id, label, lines }] を足すと事情聴取になる。話題を 1つずつえらんで聞く（情報が一気に来ない）。
  //     lines はあれば最初に話す前置き。save.heard[事件] は true（昔のセーブ＝全部聞いた）か { 話題の id: true }
  const heardAll = (c) => {
    const h = save.heard && save.heard[c.id];
    if (!h) return false;
    const tp = c.witness && c.witness.topics;
    return !tp || h === true || tp.every((t) => h[t.id]);
  };
  // 見返しで流す目撃者のせりふ（聞いた話題だけ）
  const witnessLines = (c) => {
    const tp = c.witness.topics;
    if (!tp) return c.witness.lines;
    const h = save.heard[c.id];
    return (c.witness.lines || []).concat(...tp.filter((t) => h === true || h[t.id]).map((t) => t.lines));
  };
  function tellWitness(c, w, done) {
    save.heard = save.heard || {};
    scene = '目撃者「' + c.title + '」';
    const who = w.name + '【目撃者】';
    const tp = c.witness.topics;
    if (!tp) {
      save.heard[c.id] = true;
      store();
      return say(who, c.witness.lines, done, [w]);
    }
    const prev = save.heard[c.id];
    const got = prev && typeof prev === 'object' ? prev : prev === true ? Object.fromEntries(tp.map((t) => [t.id, true])) : {};
    save.heard[c.id] = got;
    store();
    const menu = () => {
      const left = tp.filter((t) => !got[t.id]).length;
      choose(left ? '何を聞く？' : '聞くことはもうない。', tp.map((t) => [(got[t.id] ? '✓ ' : '') + t.label, () => {
        close();
        got[t.id] = true;
        store();
        say(who, t.lines, menu, [w]);
      }]).concat([['もういい', () => { close(); if (done) done(); }]]));
    };
    if (c.witness.lines && c.witness.lines.length) say(who, c.witness.lines, menu, [w]);
    else menu();
  }
  const npcAt = (x, y) => people(map()).find((n) => n.x === x && n.y === y);
  const inRect = (x, y, rx, ry, w, h) => x >= rx && x < rx + w && y >= ry && y < ry + h;
  const gateAt = (x, y) => (map().gates || []).find((g) => !save.opened[g.id] && inRect(x, y, g.x, g.y, g.w || 1, g.h || 1));
  function objectBlocks(x, y) {
    return objectsOf(map()).some(([name, ox, oy, opt]) => {
      // 4つ目の also: この物で ほかにも 通れなくする マス（物の左上からの位置。枝葉の下など）
      if (opt && opt.also && opt.also.some(([cx, cy]) => x === ox + cx && y === oy + cy)) return true;
      const m = artOf(map()).meta[name];
      // 町の物は通れないマスを 1つずつ（cells）、室内の物は四角（solid）で決めてある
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

  // ---------- 勝手に動くもの（車と人。仕組みは life.js） ----------
  const carFrame = (name) => frame(name);
  // 主人公がいるマス（歩いている途中は前と先の両方）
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
    const dt = Math.min(0.05, (now - (lastTick || now)) / 1000); // アプリに戻った直後に飛ばないように
    lastTick = now;
    const art = artOf(m);
    if (m.traffic && art.sheet) {
      if (livingMap !== m) {
        livingMap = m;
        Life.clearOf(m, save.x, save.y, carFrame);
      }
      Life.updateCars(m, dt, heroCells(), carFrame);
    } else if (!m.traffic) livingMap = null;
    // 事件の相手はその間立ち止まる（歩き回られると追いかけることになるので）
    // 事件の相手は 立ち止まる。ただし walking: true の人は 歩き回ってよい（主人公が 2マス以内に 来たら 止まる）
    people(m).forEach((n) => Life.updateNpc(n, now, save.opened, !!talking || (!!eventOf(n) && (!n.walking || Math.abs(n.x - save.x) + Math.abs(n.y - save.y) <= 2)), npcCanStep));
  }

  // ---------- 会話 ----------
  let talking = null; // { lines, i, name, done }
  let choosing = false;
  // 文字は 1文字ずつ出す。出ている途中のタップは全部表示、出きったあとのタップで次へ
  const TYPE_MS = 45;
  const WAIT_MS = 300; // 出きってからこの間のタップは無視する（連打で飛ばさないように）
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

  // ---------- いま話している人 ----------
  // 名前から画面の人をさがす。2人以上が話す場面では話している人の頭の上に吹き出し。怒ったせりふでは跳ねる
  //   'ラリー' … 主人公／'2人' … いまの事件の相手全員／'ドロシー' は「ドロシー（受付）」にも当たる
  //   npcs の voice: ['別の呼び名'] にも当たる。'ドロシー（無線）' や電話の声は画面にいないのでだれも跳ねない
  let speakers = [];
  let angryLine = false; // いまのせりふが怒っている（跳ねるのはそのときだけ）
  let lineAt = 0;        // そのせりふが出はじめた時刻
  let manyTalk = false;  // 2人以上が話す場面（吹き出しを出すのはそのときだけ）
  function speakersOf(name) {
    if (!name) return [];
    if (name === 'ラリー' || name === 'ラリー（心の声）') return ['hero'];
    const here = people(map()).filter((n) => !n.critter);
    if (name === '2人') return here.filter((n) => eventOf(n));
    const exact = here.filter((n) => n.name === name || (n.voice || []).includes(name));
    return exact.length ? exact : here.filter((n) => n.name.replace(/（.*）$/, '') === name).slice(0, 1);
  }
  let scene = '';        // メモに自動で付ける「何の場面か」
  const caseTitle = (id) => ((SC.cases || []).find((c) => c.id === id) || {}).title || id;
  // いまいる場所（地図の名前とマス）と進み具合
  function where() {
    const now = nextCase();
    const hatNote = save.hat ? '／制帽をかぶっている' : '';   // 診断用（制帽が いつの間にか かぶっている、というメモの 原因を 確かめる）
    // 書類を出す前・寝る前は次の事件はまだ始まっていない
    const state = save.paper ? '書類を出す前' : save.rest ? '寝る前' : '';
    if (now && state) return (save.day || 1) + '日目・' + TIME_NAMES[timeOfDay()] + '／場所 ' + save.map + ' (' + save.x + ', ' + save.y + ')／' + state + '（次は「' + now.title + '」）';
    return (save.day || 1) + '日目・' + TIME_NAMES[timeOfDay()] + '／場所 ' + save.map + ' (' + save.x + ', ' + save.y + ')' + hatNote + '／' + (now ? (save.calm > 0 ? '静かな時間（次は「' : 'いまの事件「') + now.title + (save.calm > 0 ? '」）' : '」') : '事件は全部解決');
  }
  // 画面にいない声には印をつける
  const label = (name) => (/（無線）$/.test(name) ? '📻 ' + name : /^電話の/.test(name) || /^声（/.test(name) ? '📞 ' + name : name === 'テレビ' ? '📺 ' + name : name);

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
      // このボタンの上で指を下ろしたときだけ選ぶ（前のタップが選択肢に当たらないように）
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
  // 長い文は 1つの画面に つめこまず、文の切れ目で 分けて 何画面かに する（PAGE_MAX 文字まで）
  const PAGE_MAX = 54;
  function splitText(t) {
    if (typeof t !== 'string' || t.length <= PAGE_MAX) return [t];
    const m = t.match(/^（([^（）]*)）$/);   // 地の文の かっこは 各画面に つけ直す
    const wrap = m ? (s) => '（' + s + '）' : (s) => s;
    const body = m ? m[1] : t;
    const out = [];
    let cur = '';
    const push = (s) => { if (s) out.push(s); };
    body.split('\n').forEach((para) => {
      const sentences = para.match(/[^。！？!?…]+[。！？!?…]*[」』）)]*/g) || [para];
      sentences.forEach((p) => {
        if ((cur + p).length <= PAGE_MAX) { cur += p; return; }
        push(cur);
        cur = '';
        if (p.length <= PAGE_MAX) { cur = p; return; }
        // 1文が 長すぎるときは、読点で 分ける
        (p.match(/[^、，,]+[、，,]?/g) || [p]).forEach((s) => {
          if ((cur + s).length <= PAGE_MAX) cur += s;
          else { push(cur); cur = s; }
        });
      });
      push(cur);
      cur = '';
    });
    return out.length ? out.map(wrap) : [t];
  }
  const splitLines = (lines) => lines.flatMap((e) => {
    if (!Array.isArray(e)) return [e];
    const parts = splitText(e[1]);
    return parts.map((p, i) => (i === 0 ? [e[0], p].concat(e.slice(2)) : [e[0], p, e[2]]));
  });
  // 怒っているせりふは、毎回 指定しなくても 自動で 跳ねて 怒りマークが 出る
  //   ・怒りの印（mark: 'anger'）の人は、いつも 怒っている
  //   ・「！」が 2つ以上、または「！」と 怒りの言葉（〜だろうが、うるせえ、冗談じゃ…）。地の文と 心の声は 対象外
  const ANGRY_WORDS = /(だろうが|じゃねえ|じゃねーか|ねえんだよ|ねえよ|やがる|てめえ|ふざけ|うるせ|くそ|クソ|ばかやろ|バカ野郎|なめ|黙れ|出ていけ|冗談じゃ|許さ|いい加減|なんとか言え|ざけんな|おい！|待て！)/;
  function autoAngry(text, who, name) {
    if (who && who.some((n) => n && n !== 'hero' && n.mark === 'anger')) return true;
    if (typeof text !== 'string' || /^（/.test(text) || /心の声|無線/.test(name || '')) return false;
    const bang = (text.match(/！/g) || []).length;
    return bang >= 2 || (bang >= 1 && ANGRY_WORDS.test(text));
  }
  function say(name, lines, done, who) {
    manyTalk = false;
    lift = 0;
    talking = { name, lines: [].concat(lines).flatMap(splitText), i: 0, done, who };
    angryLine = autoAngry(talking.lines[0], who, name);
    lineAt = performance.now();
    render(name, talking.lines[0], null, who);
  }
  function next() {
    if (!talking || choosing) return;
    if (typing) return finishTyping();
    if (performance.now() - shownAt < WAIT_MS) return;
    Sound.sfx('talk');
    talking.i += 1;
    if (talking.i < talking.lines.length) {
      angryLine = autoAngry(talking.lines[talking.i], talking.who, talking.name);
      lineAt = performance.now();
      return render(talking.name, talking.lines[talking.i], null, talking.who);
    }
    const done = talking.done;
    close();
    if (done) done();
  }
  // click ではなく pointerdown。click だと A を押した同じタップが出たばかりの枠に当たって 1つ目が飛ぶ
  dialog.addEventListener('pointerdown', (e) => { e.preventDefault(); next(); });

  // ---------- タスクロック ----------
  // 必要な pt。決まっていなければ 1〜3 のどれかを選んで覚えておく（開けるまで同じ）
  function costOf(g) {
    if (g.cost) return g.cost;
    save.costs = save.costs || {};
    if (!save.costs[g.id]) {
      save.costs[g.id] = 1 + Math.floor(Math.random() * 3);
      store();
    }
    return save.costs[g.id];
  }
  // ロックされている所のバー（黄色と黒のしま）。横長なら横向き、そうでなければ縦向き
  function drawLocks(m, cx, cy) {
    const groups = {};
    (m.gates || []).filter((g) => !save.opened[g.id] && !g.hidden).forEach((g) => {
      const key = g.id + (g.part || ''); // part が違えば離れた所の別のバー（鍵は同じ）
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
      // 鍵の札と必要な pt（event の 門には 札を 出さない）
      if (r.gate.event) return;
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
    // event: true の 門は ポイントでは 開かない（話が 進むと 開く。札も 出さない）
    if (g.event) return say('', g.text || ['（いまは 入れない。）']);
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
      render('', cost + ' pt 使って先へ進みますか？（今は ' + have + ' pt）', [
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

  // ---------- 町のできごと（くだらないケンカなど。中身は scenario.js の events） ----------
  // lines: [[話す人, せりふ], …] → 選ぶ → えらんだ分と end を話しておしまい（save.opened[名前] に残る）
  let angerOn = new Set(); // せりふの 途中から 怒りマークを 出している 人の 名前（事件が 始まる・終わると 空にする）
  function play(lines, done, many) {
    lines = splitLines(lines);
    let i = 0;
    const step = () => {
      if (i >= lines.length) return done && done();
      const [name, text, mood, fx] = lines[i];
      i += 1;
      // 4つ目: { anger: ['名前', …] } … その行から、その人たちの 頭に 怒りマークが 出る（愚痴を聞くお客さん）
      if (fx && fx.anger) fx.anger.forEach((n) => angerOn.add(n));
      say(name, [text], step);
      manyTalk = many;
      angryLine = mood === 'angry' || (mood !== 'calm' && autoAngry(text, speakersOf(name), name));   // mood: 'calm' で 打ち消せる
      lineAt = performance.now();
    };
    step();
  }
  // この事件で話す画面の人（主人公も）が 2人以上か。電話の声や地の文は数えない
  function isCrowd(ev) {
    const lines = [].concat(ev.lines, ...(ev.choices || []).map((c) => c.lines), ev.end || []);
    const who = new Set();
    lines.forEach(([name]) => speakersOf(name).forEach((s) => who.add(s)));
    return who.size >= 2;
  }
  // cases の stand: { map, x, y, dir, dy } … その事件の間主人公が立つ場所（裁判の証言台）。dy は絵を下へずらす量
  let standing = null;
  function takeStand(c) {
    if (!c || !c.stand) return;
    standing = c.stand;
    Object.assign(save, { map: standing.map, x: standing.x, y: standing.y, dir: standing.dir });
    const dark = document.getElementById('fade');
    dark.classList.add('on');
    setTimeout(() => dark.classList.remove('on'), 350);
  }
  // 事件が解決したあとの共通の処理（話しかけて終わる事件も、調べて終わる事件も、ここを通る）
  function solveCase(id) {
    angerOn = new Set();
    const c = caseOf(id) || {};
    save.opened[id] = true;
    if (c.gives && c.gives.books) save.books = c.gives.books.slice();   // 買った本（机で読める）
    save.hunt = 0;
    save.calm = 0;
    save.busy = true; // この日に何か片づけた（朝 → 昼）
    if (!c.story) save.today = (save.today || 0) + 1;
    Sound.sfx('point');
    const next = nextCase();
    if (c.paper) {           // 書類がたまる。出すまで帰れない
      save.rest = true;
      save.late = true;      // 書類のあった日は寝るまで夜
      save.paper = id;
      store();
      return say('ロレッタ（無線）', c.paper.radio);
    }
    if (next && next.chain) return ring(next); // 続きの場面
    if (c.endsDay || (!c.story && save.today >= PER_DAY)) {
      save.rest = true;
      store();
      return say('', c.endsMsg || '（今日の仕事はここまで。家に帰って、2階のベッドで寝よう。）');
    }
    if (next) save.calm = drawCalm();
    store();
    if (!next) return say('ドロシー（無線）', ALL_DONE);
    if (!save.calm) begin(next);
  }
  function startEvent(id) {
    angerOn = new Set();
    takeStand(caseOf(id));
    scene = '事件「' + caseTitle(id) + '」';
    const ev = SC.events[id];
    const many = isCrowd(ev);
    const solved = () => solveCase(id);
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

  // 事件簿の「もう一度見る」：現場へ移って、そのときの人がいる状態で再現する（動き・吹き出し・跳ね方も同じ）。
  // ほかの選択肢も選べる。終わると元の場所に戻る。見返し中は保存しないので、セーブは変わらない
  function resetPeople() {
    Object.values(SC.maps).forEach((m) => (m.npcs || []).forEach((n) => {
      if (!n.born) n.born = { x: n.home ? n.home.x : n.x, y: n.home ? n.home.y : n.y };
      Object.assign(n, n.born);
      delete n.life;
      delete n.home;
      n.facing = null;
    }));
  }
  // その事件の相手のいる地図と、話しかける立ち位置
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
    // この事件が起きていたときの進み具合（前の事件までは解決ずみ）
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
    const end = () => say('', '（見返しはここまで。元の場所に戻ります）', back);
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
    // 目撃者の話は、遊んだときに聞いていた場合だけ
    const witness = () => {
      const w = c.witness && save.heard && save.heard[id] && people(map()).find((n) => n.name === c.witness.who);
      if (c.witness && save.heard && save.heard[id]) return say(c.witness.who + '【目撃者】', witnessLines(c), body, w ? [w] : []);
      body();
    };
    say('', '【見返し】' + c.title + '\n場所: ' + c.place, () => (c.radio ? say(c.radioBy || 'ドロシー（無線）', c.radio, witness) : witness()));
  }

  // ---------- 書類と 1日の区切り ----------
  function choose(text, options) {
    choosing = true;
    render('', text, options);
    talking = { lines: [], i: 0 };
  }
  // 署の机かロレッタに話しかけると、たまった書類を書ける（現実のタスクでためた pt を使う）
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
      return say('', '【書類】' + c.paper.title + '\n仕上げるには ' + cost + ' pt 必要。（今は ' + have + ' pt）\nTaskLog のタスクをクリアしよう。');
    }
    choose('【書類】' + c.paper.title + '\n' + cost + ' pt 使って書き上げる？（今は ' + have + ' pt）', [
      ['書く', () => {
        close();
        save.spent += cost;
        save.paper = null;
        store();
        showPoints();
        Sound.sfx('open');
        play((c.paper.done || []).concat([['', '（書類は出した。今日はもう帰れる。家の 2階のベッドで寝よう。）']]), null);
      }],
      ['あとで', close],
    ]);
  }
  // お店で飾りを買う（メニューの 🛒 お店から）。戻り値: 'ok' 買った / 'lack' ポイント不足 / 'have' もう持っている
  function buy(id) {
    const it = (SC.shop || []).find((s) => s.id === id);
    if (!it || (save.items && save.items[id])) return 'have';
    Points.refresh();
    showPoints();
    if (available() < it.cost) { Sound.sfx('no'); return 'lack'; }
    save.items = save.items || {};
    save.spent += it.cost;
    save.items[id] = true;
    store();
    showPoints();
    Sound.sfx('open');
    return 'ok';
  }
  // ---------- オープニングの仕組み（cases の inspect / desk / intro、本の机） ----------
  // inspect: { map, need, after, points: [{ key, x, y, w, h }] } … 調べる所を need か所 調べると、after の束が流れて事件が解決する
  // desk: { map, x, y, w, stand, choice } … その机を調べると事件が始まる（choice があれば「電話をかける」などの選択肢）
  // intro: { map } … その地図に入ると、事件のはじめの地の文が 1度だけ出る
  const evGroups = (id) => (SC.events[id] && SC.events[id].groups) || {};
  const inR = (x, y, r) => x >= r.x && x < r.x + (r.w || 1) && y >= r.y && y < r.y + (r.h || 1);
  function caseLook(x, y) {
    const c = currentCase();
    if (c && c.inspect && save.map === c.inspect.map) {
      const p = c.inspect.points.find((q) => inR(x, y, q));
      if (p) {
        const groups = evGroups(c.id);
        const st = (save.insp = save.insp || {});
        const done = (st[c.id] = st[c.id] || {});
        const first = !done[p.key];
        done[p.key] = true;
        const enough = Object.keys(done).length >= c.inspect.need;
        store();
        scene = '調べる「' + c.title + '」';
        play(groups[p.key] || [], () => {
          if (first && enough) {
            play(groups[c.inspect.after] || [], () => solveCase(c.id), false);
          }
        }, false);
        return true;
      }
    }
    if (c && c.desk && save.map === c.desk.map && inR(x, y, c.desk)) {
      if (c.desk.choice) {
        choose('どうする？', [[c.desk.choice, () => { close(); startEvent(c.id); }], ['やめる', close]]);
      } else startEvent(c.id);
      return true;
    }
    // 買った本を置く机（2階）
    if (save.books && save.map === 'floor2' && x === 4 && y === 3) {
      bookDesk();
      return true;
    }
    return false;
  }
  function bookDesk() {
    const g = evGroups('lr0e3');
    const line = (k) => (g[k] && g[k][0]) || ['', '…'];
    if (!save.booksPlaced) {
      save.booksPlaced = true;
      store();
      return say(line('本を置いた')[0], line('本を置いた')[1]);
    }
    choose('どうする？', [
      ['本を読む', () => {
        close();
        choose('どの本を読む？', save.books.map((t) => [t, () => {
          close();
          if (timeOfDay() === 'morning') return say(line('出勤前')[0], line('出勤前')[1]);
          say(line('眠くなる')[0], line('眠くなる')[1], () => {
            const c = currentCase();
            if (c && c.id === 'lr0e3') { save.opened[c.id] = true; Sound.sfx('point'); }
            nextDay();
          });
        }]).concat([['やめる', close]]));
      }],
      ['やめる', close],
    ]);
  }
  // 建物の外観の説明（扉の前に近づいたとき 1度だけ。店に入る前に見せる）
  function approachStep() {
    const c = currentCase();
    if (!c || !c.approach || talking || replaying) return;
    const a = c.approach;
    if (save.map !== a.map || !inR(save.x, save.y, a)) return;
    const seen = (save.intros = save.intros || {});
    const key = c.id + ':approach';
    if (seen[key]) return;
    seen[key] = true;
    store();
    play(evGroups(c.id)[a.key] || [], null, false);
  }
  // その地図に 入った（ドアから着いた）ら 事件が 始まる（cases の enterStart: { map }）
  function enterStep(arrived) {
    const c = currentCase();
    if (!arrived || !c || !c.enterStart || talking || replaying) return;
    if (save.map !== c.enterStart.map) return;
    startEvent(c.id);
  }
  // はじめの地の文（その地図に入ったとき 1度だけ）
  function introStep() {
    const c = currentCase();
    if (!c || !c.intro || talking || replaying) return;
    const seen = (save.intros = save.intros || {});
    if (seen[c.id] || save.map !== c.intro.map) return;
    seen[c.id] = true;
    store();
    const dark = document.getElementById('fade');
    if (c.intro.dark) { dark.classList.add('on'); document.body.classList.add('introdark'); }   // 暗いまま 1行 出してから 明るくする（部屋が先に見えない）
    play(SC.events[c.id].lines, () => { if (c.intro.dark) { dark.classList.remove('on'); document.body.classList.remove('introdark'); } }, false);
  }

  // ---------- セーブのスロット ----------
  // いまのセーブの中（save.slots）に、スロット 1〜3 と「自動」（ロード・はじめから の直前に自動で残す）を持つ。
  // ポイント（earned・tasks）はスロットに入れない（現実のタスクでためた分は、どのセーブでも同じ）。
  const MAPNAMES = { floor1: 'ラリーの家（1階）', floor2: 'ラリーの家（2階）', town: '町', police: '警察署', court: '裁判所', diner: 'ダイナー', market: 'スーパー', church: '教会', school: '学校', bar: 'バー', trailer: 'コーディの家', george: 'ジョージの家', realty: 'バーロー不動産', mall: 'モール' };
  function slotSnap() {
    const o = JSON.parse(JSON.stringify(save));
    delete o.slots; delete o.earned; delete o.tasks;
    return o;
  }
  function slotMeta() {
    const ids = (SC.cases || []).map((c) => c.id);
    return { at: Date.now(), day: save.day || 1, where: MAPNAMES[save.map] || save.map, time: TIME_NAMES[timeOfDay()], solved: ids.filter((i) => save.opened[i]).length, total: ids.length };
  }
  function slotList() {
    const s = save.slots || {};
    const out = {};
    ['1', '2', '3', 'auto'].forEach((k) => { out[k] = s[k] ? s[k].meta : null; });
    return out;
  }
  function slotSave(k) {
    if (talking || replaying) return false;
    save.slots = save.slots || {};
    save.slots[k] = { snap: slotSnap(), meta: slotMeta() };
    store();
    return true;
  }
  function reloadWith(next) {
    storage.set(JSON.stringify(next));
    location.reload();
  }
  function slotLoad(k) {
    const s = save.slots && save.slots[k];
    if (!s || talking || replaying) return false;
    save.slots.auto = { snap: slotSnap(), meta: slotMeta() };   // いまの進み具合も残しておく
    reloadWith(Object.assign(fresh(), s.snap, { slots: save.slots, earned: save.earned, tasks: save.tasks, v: SC.version }));
    return true;
  }
  function newGame() {
    if (talking || replaying) return false;
    save.slots = save.slots || {};
    save.slots.auto = { snap: slotSnap(), meta: slotMeta() };
    reloadWith(Object.assign(fresh(), { day: 1, slots: save.slots, earned: save.earned, tasks: save.tasks }));
    return true;
  }

  // ---------- 探し回る夜（cases の search: { map, call1At, call2At, dawnAt, marks }） ----------
  // 家に帰ると散らかっている。コーディを探して家の中を歩く（外へは出られない）→ しばらくすると外へ出られる。
  // 見つからないまま、家で寝るか、外をうろついて朝になる。save.srch = { phase: 'in' | 'out', steps, out, trailer }
  const HOUSE = ['floor1', 'floor2'];
  const searchCase = () => { const c = currentCase(); return c && c.search ? c : null; };
  function searchStep(arrived) {
    const c = searchCase();
    if (!c || talking || replaying) return;
    const sc = c.search;
    let s = save.srch;
    if (!s) {
      if (!arrived || save.map !== sc.map) return;
      save.srch = { phase: 'in', steps: 0, out: 0 };
      store();
      return play(SC.events[c.id].lines, null, false);
    }
    const m = sc.marks;
    if (s.phase === 'in') {
      if (!HOUSE.includes(save.map)) return;
      s.steps += 1;
      if (s.steps === sc.call1At) say(m.call1[0], m.call1[1]);
      else if (s.steps === sc.call2At) { s.phase = 'out'; say(m.call2[0], m.call2[1]); }
    } else if (!HOUSE.includes(save.map)) {
      if (save.map === 'trailer' && !s.trailer) { s.trailer = true; say(m.trailer[0], m.trailer[1]); }
      s.out += 1;
      if (s.out === sc.dawnAt) {
        say(m.dawn[0], m.dawn[1], () => {
          Object.assign(save, { map: sc.wake.map, x: sc.wake.x, y: sc.wake.y, dir: 'down' });
          finishSearch(c);
        });
      }
    }
    store();
  }
  function finishSearch(c) {
    save.opened[c.id] = true;
    save.srch = null;
    Sound.sfx('point');
    nextDay();
  }
  // 次の日の朝にする（ベッドで寝る・朝まで歩き回った）
  function nextDay() {
    save.day = (save.day || 1) + 1;
    save.rest = false;
    save.late = false;
    save.busy = false;
    save.today = 0;
    // 朝は少し歩いてから次の事件
    const nx = nextCase();
    save.calm = nx && !nx.chain ? 6 + Math.floor(Math.random() * 18) : 0;   // つづきの場面（chain）は 待たずに すぐ始まる
    store();
    const dark = document.getElementById('fade');
    dark.classList.add('on');
    setTimeout(() => {
      dark.classList.remove('on');
      say('', '（' + save.day + '日目の朝だ。）');
    }, 900);
  }
  function bed(look) {
    const sc = searchCase();
    if (sc && save.srch) {
      const m = sc.search.marks;
      if (save.srch.phase === 'in') return say(m.bed[0], m.bed[1]);
      return choose('今日はもう寝る？', [
        ['寝る', () => { close(); say(m.sleep[0], m.sleep[1], () => finishSearch(sc)); }],
        ['まだ起きている', close],
      ]);
    }
    if (save.paper) return say('', '（書類を出していないのに寝たら、あしたのロレッタがこわい。）');
    if (!save.rest && look && look.lines) return play(look.lines, null, false);   // ベッドの下の探索（寝られるときは 寝る選択肢）
    if (!save.rest) return say('', ['俺のベッドだ。', 'まだ寝るには早い。']);
    choose('今日はもう寝る？', [
      ['寝る', () => {
        close();
        nextDay();
      }],
      ['まだ起きている', close],
    ]);
  }

  // ---------- 時間帯（現実の時計ではなく、事件の進みで変わる） ----------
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
  // 時間帯の色をかぶせる。夜の外では街灯がともる
  const SKY = { morning: ['source-over', 'rgba(255, 206, 150, 0.12)'], evening: ['multiply', '#ffb27a'], night: ['multiply', '#5a66a8'] };
  function drawSky(m, cx, cy) {
    const time = timeOfDay();
    const outside = m.tile === 32;
    let sky = SKY[time];
    // 家や店の中は外の空の色に引きずられない。夜だけ照明のごく薄い暖かい色
    if (!outside) sky = time === 'night' ? ['multiply', '#efe4d4'] : null;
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

  // 直した所を見に行く（メモの「確認する」）。見ている間は保存しない。「確認を終わる」で全部元に戻る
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

  // 警察署のロッカー：制帽をかぶる／ぬぐ
  function hatLocker() {
    choosing = true;
    render('', save.hat ? '俺のロッカーだ。制帽をしまう？' : '俺のロッカーだ。制帽が入っている。', [
      [save.hat ? '帽子をぬぐ' : '帽子をかぶる', () => {
        save.hat = !save.hat;
        store();
        close();
        say('', save.hat ? '制帽をかぶった。……うん、事件が起きそうな気がする。' : '制帽をロッカーにしまった。');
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
    // reach: 2 や 3 の人は、受付やカウンター、鉄格子ごしに離れていても話せる
    let n = npcAt(x, y);
    for (let k = 1; !n && k < 3; k++) {
      const far = npcAt(x + dx * k, y + dy * k);
      if (far && far.reach > k) n = far;
    }
    if (n && save.paper && n.name === 'ロレッタ巡査') return offerPaper();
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
      // 話し終わったら少し間をおいて自分の用事に戻る
      say(n.name, Life.linesFor(n, save.opened), () => { n.life.until = performance.now() + 1200; }, [n]);
      return;
    }
    const g = gateAt(x, y);
    if (g) return tryGate(g);
    if (caseLook(x, y)) return;
    const look = (map().looks || []).find((l) => inRect(x, y, l.x, l.y, l.w || 1, l.h || 1));
    if (look) {
      if (look.action === 'hat') return hatLocker();
      if (look.action === 'bed') return bed(look);
      if (look.action === 'paper' && save.paper) return offerPaper();
      if (look.lines) { scene = '調べる'; return play(look.lines, null, false); }   // 家の探索（日記・手紙・古い跡など）
      say('', look.text);
    }
  }

  // 地図の端から外へ歩いたら隣の地図へ（行き先は地図の edges）
  //   '地図名' … 同じ高さの反対側の端へ（通りの左右）
  //   { to, tx, ty } … 決まった場所へ。配列なら x が max 以下の最初の物
  // 着く所がふさがっていたら、いちばん近い歩ける所へ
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
      // 左右の端へ着くときは高さを、上下の端へ着くときは横をずらしてさがす
      const spots = d === 'left' || d === 'right' ? (fixed && ty === high - 1 ? [[tx - k, ty], [tx + k, ty]] : [[tx, ty - k], [tx, ty + k]]) : [[tx - k, ty], [tx + k, ty]];
      const spot = spots.find(([x, y]) => passable(x, y));
      if (spot) {
        [save.x, save.y] = spot;
        if (fixed) latch = Pad.held; // 広場の出入りはいったん止まる
        store();
        return true;
      }
    }
    save.map = from; // 着ける所が無い
    return false;
  }

  let bumped = null;
  // 移動（ドア・階段）の直後は、押したままの向きでは歩かない（着いた先ですぐ戻らないように）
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
        say('ロレッタ（無線）', 'ラリー、書類。出すまで帰さないって言ったでしょ。署のあんたの机で書けるから。');
        return;
      }
      if (w && save.srch && save.srch.phase === 'in' && save.map === 'floor1' && !HOUSE.includes(w.to)) {
        // 探している間は外へ出られない
        const [bx, by] = DIRS[BACK[save.dir]];
        save.x += bx;
        save.y += by;
        latch = Pad.held;
        store();
        const m = searchCase().search.marks;
        say(m.door[0], m.door[1]);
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
      searchStep(!!w);
      introStep();
      approachStep();
      enterStep(!!w);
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
      // 関門はぶつかっただけでも話が出る（押しっぱなしでは 1回だけ）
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
    if (/[?&]fullmap/.test(location.search)) scale = 1;   // 開発用: 町全体を 1枚に 描く（?fullmap）
    canvas.width = Math.ceil(window.innerWidth / scale);
    canvas.height = Math.ceil(window.innerHeight / scale);
    ctx.imageSmoothingEnabled = false;
  }
  window.addEventListener('resize', resize);
  resize();

  // 同じ場所はいつも同じ模様になるように、場所から番号を作る
  // [[名前, 割合]] から場所ごとに 1つ選ぶ（total のうち割合ぶん。どれでもなければ null）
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
  // 部屋の仕切り。1マスずつ枠を描くとブロックが並んで見えるので、
  // 全面を同じ色でぬり、線は仕切りではないマスと接する辺にだけ引く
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
    // 内側の角の点
    [[-1, -1, 0, 0], [1, -1, T - 1, 0], [-1, 1, 0, T - 1], [1, 1, T - 1, T - 1]].forEach(([dx, dy, cx, cy]) => {
      if (open(dx, dy)) ctx.fillRect(px + cx, py + cy, 1, 1);
    });
  }
  function drawImage(name, x, y, h) {
    const a = artOf(map());
    const f = frameIn(a, name);
    if (f) {
      const hh = h === undefined ? f[3] : Math.min(h, f[3]); // h: 上からこの高さだけ描く
      ctx.drawImage(a.sheet, f[0], f[1], f[2], hh, x, y, f[2], hh);
    }
    return !!f;
  }
  // 町の家の通路と車庫の前: 家ごとの幅の舗装を、階段の下から歩道の手前（草でなくなる所）までくり返す
  function drawWays(m, cx, cy) {
    objectsOf(m).forEach(([name, ox, oy]) => {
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
  // 人は 32×32 のチップ。1ドット = 地図の 16ドットマスの 1ドット（室内の家具と同じ大きさ。町では 2倍）。
  // 足はマスの下にそろえ、左右はマスのまん中（はみ出す）
  // walkFrame: 0=立ち 1=片足 2=立ち 3=もう片方の足
  function drawChara(name, x, y, dir, walkFrame) {
    const sheet = name === 'hero' && save.hat ? 'hero_cap' : name; // 制帽をかぶっている
    Chara.draw(ctx, sheet, x - T / 2, y - T, dir, walkFrame, T * 2);
  }
  // 怒ったせりふが出た直後に小さく 2回だけ跳ねる（ずっと動いていると見ていて疲れる）
  const HOP_MS = 300; // 1回ぶん
  let lift = 0;       // いま跳ねている高さ（確認用）
  function hop(now) {
    const t = now - lineAt;
    lift = t >= 0 && t < HOP_MS * 2 ? Math.round(Math.abs(Math.sin((t / HOP_MS) * Math.PI)) * ((3 * T) / 16)) : 0;
    return lift;
  }
  // 頭の上の吹き出し（点が 3つ）
  function drawBubble(cx_, y, now) {
    const u = T / 16;
    const box = (a, b, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(Math.round(cx_ + a * u), Math.round(y + b * u), w * u, h * u); };
    box(-7, -2, 14, 9, '#3a3446');
    box(-6, -1, 12, 7, '#fffaf2');
    box(-2, 7, 3, 2, '#3a3446');
    box(-1, 6, 2, 2, '#fffaf2');
    for (let i = 0; i < 3; i++) box(-4 + i * 3, 2, 2, 2, '#7c5ce0');
  }
  // 目撃者の目印（白い札に「？」）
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
  // 小さな動物（16×16 のドット。1文字 = 1ドット）
  const CRITTERS = {
    dog: ['................', '................', '................', '................', '................', '..oo......oo....', '.obbo....obbo...', '.obboooooobbo...', '..obbbbbbbbo....', '..obebbbbebo..o.', '..obbbnnbbbo.obo', '...obbwwbbo..obo', '..obbbwwbbboobo.', '..obbbbbbbbbbbo.', '..obo.obo.obbo..', '..oo..oo..oo.o..'],
    gnome: ['................', '.......oo.......', '......orro......', '.....orrrro.....', '.....orrrro.....', '....orrrrrro....', '...oooooooooo...', '....osesseso....', '....owsppswo....', '...owwwwwwwwo...', '...obwwwwwwbo...', '..obbbwwwwbbbo..', '..osbbbwwbbbso..', '...obbbbbbbbo...', '...oddo..oddo...', '...oooo..oooo...'],
    rabbit: ['................', '................', '....oo..oo......', '...owwoowwo.....', '...owpoowpo.....', '...owpoowpo.....', '...owwoowwo.....', '..owwwwwwwwo....', '..owewwwwewo....', '..owwwppwwwo....', '...owwwwwwo.....', '..owwwwwwwwo....', '..owwwwwwwwwo...', '..owwwwwwwwwwo..', '..owoowwwoowo...', '...o..ooo..o....'],
  };
  function drawCritter(kind, x, y) {
    const u = T / 16;
    // 小人は服の色がちがう（r: 赤い帽子、b: 青い服、s: はだ、d: くつ）
    const pal = Object.assign({ o: '#4a3844', b: '#c8935c', e: '#2a2230', n: '#3a2830', w: '#f8f4ee', p: '#f0a0ac' }, kind === 'gnome' ? { b: '#4a74b8', r: '#d0403c', s: '#f2c4a0', d: '#6a4630' } : {});
    (CRITTERS[kind] || []).forEach((row, j) => {
      for (let i = 0; i < row.length; i++) {
        if (row[i] === '.') continue;
        ctx.fillStyle = pal[row[i]];
        ctx.fillRect(x + i * u, y + j * u, u, u);
      }
    });
  }
  // 怒っている印（赤い 4つのかぎ形）
  function drawAnger(x, y) {
    const u = T / 16;
    ctx.fillStyle = '#d8363a';
    [[0, 2, 3, 1], [2, 0, 1, 3], [4, 0, 1, 3], [4, 2, 3, 1], [0, 4, 3, 1], [2, 4, 1, 3], [4, 4, 3, 1], [4, 4, 1, 3]].forEach(([a, b, w, h]) => ctx.fillRect(x + a * u, y + b * u, w * u, h * u));
  }
  function camera(pos, view, size) {
    return size <= view ? Math.round((size - view) / 2) : Math.round(Math.max(0, Math.min(size - view, pos + T / 2 - view / 2)));
  }

  let view = null; // カメラのいまの位置
  function draw(now) {
    const m = map();
    if ((m.tile || 16) !== sized) resize(); // 室内と町を行き来した
    const p = walk ? Math.min(1, (now - walk.start) / walk.ms) : 1;
    const hx = (walk ? walk.fx + (save.x - walk.fx) * p : save.x) * T;
    const hy = (walk ? walk.fy + (save.y - walk.fy) * p : save.y) * T;
    // 話し手が画面の外（や会話の枠の下）にいるときは、その人の方へカメラを向ける
    let tx = camera(hx, canvas.width, m.tiles[0].length * T);
    let ty = camera(hy, canvas.height, m.tiles.length * T);
    const far = talking && speakers.find((s) => s !== 'hero');
    if (far) {
      const sx = far.x * T - tx;
      const sy = far.y * T - ty;
      const bottom = canvas.height - 190 / scale; // 会話の枠のぶん
      if (sx < T / 2 || sx > canvas.width - T * 1.5) tx = camera(far.x * T, canvas.width, m.tiles[0].length * T);
      if (sy < T * 1.5 || sy > bottom - T) ty = camera(far.y * T, canvas.height, m.tiles.length * T);
    }
    if (!view || view.map !== m || view.t !== T) view = { map: m, t: T, x: tx, y: ty, sliding: false };
    if (far) view.sliding = true;
    if (view.sliding) {              // 話し手へ向けるとき・戻るときだけなめらかに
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
        // 草の上にところどころ花や草むらを置く
        const extra = tile.deco && pick(tile.deco, x + 101, y + 57, 1000);
        if (extra) drawImage(extra, x * T - cx, y * T - cy);
      }
    });

    drawWays(m, cx, cy);

    // 下にあるものほど手前に描く
    const list = [];
    objectsOf(m).forEach(([name, ox, oy]) => {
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
        const low = n.critter ? 0 : -T / 2; // 目印の高さ（人の頭は動物より半マス上）
        const angry = n.mark === 'anger' && (eventOf(n) || n.bystander || n.alwaysAngry);
        if (mine) {
          // 話している人：吹き出し。怒っているせりふなら跳ねて、怒りの印も点滅
          if (manyTalk) drawBubble(px + T / 2, py - dy + low - (T * 6) / 16, now);
          if (angryNow) drawAnger(px + T - (3 * T) / 16, py - dy + low - (T * 8) / 16);
        } else if (angerOn.has(n.name)) {
          drawAnger(px + T - (6 * T) / 16, py + low - (T * 10) / 16);
        } else if (!talkingNow && n.mark !== false) {
          // 怒りの印は事件の相手とその場の怒っている人。「！」は事件の相手だけ
          if (angry) drawAnger(px + T - (6 * T) / 16, py + low - (T * 10) / 16);
          else if (eventOf(n)) drawNotice(px + T / 2, py + low - (T * 13) / 16);
        }
        // 目撃者の「？」（まだ話を聞いていないとき）
        const wc = !talkingNow && witnessCase(n);
        if (wc && !heardAll(wc)) drawAsk(px + T / 2, py + low - (T * 13) / 16);
      }]);
    });
    if (m.traffic && artOf(m).sheet) Life.drawCars(m, list, ctx, artOf(m).sheet, carFrame, cx, cy);
    const pose = walk && p < 0.75 ? (step % 2 ? 1 : 3) : 0;
    list.push([hy + T + 0.1, () => {
      const mine = !!talking && speakers.includes('hero');
      const dy = mine && angryLine ? hop(now) : 0;
      // 証言台に立っている間は少し下にずらして、足が台に隠れるように
      const onStand = standing && save.map === standing.map && save.x === standing.x && save.y === standing.y && !walk;
      const low = onStand ? Math.round(((standing.dy || 0) * T) / 16) : 0;
      drawChara('hero', Math.round(hx) - cx, Math.round(hy) - cy - dy + low, save.dir, pose);
      if (mine) {
        if (manyTalk) drawBubble(Math.round(hx) - cx + T / 2, Math.round(hy) - cy - dy - (T * 23) / 16, now);
        if (angryLine) drawAnger(Math.round(hx) - cx + T - (3 * T) / 16, Math.round(hy) - cy - dy - T);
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
      if (!window.confirm('セーブ（場所・ポイント・ゲーム内タスク）を消して最初からにしますか？')) return;
      localStorage.removeItem(SAVE_KEY);
      localStorage.removeItem('tq_debug_points');
      location.reload();
    });
  }

  Pad.mount(document.getElementById('stage'), pressA);
  // ゲームの はじめ（2階）の 1行。まだ見せていないなら、最初から 暗くしておく
  { const c0 = currentCase(); if (c0 && c0.intro && c0.intro.dark && !(save.intros || {})[c0.id]) {
      const fd = document.getElementById('fade');
      fd.style.transition = 'none';          // 最初から 真っ暗（だんだん暗くしない）
      fd.classList.add('on');
      requestAnimationFrame(() => requestAnimationFrame(() => { fd.style.transition = ''; }));
    } }
  setTimeout(introStep, 50);
  // ブラウザは一度さわるまで音を出せない
  ['pointerdown', 'keydown'].forEach((n) => document.addEventListener(n, () => Sound.unlock(), true));
  onResume();
  requestAnimationFrame(loop);

  // 動作確認用
  const spot = () => { const c = currentCase(); if (!c) return null; if (c.desk && c.desk.stand) return { map: c.desk.map, x: c.desk.stand.x, y: c.desk.stand.y, dir: c.desk.stand.dir, name: '机' }; const keepMap = save.map; const st = stageOf(c.id); save.map = keepMap; return st && { map: st.key, x: st.x, y: st.y, dir: st.dir, name: st.n.name }; }; // テスト用
  window.Game = { spot, peek, replay, where, get time() { return timeOfDay(); }, get save() { return save; }, introStep, enterStep, solveCase, passable: (m, x, y) => { const keep = save.map; save.map = m; const r = passable(x, y); save.map = keep; return r; }, slotList, slotSave, slotLoad, newGame, get talking() { return !!talking; }, get angry() { return angryLine; }, get bubble() { return manyTalk && speakers.length > 0; }, get lift() { return lift; }, get speaking() { return speakers.map((n) => (n === 'hero' ? 'ラリー' : n.name)); }, get cam() { return view && { x: view.x, y: view.y, w: canvas.width, h: canvas.height, scale, t: T }; }, available, buy, pressA, searchStep, store, refresh: showPoints };
})();
