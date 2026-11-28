// ポイント。アプリでは TaskLog の記録を読む。ブラウザでは ためし用のボタンで増やす。
(function () {
  'use strict';
  const BRIDGE = window.Android || null;
  const DEBUG_KEY = 'tq_debug_points';
  let total = 0;
  let linked = false;

  function refresh() {
    if (BRIDGE) {
      const r = JSON.parse(BRIDGE.getPoints());
      linked = r.ok;
      total = r.total;
    } else {
      total = Number(localStorage.getItem(DEBUG_KEY)) || 0;
      linked = true;
    }
  }
  function addDebug(n) {
    localStorage.setItem(DEBUG_KEY, String((Number(localStorage.getItem(DEBUG_KEY)) || 0) + n));
    refresh();
  }

  window.Points = {
    refresh,
    addDebug,
    isBrowser: !BRIDGE,
    get total() { return total; },
    get linked() { return linked; },
  };
})();
