// ゲーム内のタスク。データはセーブに入れる（save.tasks と save.earned）。
(function () {
  'use strict';
  // もらえる pt は タスクごとに決める（はじめは 1）。カテゴリは 並び分けだけ
  const OLD_PT = { priority: 2, other: 1 }; // pt を持たない 前からのタスクは、前の決まりのまま
  const MAX_PT = 99;
  const MAX_NAME = 12; // カテゴリの名前の 長さ
  const DEFAULT_CATS = [{ id: 'priority', name: '優先' }, { id: 'other', name: '他' }];
  // セーブに カテゴリが無ければ 入れる。pt の無い 前からのタスクは、ここで 点を決めて固定する
  // （あとでカテゴリを移しても 点が変わらないように）
  function ready(save) {
    if (!Array.isArray(save.cats) || !save.cats.length) save.cats = DEFAULT_CATS.map((c) => ({ id: c.id, name: c.name }));
    (save.tasks || []).forEach((t) => {
      if (t.pt == null) t.pt = OLD_PT[t.cat] || 1;
      if (!save.cats.some((c) => c.id === t.cat)) t.cat = save.cats[0].id;
    });
    return save.cats;
  }
  const cleanName = (save, name, selfId) => {
    const n = String(name).trim().slice(0, MAX_NAME);
    return n && !save.cats.some((c) => c.id !== selfId && c.name === n) ? n : '';
  };
  const clamp = (v) => Math.max(1, Math.min(MAX_PT, Math.round(Number(v)) || 1));
  const ptOf = (t) => (t.pt != null ? clamp(t.pt) : OLD_PT[t.cat] || 1);
  const pad2 = (n) => String(n).padStart(2, '0');
  const today = () => {
    const d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  };

  window.Tasks = {
    MAX_PT,
    MAX_NAME,
    clamp,
    ptOf,
    cats: ready,
    catName: (save, id) => (ready(save).find((c) => c.id === id) || save.cats[0]).name,
    addCat(save, name) {
      ready(save);
      const n = cleanName(save, name);
      if (!n) return null;
      const c = { id: 'c' + Date.now() + Math.floor(Math.random() * 1000), name: n };
      save.cats.push(c);
      return c;
    },
    renameCat(save, id, name) {
      const c = ready(save).find((x) => x.id === id);
      const n = c && cleanName(save, name, id);
      if (n) c.name = n;
      return !!n;
    },
    moveCat(save, id, d) {
      const list = ready(save);
      const i = list.findIndex((c) => c.id === id);
      const j = i + d;
      if (i < 0 || j < 0 || j >= list.length) return;
      list.splice(j, 0, list.splice(i, 1)[0]);
    },
    // 消しても タスクは消さない。残ったカテゴリの 先頭へ 移す（最後の1つは 消せない）
    removeCat(save, id) {
      if (ready(save).length < 2) return false;
      save.cats = save.cats.filter((c) => c.id !== id);
      save.tasks.forEach((t) => { if (t.cat === id) t.cat = save.cats[0].id; });
      return true;
    },
    setCat(save, id, cat) {
      const t = save.tasks.find((x) => x.id === id);
      if (t && ready(save).some((c) => c.id === cat)) t.cat = cat;
    },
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
