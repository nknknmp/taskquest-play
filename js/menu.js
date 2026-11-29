// 右上の ≡ で開くメニュー（タスク・音・クレジット）
(function () {
  'use strict';
  const root = document.getElementById('menu');
  let cat = 'priority';
  let daily = false;
  let newPt = 1;      // 追加するタスクの pt（追加するたびに 1 に戻る）
  let editing = null; // pt を直している タスクの id
  let message = '';

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  }
  function button(label, cls, fn) {
    const b = el('button', cls, label);
    b.addEventListener('click', fn);
    return b;
  }
  function panel(title, back) {
    root.innerHTML = '';
    const p = el('div', 'panel');
    const head = el('div', 'head');
    head.appendChild(el('h2', '', title));
    head.appendChild(button(back ? '← もどる' : '× とじる', 'btn', back || close));
    p.appendChild(head);
    root.appendChild(p);
    return p;
  }

  function top() {
    const p = panel('メニュー');
    p.appendChild(button('📝 タスク', 'btn wide', () => { message = ''; tasks(); }));
    p.appendChild(button('📁 事件簿', 'btn wide', caseBook));
    p.appendChild(button(Sound.muted ? '🔇 音：オフ' : '🔊 音：オン', 'btn wide', () => { Sound.setMuted(!Sound.muted); top(); }));
    p.appendChild(button('クレジット', 'btn wide', credits));
  }

  // 事件簿: いまの事件（どこへ行くか）と、解決した事件
  function caseBook() {
    const p = panel('事件簿', top);
    const all = window.SCENARIO.cases || [];
    const done = all.filter((c) => Game.save.opened[c.id]);
    const now = all.find((c) => !Game.save.opened[c.id]);
    p.appendChild(el('p', '', now ? '【いまの事件】' + now.title + '\n行き先: ' + now.place + '\n（目印は「！」か 怒りの印）' : '事件は 全部かたづいた。\n平和な町だ。……残念ながら。'));
    p.appendChild(el('p', '', '解決 ' + done.length + ' / ' + all.length + (done.length ? '\n' + done.map((c) => '✓ ' + c.title).join('\n') : '')));
  }

  function credits() {
    const p = panel('クレジット', top);
    p.appendChild(el('p', '', '画像素材\nModern Interiors / Modern Exteriors\nLimeZu（limezu.itch.io）\n\nSprout Lands\nCup Nooble（cupnooble.itch.io）\n\n町の家・車・小物\nGoogle Gemini で生成した画像を加工（一部は描き足し）\n\n繁華街の植物\nドット絵世界 http://yms.main.jp'));
  }

  // −　○pt　＋
  function stepper(value, onChange) {
    const box = el('span', 'stepper');
    const minus = button('−', 'step', () => onChange(Tasks.clamp(value - 1)));
    const plus = button('＋', 'step', () => onChange(Tasks.clamp(value + 1)));
    minus.disabled = value <= 1;
    plus.disabled = value >= Tasks.MAX_PT;
    box.appendChild(minus);
    box.appendChild(el('b', '', value + ' pt'));
    box.appendChild(plus);
    return box;
  }

  function tasks() {
    const save = Game.save;
    const p = panel('タスク', top);

    const input = el('input', 'name');
    input.type = 'text';
    input.placeholder = 'タスク名を入力';
    input.maxLength = 60;
    const submit = () => {
      if (!Tasks.add(save, input.value, cat, daily, newPt)) return;
      newPt = 1;
      Game.store();
      message = '';
      Sound.sfx('select');
      tasks();
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) submit(); });
    p.appendChild(input);

    const opts = el('div', 'row');
    // 画面を描き直しても、打ちかけの名前は 残す
    const redraw = (fn) => {
      const typed = input.value;
      fn();
      tasks();
      root.querySelector('input.name').value = typed;
    };
    const toggle = (label, on, fn) => button(label, 'chip' + (on ? ' on' : ''), () => redraw(fn));
    opts.appendChild(toggle('優先', cat === 'priority', () => { cat = 'priority'; }));
    opts.appendChild(toggle('他', cat === 'other', () => { cat = 'other'; }));
    opts.appendChild(toggle('毎日くり返し', daily, () => { daily = !daily; }));
    p.appendChild(opts);
    const add = el('div', 'row ptrow');
    add.appendChild(el('span', 'ptlabel', 'もらえるポイント'));
    add.appendChild(stepper(newPt, (v) => redraw(() => { newPt = v; })));
    add.appendChild(button('追加', 'btn add', submit));
    p.appendChild(add);
    p.appendChild(el('div', 'msg', message));

    const list = el('div', 'list');
    const sorted = save.tasks.slice().sort((a, b) => (Tasks.isDone(a) - Tasks.isDone(b)) || ((b.cat === 'priority') - (a.cat === 'priority')));
    if (!sorted.length) list.appendChild(el('div', 'empty', 'タスクはまだありません'));
    sorted.forEach((t) => {
      const done = Tasks.isDone(t);
      const row = el('div', 'task' + (done ? ' done' : ''));
      const check = button(done ? '✓' : '', 'check', () => {
        const pt = Tasks.check(save, t.id);
        if (!pt) return;
        Game.store();
        Game.refresh();
        Sound.sfx('point');
        message = '+' + pt + ' pt ！';
        tasks();
      });
      check.disabled = done;
      row.appendChild(check);
      const label = el('div', 'label');
      label.appendChild(el('div', '', t.name));
      label.appendChild(el('small', '', (t.cat === 'priority' ? '優先' : '他') + (t.daily ? '・毎日' : '') + (done ? '（今日は済）' : '')));
      if (editing === t.id) label.appendChild(stepper(Tasks.ptOf(t), (v) => { Tasks.setPt(save, t.id, v); Game.store(); tasks(); }));
      row.appendChild(label);
      // pt の札を押すと その場で 変えられる
      row.appendChild(button(Tasks.ptOf(t) + 'pt', 'ptchip' + (editing === t.id ? ' on' : ''), () => { editing = editing === t.id ? null : t.id; tasks(); }));
      row.appendChild(button('×', 'del', () => {
        if (!window.confirm('「' + t.name + '」を削除しますか？')) return;
        Tasks.remove(save, t.id);
        Game.store();
        message = '';
        tasks();
      }));
      list.appendChild(row);
    });
    p.appendChild(list);
  }

  function open() {
    if (Game.talking) return;
    editing = null;
    document.body.classList.add('menu-open');
    root.classList.add('show');
    top();
  }
  function close() {
    document.body.classList.remove('menu-open');
    root.classList.remove('show');
    root.innerHTML = '';
  }

  document.getElementById('menuBtn').addEventListener('click', (e) => { e.target.blur(); Sound.sfx('select'); open(); });
})();
