// 町で 勝手に 動くもの：道路を走る車と、自分の用事で 歩く人。
// 何を どこに置くかは data/scenario.js（地図の traffic と、npcs の route）に書く。
window.Life = (function () {
  'use strict';
  const CAR_SPEED = 70;     // 町のドット / 秒（1マス 32）
  const CAR_GAP = 48;       // 前の車との 間
  const HERO_GAP = 18;      // 主人公の手前で 止まる間
  const MARGIN = 192;       // 地図の端の 外に 出てから 反対側へ 回る幅
  const NPC_STEP_MS = 300;  // 人が 1マス歩く時間（主人公より ゆっくり）
  const DELTA = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
  const mod = (v, n) => ((v % n) + n) % n;

  // ---------- 車 ----------
  const traffic = new Map(); // 地図 → 車線ごとの状態
  const mapWidth = (m) => m.tiles[0].length * (m.tile || 16);

  function lanesOf(m, frameOf) {
    let st = traffic.get(m);
    if (st) return st;
    const T = m.tile || 16;
    const W = mapWidth(m);
    st = (m.traffic || []).map((lane) => ({
      rows: lane.rows,
      dir: lane.dir,
      loop: W + MARGIN * 2,
      cars: lane.cars.map((c) => {
        const f = frameOf(c.img);
        const len = f ? f[2] : 160;
        const left = c.x * T;
        // u: 進む向きに測った 前の端の位置（0 〜 loop）
        const front = lane.dir > 0 ? left + len : W - left;
        return { img: c.img, len, flip: c.face !== lane.dir, u: mod(front + MARGIN, W + MARGIN * 2) };
      }),
    }));
    traffic.set(m, st);
    return st;
  }
  const carLeft = (m, lane, c) => {
    const p = c.u - MARGIN;
    return lane.dir > 0 ? p - c.len : mapWidth(m) - p;
  };
  // 人が いるマス [x, y] を、車線の 進む向きの 座標 [後ろ, 前] にする
  const along = (m, lane, tx) => {
    const T = m.tile;
    const a = lane.dir > 0 ? tx * T : mapWidth(m) - (tx + 1) * T;
    return [a + MARGIN, a + MARGIN + T];
  };
  // front から target まで 進めるのは あと何ドットか。重なっている（横にいる）ときは 0
  function room(lane, car, from, to) {
    const rear = car.u - car.len;
    if (mod(to - rear, lane.loop) < car.len + (to - from)) return 0;
    return mod(from - car.u, lane.loop);
  }

  function updateCars(m, dt, occupied, frameOf) {
    lanesOf(m, frameOf).forEach((lane) => {
      const inLane = occupied.filter(([, y]) => lane.rows.includes(y));
      lane.cars.forEach((car) => {
        let move = CAR_SPEED * dt;
        inLane.forEach(([x]) => {
          const [a, b] = along(m, lane, x);
          move = Math.min(move, Math.max(0, room(lane, car, a, b) - HERO_GAP));
        });
        lane.cars.forEach((o) => {
          if (o === car) return;
          const ahead = mod(o.u - o.len - car.u, lane.loop);
          move = Math.min(move, Math.max(0, ahead - CAR_GAP));
        });
        car.u = mod(car.u + move, lane.loop);
      });
    });
  }
  // そのマスに 走っている車が いるか
  function carAt(m, tx, ty) {
    const st = traffic.get(m);
    if (!st) return false;
    const T = m.tile;
    return st.some((lane) => lane.rows.includes(ty) && lane.cars.some((c) => {
      const left = carLeft(m, lane, c);
      return (tx + 1) * T > left + 6 && tx * T < left + c.len - 6;
    }));
  }
  // 重なり順の list に 車を足す
  function drawCars(m, list, ctx, sheet, frameOf, cx, cy) {
    lanesOf(m, frameOf).forEach((lane) => {
      const bottom = (Math.max(...lane.rows) + 1) * m.tile;
      lane.cars.forEach((c) => {
        const f = frameOf(c.img);
        if (!f) return;
        const x = Math.round(carLeft(m, lane, c)) - cx;
        const y = bottom - f[3] - cy;
        list.push([bottom - 0.5, () => {
          ctx.save();
          if (c.flip) {
            ctx.translate(x + f[2], y);
            ctx.scale(-1, 1);
          } else ctx.translate(x, y);
          ctx.drawImage(sheet, f[0], f[1], f[2], f[3], 0, 0, f[2], f[3]);
          ctx.restore();
        }]);
      });
    });
  }

  // ---------- 人 ----------
  // npc.route: [{ x, y, wait: ミリ秒, face: 向き }] を 順に回る。routeLoop: 2周目から 戻る場所の番号
  // after の route は 関門が開いたあとの 行き先
  const activeAfter = (n, opened) => (n.after || []).find((a) => opened[a.gate]);

  function setUp(n, opened) {
    if (n.life) return n.life;
    const alt = activeAfter(n, opened);
    n.home = n.home || { x: n.x, y: n.y };
    n.life = { route: n.route || null, loopFrom: n.routeLoop || 0, i: 0, until: 0, walk: null, step: 0, gate: null, said: {} };
    // 開いたあとの セーブを読んだときは、行き先に もう着いている
    if (alt && alt.route) {
      const from = alt.routeLoop || 0;
      Object.assign(n.life, { route: alt.route, loopFrom: from, i: from, gate: alt.gate });
      n.x = alt.route[from].x;
      n.y = alt.route[from].y;
    }
    return n.life;
  }

  function updateNpc(n, now, opened, busy, canStep) {
    const s = setUp(n, opened);
    const alt = activeAfter(n, opened);
    // 遊んでいる最中に 関門が開いた → 自分で 歩きはじめる
    if (alt && alt.route && s.gate !== alt.gate) {
      Object.assign(s, { route: alt.route, loopFrom: alt.routeLoop || 0, i: 0, until: now + 400, gate: alt.gate });
    }
    if (s.walk) {
      if (now - s.walk.start < NPC_STEP_MS) return;
      s.walk = null;
    }
    if (busy || !s.route || now < s.until) return;
    const t = s.route[s.i];
    if (n.x === t.x && n.y === t.y) {
      if (s.arrived !== s.i) {            // 着いた：向きを変えて しばらく そこにいる
        s.arrived = s.i;
        if (t.face) n.facing = t.face;
        s.until = now + (t.wait || 0);
        return;
      }
      s.arrived = null;
      s.i = s.i + 1 < s.route.length ? s.i + 1 : s.loopFrom;
      return;
    }
    const tries = [];
    if (t.x !== n.x) tries.push(t.x > n.x ? 'right' : 'left');
    if (t.y !== n.y) tries.push(t.y > n.y ? 'down' : 'up');
    for (const d of tries) {
      const nx = n.x + DELTA[d][0];
      const ny = n.y + DELTA[d][1];
      if (!canStep(nx, ny, n)) continue;
      s.walk = { fx: n.x, fy: n.y, start: now };
      s.step += 1;
      n.facing = d;
      n.x = nx;
      n.y = ny;
      return;
    }
    s.until = now + 600; // ふさがれていたら 少し待つ
    n.facing = tries[0] || n.facing;
  }

  // 描くときの 場所（マス単位・小数）と 足の形
  function npcPose(n, now) {
    const s = n.life;
    if (!s || !s.walk) return { x: n.x, y: n.y, frame: 0 };
    const p = Math.min(1, (now - s.walk.start) / NPC_STEP_MS);
    return {
      x: s.walk.fx + (n.x - s.walk.fx) * p,
      y: s.walk.fy + (n.y - s.walk.fy) * p,
      frame: p < 0.75 ? (s.step % 2 ? 1 : 3) : 0,
    };
  }

  // 話すたびに 次の話をする。talk は ['…'] か [['…'], ['…']]。一巡したら 最初に戻る
  function linesFor(n, opened) {
    const alt = activeAfter(n, opened);
    const talk = alt ? alt.talk : n.talk;
    if (!Array.isArray(talk[0])) return talk;
    const key = alt ? alt.gate : '';
    const said = (n.life && n.life.said) || {};
    const i = said[key] || 0;
    said[key] = i + 1;
    return talk[i % talk.length];
  }

  // 町に来たとき、車が 主人公に 重なっていたら 後ろへ ずらす
  function clearOf(m, tx, ty, frameOf) {
    lanesOf(m, frameOf).forEach((lane) => {
      if (!lane.rows.includes(ty)) return;
      const [a, b] = along(m, lane, tx);
      lane.cars.forEach((c) => { if (room(lane, c, a, b) < HERO_GAP) c.u = mod(a - HERO_GAP - 8, lane.loop); });
    });
  }

  return { updateCars, carAt, drawCars, setUp, updateNpc, npcPose, linesFor, clearOf, state: (m) => traffic.get(m) };
})();
