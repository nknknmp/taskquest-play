// ゲーム内のタスク。データはセーブに入れる（save.tasks と save.earned）。
(function () {
  'use strict';
  const PT = { priority: 2, other: 1 };
  const pad2 = (n) => String(n).padStart(2, '0');
  const today = () => {
    const d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  };

  window.Tasks = {
    PT,
    isDone: (t) => t.daily && t.doneDay === today(),
    add(save, name, cat, daily) {
      const n = name.trim();
      if (!n) return false;
      save.tasks.push({ id: Date.now() + '-' + Math.floor(Math.random() * 1e6), name: n, cat, daily: !!daily, doneDay: '' });
      return true;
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
      const pt = PT[t.cat] || 1;
      save.earned += pt;
      return pt;
    },
  };
})();
