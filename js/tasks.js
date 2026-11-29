// ゲーム内のタスク。データはセーブに入れる（save.tasks と save.earned）。
(function () {
  'use strict';
  // もらえる pt は タスクごとに決める（はじめは 1）。優先／他は 並び分けだけ
  const OLD_PT = { priority: 2, other: 1 }; // pt を持たない 前からのタスクは、前の決まりのまま
  const MAX_PT = 9;
  const clamp = (v) => Math.max(1, Math.min(MAX_PT, Math.round(Number(v)) || 1));
  const ptOf = (t) => (t.pt != null ? clamp(t.pt) : OLD_PT[t.cat] || 1);
  const pad2 = (n) => String(n).padStart(2, '0');
  const today = () => {
    const d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  };

  window.Tasks = {
    MAX_PT,
    clamp,
    ptOf,
    isDone: (t) => t.daily && t.doneDay === today(),
    add(save, name, cat, daily, pt) {
      const n = name.trim();
      if (!n) return false;
      save.tasks.push({ id: Date.now() + '-' + Math.floor(Math.random() * 1e6), name: n, cat, pt: clamp(pt), daily: !!daily, doneDay: '' });
      return true;
    },
    setPt(save, id, pt) {
      const t = save.tasks.find((x) => x.id === id);
      if (t) t.pt = clamp(pt);
    },
    remove(save, id) {
      save.tasks = save.tasks.filter((t) => t.id !== id);
    },
    // チェックして もらったポイントを返す。毎日のタスクは 1日 1回だけ
    check(save, id) {
      const t = save.tasks.find((x) => x.id === id);
      if (!t || this.isDone(t)) return 0;
      if (t.daily) t.doneDay = today();
      else this.remove(save, id);
      const pt = ptOf(t);
      save.earned += pt;
      return pt;
    },
  };
})();
