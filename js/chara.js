// 人のドット絵（1コマ 32×32）。絵は tools/build_chara.py がキャラチップから作る（js/charachips.js）。
// シートは横に歩き1・立ち・歩き2、縦に下・左・右・上。
(function () {
  'use strict';
  const ROW = { down: 0, left: 1, right: 2, up: 3 };
  const sheets = {};
  Object.keys(window.CHARACHIPS || {}).forEach((name) => {
    const img = new Image();
    img.src = window.CHARACHIPS[name];
    sheets[name] = img;
  });

  // step: 0・2=立ち 1=片足 3=もう片方の足
  function draw(ctx, name, x, y, dir, step, size) {
    const img = sheets[name] || sheets.hero;
    if (!img || !img.complete) return;
    const col = step === 1 ? 0 : step === 3 ? 2 : 1;
    ctx.drawImage(img, col * 32, ROW[dir] * 32, 32, 32, x, y, size, size);
  }

  window.Chara = { draw, has: (name) => !!sheets[name] };
})();
