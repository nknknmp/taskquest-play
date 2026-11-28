// ゲームの仕組み。物語や地図は data/scenario.js に書く（ここは直さなくてよい）。
(function () {
  'use strict';
  const T = 16;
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
  let sheet = null;
  const FALLBACK = { grass: '#7eb05c', sidewalk: '#c4c0b6', road: '#5c5c64', road_line: '#8a8248', floor_wood: '#b98a5a', wall_top: '#d8ccb0', wall_bottom: '#c8bc9c', mat: '#963c3c' };
  if (window.ATLAS) {
    const img = new Image();
    img.onload = () => { sheet = img; };
    img.src = window.ATLAS.src;
  }
  const frame = (name) => (sheet && window.ATLAS.f[name]) || null;

  // ---------- セーブ ----------
  // アプリでは本体に保存する（ネット版と内蔵版のどちらを開いても同じセーブになる）
  const storage = window.Android && window.Android.getSave
    ? { get: () => window.Android.getSave(), set: (v) => window.Android.setSave(v) }
    : { get: () => localStorage.getItem(SAVE_KEY), set: (v) => localStorage.setItem(SAVE_KEY, v) };
  const fresh = () => ({ map: SC.start.map, x: SC.start.x, y: SC.start.y, dir: SC.start.dir || 'down', spent: 0, opened: {} });
  let save = fresh();
  try {
    const raw = JSON.parse(storage.get() || 'null');
    if (raw) {
      save = Object.assign(fresh(), raw);
      // 地図の名前が変わっていたら 場所だけ最初に戻す（使ったポイントは残す）
      if (!SC.maps[save.map]) Object.assign(save, { map: SC.start.map, x: SC.start.x, y: SC.start.y });
    }
  } catch (e) { /* こわれていたら 最初から */ }
  const store = () => storage.set(JSON.stringify(save));

  // 使えるポイント = もらった合計 − ゲームで使った分
  const available = () => Math.max(0, Points.total - save.spent);
  function showPoints() {
    document.getElementById('points').textContent = Points.linked ? available() + ' pt' : 'TaskLog が見つかりません';
  }

  // ---------- 地図 ----------
  const map = () => SC.maps[save.map];
  const tileAt = (x, y) => {
    const row = map().tiles[y];
    return row && x >= 0 && x < row.length ? SC.legend[row[x]] : null;
  };
  const warpAt = (x, y) => (map().warps || []).find((w) => w.x === x && w.y === y);
  const npcAt = (x, y) => (map().npcs || []).find((n) => n.x === x && n.y === y);
  const inRect = (x, y, rx, ry, w, h) => x >= rx && x < rx + w && y >= ry && y < ry + h;
  const gateAt = (x, y) => (map().gates || []).find((g) => !save.opened[g.id] && inRect(x, y, g.x, g.y, g.w || 1, g.h || 1));
  function objectBlocks(x, y) {
    return (map().objects || []).some(([name, ox, oy]) => {
      const m = window.ATLAS && window.ATLAS.meta[name];
      if (!m || !m.solid) return false;
      const [l, t, r, b] = m.solid;
      return x >= ox + l && x <= ox + r && y >= oy + t && y <= oy + b;
    });
  }
  function passable(x, y) {
    const tile = tileAt(x, y);
    if (!tile || gateAt(x, y) || npcAt(x, y)) return false;
    if (warpAt(x, y)) return true;
    return !tile.solid && !objectBlocks(x, y);
  }

  // ---------- 会話 ----------
  let talking = null; // { lines, i, name, done }
  let choosing = false;

  function render(name, text, choices) {
    dialog.innerHTML = '';
    const box = document.createElement('div');
    box.className = 'box';
    if (name) {
      const n = document.createElement('div');
      n.className = 'name';
      n.textContent = name;
      box.appendChild(n);
    }
    const p = document.createElement('p');
    p.textContent = text;
    box.appendChild(p);
    (choices || []).forEach(([label, fn]) => {
      const b = document.createElement('button');
      b.className = 'choice';
      b.textContent = label;
      b.addEventListener('click', (e) => { e.stopPropagation(); fn(); });
      box.appendChild(b);
    });
    dialog.appendChild(box);
    dialog.classList.add('show');
    document.body.classList.add('talking');
  }
  function close() {
    talking = null;
    choosing = false;
    dialog.classList.remove('show');
    document.body.classList.remove('talking');
  }
  function say(name, lines, done) {
    talking = { name, lines: [].concat(lines), i: 0, done };
    render(name, talking.lines[0]);
  }
  function next() {
    if (!talking || choosing) return;
    talking.i += 1;
    if (talking.i < talking.lines.length) return render(talking.name, talking.lines[talking.i]);
    const done = talking.done;
    close();
    if (done) done();
  }
  dialog.addEventListener('click', next);

  // ---------- ポイントの関門 ----------
  function tryGate(g) {
    Points.refresh();
    showPoints();
    say('', g.ask || [], () => {
      const have = available();
      if (have < g.cost) {
        say('', 'ここを進むには ' + g.cost + ' pt 必要です。（今は ' + have + ' pt）\nTaskLog のタスクをクリアしよう。');
        return;
      }
      choosing = true;
      render('', g.cost + ' pt 使って 先へ進みますか？（今は ' + have + ' pt）', [
        ['使う', () => {
          save.spent += g.cost;
          save.opened[g.id] = true;
          store();
          showPoints();
          close();
          if (g.done) say('', g.done);
        }],
        ['やめる', close],
      ]);
      talking = { lines: [], i: 0 };
    });
    if (!(g.ask && g.ask.length)) next();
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
    const n = npcAt(x, y);
    if (n) {
      n.facing = BACK[save.dir];
      const alt = (n.after || []).find((a) => save.opened[a.gate]);
      return say(n.name, alt ? alt.talk : n.talk);
    }
    const g = gateAt(x, y);
    if (g) return tryGate(g);
    const look = (map().looks || []).find((l) => inRect(x, y, l.x, l.y, l.w || 1, l.h || 1));
    if (look) say('', look.text);
  }

  let bumped = null;
  function update(now) {
    if (walk && now - walk.start >= STEP_MS) {
      walk = null;
      const w = warpAt(save.x, save.y);
      if (w) {
        save.map = w.to;
        save.x = w.tx;
        save.y = w.ty;
        save.dir = w.dir || save.dir;
      }
      store();
    }
    const d = Pad.held;
    if (!d) bumped = null;
    if (walk || talking || !d) return;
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
  function resize() {
    scale = Math.max(2, Math.floor(Math.min(window.innerWidth / (11 * T), window.innerHeight / (13 * T))));
    canvas.width = Math.ceil(window.innerWidth / scale);
    canvas.height = Math.ceil(window.innerHeight / scale);
    ctx.imageSmoothingEnabled = false;
  }
  window.addEventListener('resize', resize);
  resize();

  function drawImage(name, x, y) {
    const f = frame(name);
    if (f) ctx.drawImage(sheet, f[0], f[1], f[2], f[3], x, y, f[2], f[3]);
    return !!f;
  }
  function drawChara(name, x, y, dir, pose) {
    const f = frame(name);
    if (f) ctx.drawImage(sheet, f[0] + pose * T, f[1] + ROW[dir] * 32, T, 32, x, y - T, T, 32);
    else {
      ctx.fillStyle = name === 'hero' ? '#3a5fc0' : '#c05a3a';
      ctx.fillRect(x + 3, y, 10, 15);
    }
  }
  function camera(pos, view, size) {
    return size <= view ? Math.round((size - view) / 2) : Math.round(Math.max(0, Math.min(size - view, pos + T / 2 - view / 2)));
  }

  function draw(now) {
    const m = map();
    const p = walk ? Math.min(1, (now - walk.start) / STEP_MS) : 1;
    const hx = (walk ? walk.fx + (save.x - walk.fx) * p : save.x) * T;
    const hy = (walk ? walk.fy + (save.y - walk.fy) * p : save.y) * T;
    const cx = camera(hx, canvas.width, m.tiles[0].length * T);
    const cy = camera(hy, canvas.height, m.tiles.length * T);
    ctx.fillStyle = '#16131c';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    m.tiles.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        const tile = SC.legend[row[x]];
        if (!tile) continue;
        if (!drawImage(tile.img, x * T - cx, y * T - cy)) {
          ctx.fillStyle = FALLBACK[tile.img] || '#888';
          ctx.fillRect(x * T - cx, y * T - cy, T, T);
        }
      }
    });

    // 下にあるものほど 手前に描く
    const list = [];
    (m.objects || []).forEach(([name, ox, oy]) => {
      const f = frame(name);
      const bottom = oy * T + (f ? f[3] : T);
      list.push([bottom, () => {
        if (!drawImage(name, ox * T - cx, oy * T - cy)) {
          ctx.fillStyle = '#6a5a80';
          ctx.fillRect(ox * T - cx, oy * T - cy, T, T);
        }
      }]);
    });
    (m.gates || []).filter((g) => !save.opened[g.id]).forEach((g) => {
      for (let gx = g.x; gx < g.x + (g.w || 1); gx++) {
        for (let gy = g.y; gy < g.y + (g.h || 1); gy++) {
          list.push([(gy + 1) * T, () => {
            const f = g.img && frame(g.img);
            if (f) drawImage(g.img, gx * T - cx, (gy + 1) * T - f[3] - cy);
            if (g.mark === false) return;
            ctx.fillStyle = '#ffd84a';
            ctx.font = 'bold 9px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('🔒', gx * T - cx + 8, gy * T - cy + 4);
          }]);
        }
      }
    });
    (m.npcs || []).forEach((n) => {
      list.push([(n.y + 1) * T, () => drawChara(n.img, n.x * T - cx, n.y * T - cy, n.facing || n.dir || 'down', 0)]);
    });
    const pose = walk && p < 0.75 ? 1 + (step % 2) : 0;
    list.push([hy + T + 0.1, () => drawChara('hero', Math.round(hx) - cx, Math.round(hy) - cy, save.dir, pose)]);
    list.sort((a, b) => a[0] - b[0]).forEach((e) => e[1]());
  }

  function loop(now) {
    update(now);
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
      localStorage.removeItem(SAVE_KEY);
      localStorage.removeItem('tq_debug_points');
      location.reload();
    });
  }

  Pad.mount(document.getElementById('stage'), pressA);
  onResume();
  requestAnimationFrame(loop);

  // 動作確認用
  window.Game = { get save() { return save; }, available, pressA };
})();
