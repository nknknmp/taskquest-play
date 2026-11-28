// 人の ドット絵（16×24）。六層クエストの chara.js から 人を描く部分を持ってきたもの。
// 形は art/chara.txt → js/pixart.js（tools/pixart_build.py）。色や髪形は data/scenario.js の looks で指定する。
(function () {
  'use strict';
  const LINE = '#2a2238';

  // 色を 明るく／暗く する（f>1 で 明るく）
  function tone(hex, f) {
    const v = parseInt(hex.slice(1, 7), 16);
    const ch = [(v >> 16) & 255, (v >> 8) & 255, v & 255].map((c) => (f >= 1 ? c + (255 - c) * (f - 1) : c * f));
    return '#' + ch.map((c) => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, '0')).join('');
  }

  // 2つの 色の 近さ（0〜441）
  function colorDist(a, b) {
    const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    const x = p(a);
    const y = p(b);
    return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
  }
  function colorsOf(look) {
    const skin = look.skin || '#fde8d7';
    const hair = look.hair || '#3b3145';
    let outfit = look.outfit || '#a8cbe8';
    // 服が 肌と 同じような 色だと 裸に 見えるので、近すぎたら 服を 暗くする
    for (let i = 0; i < 4 && colorDist(skin, outfit) < 75; i++) outfit = tone(outfit, 0.8);
    return {
      skin, skinS: tone(skin, 0.88),
      hair, hairS: tone(hair, 0.72), hairL: tone(hair, 1.35),
      outfit, outfitS: tone(outfit, 0.82),
      pants: look.pants || '#5c5f8f',
      shoe: '#3a3040',
      dark: LINE,
      blush: '#f4a0b0',
      mouth: '#c8606e',
    };
  }

  // ---------- 手で 打った キャラ（16×24。art/chara.txt → js/pixart.js）----------
  // 頭・髪・体の 部品を 重ね、目の 形・小物（バンダナ・帽子・めがね・ひげ・エプロン など）を 足す
  const HAND_STYLE = { short: 'short', long: 'long', bald: 'bald', bun: 'short', spiky: 'short', twin: 'long', bob: 'short' };
  function handPixels(look, dir, frame, mood) {
    const A = window.PIXART;
    const st = HAND_STYLE[look.style] || 'short';
    const flip = dir === 'left';
    const dd = flip ? 'right' : dir;
    const L = Array.from({ length: 24 }, () => new Array(16).fill('.'));
    const stamp = (rows, oy) => rows && rows.forEach((r, y) => { for (let x = 0; x < 16; x++) if (r[x] !== '.') L[oy + y][x] = r[x]; });
    stamp(A[`back.${st}.${dd}`], 15);
    // 歩きは 4コマ：立ち → 片足 → 立ち → もう片方の 足（前・後ろ向きは 片足の 絵を 左右反転）
    const f4 = frame % 4;
    const legs = A[`body.${dd}.${f4 % 2}`];
    stamp(f4 === 3 && dd !== 'right' ? legs.map((r) => r.split('').reverse().join('')) : legs, 15);
    stamp(A[`head.${st}.${dd}`], 2);
    if (look.style === 'bun') stamp(A['top.bun'], 0);
    if (look.style === 'spiky') stamp(A['top.ahoge'], 0);
    const set = (x, y, ch) => { if (x >= 0 && y >= 0 && x < 16 && y < 24) L[y][x] = ch; };
    const isHair = (ch) => ch === 'h' || ch === 'H' || ch === 'l';
    // 目：前向きは 5・12列目、横向きは 12列目（どちらも 11〜12段目）
    if (dd !== 'up') {
      // 眼鏡の 人は 目が 1ドット 内側（レンズの 中。型紙 全身_眼鏡_*.png に 合わせる）
      const gl = look.extra === 'glasses' && A[`acc.glasses.${dd}`];
      if (gl) stamp(gl, 2);
      const ex = gl ? (dd === 'down' ? [5, 10] : [12]) : dd === 'down' ? [4, 11] : [11];
      const eye = look.eye || 'dot';
      const bg = gl ? 'g' : 's'; // 目を 消した あとの 色（眼鏡の 人は レンズ）
      ex.forEach((x) => {
        if (eye === 'closed') { set(x, 11, bg); set(x, 12, 'e'); set(x + (x < 8 ? -1 : 1), 12, 'e'); }
        else if (eye === 'smile') { set(x, 12, bg); set(x - 1, 12, 'e'); set(x + 1, 12, 'e'); }
        if (mood === 'angry') { set(x, 11, bg); set(x + (x < 8 ? 1 : -1), 10, 'e'); }
        if (mood === 'sad') set(x + (x < 8 ? -1 : 1), 10, 'e');
      });
      if (look.extra === 'glasses') {
        // 眼鏡の 部品（art/chara.txt の acc.glasses.*。型紙で 直せる）は 目より 先に 重ねてある
        if (!gl) {
          ex.forEach((x) => { [[-1, 11], [1, 11], [-1, 12], [1, 12]].forEach(([dx, y]) => set(x + dx, y, 'g')); });
          if (dd === 'down') for (let x = 6; x <= 9; x++) set(x, 11, 'o');
        }
      }
    }
    if (look.extra === 'bandana') for (let x = 1; x < 15; x++) { if (isHair(L[6][x])) L[6][x] = 'x'; if (isHair(L[7][x]) && (x === 1 || x === 14)) L[7][x] = 'X'; }
    if (look.extra === 'bandana' && dd !== 'up') { set(dd === 'down' ? 15 : 0, 6, 'x'); set(dd === 'down' ? 15 : 0, 7, 'X'); }
    // 野球帽（アメリカの おじさんの キャップ）。extraColor で色
    if (look.extra === 'cap') {
      const row = (y, a, b, ch) => { for (let x = a; x <= b; x++) set(x, y, ch); set(a - 1, y, 'o'); set(b + 1, y, 'o'); };
      for (let x = 0; x < 16; x++) for (let y = 0; y < 3; y++) if (isHair(L[y][x]) || L[y][x] === 'o') set(x, y, '.');
      if (dd === 'down') {
        // 丸い 山の 下に、線で くぎって 横に はり出した つば
        row(1, 6, 9, 'x');
        row(2, 4, 11, 'x');
        row(3, 3, 12, 'x');
        row(4, 3, 12, 'x');
        row(5, 3, 12, 'x');
        for (let x = 4; x <= 6; x++) set(x, 2, 'x');
        [[7, 3], [8, 3], [7, 4], [8, 4]].forEach(([x, y]) => set(x, y, 'W')); // 前の しるし
        for (let x = 2; x <= 13; x++) set(x, 6, 'o');
        row(7, 1, 14, 'X');
        set(0, 7, 'o'); set(15, 7, 'o');
        for (let x = 1; x <= 14; x++) set(x, 8, 'o');
      } else if (dd === 'right') {
        row(1, 5, 8, 'x');
        row(2, 3, 10, 'x');
        row(3, 2, 11, 'x');
        row(4, 1, 11, 'x');
        row(5, 1, 11, 'x');
        row(6, 1, 11, 'x');
        for (let x = 1; x <= 6; x++) set(x, 7, 'X');
        // つばが 前に 出て見えるように、帽子の 前の 髪は けずる
        for (let y = 1; y <= 5; y++) for (let x = 13; x < 16; x++) set(x, y, '.');
        for (let x = 12; x <= 15; x++) set(x, 5, '.');
        set(12, 3, 'o'); set(12, 4, 'o'); set(12, 5, 'o');
        for (let x = 7; x <= 15; x++) { set(x, 6, x > 11 ? 'o' : 'x'); set(x, 7, 'X'); set(x, 8, 'o'); }
      } else {
        row(1, 6, 9, 'x');
        row(2, 4, 11, 'x');
        row(3, 3, 12, 'x');
        row(4, 2, 13, 'x');
        row(5, 2, 13, 'x');
        row(6, 2, 13, 'x');
        row(7, 2, 13, 'x');
        for (let x = 6; x <= 9; x++) set(x, 7, 'h');                         // 後ろの すきま
        for (let x = 5; x <= 10; x++) set(x, 6, 'X');
      }
    }
    if (look.extra === 'hat') {
      for (let y = 1; y <= 6; y++) for (let x = 3; x <= 12; x++) set(x, y, y === 1 || x === 3 || x === 12 ? 'o' : y === 5 ? 'X' : 'x');
      for (let x = 0; x < 16; x++) { set(x, 6, x === 0 || x === 15 ? 'o' : 'x'); set(x, 7, 'o'); }
    }
    if (look.extra === 'bow' && dd !== 'up') { [[11, 1], [11, 2], [11, 3], [13, 1], [13, 2], [13, 3], [12, 2]].forEach(([x, y]) => set(flip ? x : x, y, 'x')); [[10, 1], [10, 2], [10, 3], [14, 1], [14, 2], [14, 3], [11, 0], [13, 0], [11, 4], [13, 4]].forEach(([x, y]) => { if (L[y][x] === '.') set(x, y, 'o'); }); }
    if (look.style === 'twin' && dd !== 'up') { set(1, 9, 'x'); set(14, 9, 'x'); }
    if (look.extra === 'beard' && dd !== 'up') {
      const rows = dd === 'down' ? [[14, 4, 11], [15, 5, 10], [16, 6, 9], [17, 7, 8]] : [[14, 7, 12], [15, 8, 11], [16, 9, 10]];
      rows.forEach(([y, a, b]) => { for (let x = a; x <= b; x++) set(x, y, 'B'); set(a - 1, y, 'o'); set(b + 1, y, 'o'); });
    }
    if (look.extra === 'apron' && dd !== 'up') for (let y = 16; y <= 18; y++) for (let x = 6; x <= 9; x++) if (L[y][x] === 'c' || L[y][x] === 'C') set(x, y, 'W');
    if (look.extra === 'belt') for (let x = 5; x <= 10; x++) if (L[18][x] === 'C') set(x, 18, 'o');
    // 警察の制帽（紺。上が平らに 横へ 張り出し、黒い帯と つば、正面に 金の記章）。ほかの小物と 重ねられる
    if (look.policeCap) {
      const row = (y, a, b, ch) => { for (let x = a; x <= b; x++) set(x, y, ch); set(a - 1, y, 'o'); set(b + 1, y, 'o'); };
      for (let y = 0; y < 3; y++) for (let x = 0; x < 16; x++) set(x, y, '.');
      if (dd === 'right') {
        for (let y = 1; y <= 5; y++) for (let x = 12; x < 16; x++) set(x, y, '.');
        row(1, 3, 10, 'n');
        row(2, 2, 13, 'n');
        row(3, 2, 12, 'N');
        row(4, 2, 11, 'n');
        row(5, 2, 11, 'v');
        set(10, 3, 'y'); set(11, 3, 'y'); set(10, 4, 'y');
        for (let x = 1; x <= 11; x++) set(x, 6, 'v');
        for (let x = 12; x <= 14; x++) { set(x, 6, 'v'); set(x, 5, 'o'); }
        set(15, 6, 'o'); set(0, 6, 'o');
        for (let x = 11; x <= 14; x++) set(x, 7, 'o');
      } else {
        row(0, 5, 10, 'n');
        row(1, 2, 13, 'n');
        row(2, 1, 14, 'n');
        row(3, 2, 13, 'N');
        row(4, 3, 12, 'n');
        row(5, 3, 12, 'v');
        for (let x = 5; x <= 7; x++) set(x, 1, 'N');
        if (dd === 'down') {
          [[7, 2], [8, 2], [6, 3], [7, 3], [8, 3], [9, 3], [7, 4], [8, 4]].forEach(([x, y]) => set(x, y, 'y')); // 記章
          row(6, 3, 12, 'v');
          for (let x = 5; x <= 10; x++) set(x, 6, 'V');                      // つばの 光
          for (let x = 3; x <= 12; x++) set(x, 7, 'o');
        } else {
          row(6, 2, 13, 'h');
        }
      }
    }
    // 無痛札：おでこ（後ろ向きは 首）に 白い 札。下の 1段は 影
    if (look.fuda) {
      // 3×4：白い 紙の まん中に 赤い 字（縦線）、下の 段は 影。後ろ向きは 首の 後ろ
      const [fx, fy] = dd === 'down' ? [9, 6] : dd === 'right' ? [8, 6] : [7, 13];
      for (let y = fy; y < fy + 4; y++) for (let x = fx; x < fx + 3; x++) set(x, y, y === fy + 3 ? 'g' : x === fx + 1 && y > fy && dd !== 'up' ? 'r' : 'W');
    }
    const C = colorsOf(look);
    const ec = look.extraColor || (look.extra === 'hat' ? '#e9cf86' : look.extra === 'bow' ? '#f48fb1' : look.style === 'twin' ? '#ff8fa8' : '#e86a6a');
    const P = {
      o: LINE, e: LINE, s: C.skin, S: C.skinS, w: '#ffffff', h: C.hair, H: C.hairS, l: C.hairL, b: C.blush,
      c: C.outfit, C: C.outfitS, p: C.pants, P: tone(C.pants, 0.8), f: C.shoe, d: 'rgba(40,30,60,0.27)',
      n: '#2f4478', N: '#25365f', v: '#1c1a26', V: '#5a5c76', y: '#f2c64a',
      x: ec, X: tone(ec, 0.75), W: '#fffaf0', r: '#b0504a', F: '#3a3040', g: '#e4f2ff', B: look.beardColor || '#eeeef4',
    };
    let g = L.map((r) => r.map((ch) => (ch === '.' ? null : P[ch] || null)));
    if (flip) g = g.map((r) => r.slice().reverse());
    return g;
  }

  function paint(g) {
    const c = document.createElement('canvas');
    c.width = g[0].length;
    c.height = g.length;
    const x = c.getContext('2d');
    g.forEach((row, y) => row.forEach((col, i) => { if (col) { x.fillStyle = col; x.fillRect(i, y, 1, 1); } }));
    return c;
  }

  const cache = new Map();
  // frame: 0=立ち 1=片足 2=立ち 3=もう片方の足
  function sprite(look, dir = 'down', frame = 0) {
    const key = JSON.stringify(look) + dir + (frame % 4);
    let c = cache.get(key);
    if (!c) {
      c = paint(handPixels(look, dir, frame, ''));
      cache.set(key, c);
    }
    return c;
  }

  window.Chara = { sprite };
})();
