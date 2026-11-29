// 画面のコントローラー（十字キー＋Aボタン）。6souQuest の pad.js を このゲーム用に短くしたもの。
// ダッシュは 押すたびに 入／切（走っている間 指で押さえ続けなくていい）。
// PC では矢印キー（WASD も可）で歩き、Enter / スペース / Z が A ボタン。Shift を押している間は ダッシュ。
(function () {
  'use strict';
  let held = null;
  let keyHeld = null;
  let onA = null;
  let padEl = null;
  let dashOn = false;
  let shiftHeld = false;
  try { dashOn = localStorage.getItem('tq_dash') === '1'; } catch (e) {}
  const KEYS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', w: 'up', s: 'down', a: 'left', d: 'right' };

  function dirFrom(e) {
    const r = padEl.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2);
    const dy = e.clientY - (r.top + r.height / 2);
    if (Math.hypot(dx, dy) < r.width * 0.12) return null;
    return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
  }
  function setHeld(d) {
    held = d;
    if (padEl) padEl.dataset.dir = d || '';
  }

  function mount(container, aHandler) {
    onA = aHandler;
    const wrap = document.createElement('div');
    wrap.className = 'pad-layer';
    // 矢印は 4つとも同じ形の絵を回して使う（◀▶ の文字は スマホで絵文字になる）
    const arrow = '<svg viewBox="0 0 24 24"><path d="M12 5 20 18H4Z"/></svg>';
    wrap.innerHTML = '<div class="pad">' + ['u', 'l', 'r', 'd'].map((d) => '<span class="pad-' + d + '">' + arrow + '</span>').join('') + '</div><button class="pad-dash" aria-label="ダッシュ">ダッシュ</button><button class="pad-a">A</button>';
    container.appendChild(wrap);
    padEl = wrap.querySelector('.pad');
    padEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      padEl.setPointerCapture(e.pointerId);
      setHeld(dirFrom(e));
    });
    padEl.addEventListener('pointermove', (e) => { if (padEl.hasPointerCapture(e.pointerId)) setHeld(dirFrom(e)); });
    const up = () => setHeld(null);
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((n) => padEl.addEventListener(n, up));
    const dash = wrap.querySelector('.pad-dash');
    const showDash = () => { dash.classList.toggle('on', dashOn); dash.setAttribute('aria-pressed', String(dashOn)); };
    showDash();
    dash.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      dashOn = !dashOn;
      try { localStorage.setItem('tq_dash', dashOn ? '1' : '0'); } catch (err) {}
      showDash();
    });
    const a = wrap.querySelector('.pad-a');
    a.addEventListener('pointerdown', (e) => { e.preventDefault(); a.classList.add('on'); onA(); });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach((n) => a.addEventListener(n, () => a.classList.remove('on')));
    wrap.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  document.addEventListener('keydown', (e) => {
    // 文字の入力中や メニューを開いている間は 拾わない
    if ((e.target && /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) || document.body.classList.contains('menu-open') || document.body.classList.contains('memo-open')) return;
    if (e.key === 'Shift') shiftHeld = true;
    const d = KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (d) { e.preventDefault(); keyHeld = d; return; }
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'z') {
      e.preventDefault();
      if (!e.repeat && onA) onA();
    }
  });
  document.addEventListener('keyup', (e) => {
    if (e.key === 'Shift') shiftHeld = false;
    if (KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key] === keyHeld) keyHeld = null;
  });
  window.addEventListener('blur', () => { keyHeld = null; shiftHeld = false; setHeld(null); });

  window.Pad = { mount, get held() { return held || keyHeld; }, get dash() { return dashOn || shiftHeld; } };
})();
