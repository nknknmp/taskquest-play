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
    const done = window.Memo.list().filter(fixOf).length;
    p.appendChild(button(done ? '✏️ メモ（修正済み ' + done + '件）' : '✏️ メモ', 'btn wide', memos));
    p.appendChild(button(Sound.muted ? '🔇 音：オフ' : '🔊 音：オン', 'btn wide', () => { Sound.setMuted(!Sound.muted); top(); }));
    p.appendChild(button('クレジット', 'btn wide', credits));
  }

  // 事件簿: いまの事件（どこへ行くか）と、解決した事件
  function caseBook() {
    const p = panel('事件簿', top);
    const all = window.SCENARIO.cases || [];
    const done = all.filter((c) => Game.save.opened[c.id]);
    const now = all.find((c) => !Game.save.opened[c.id]);
    const calm = now && Game.save.calm > 0;
    const paperCase = Game.save.paper && all.find((c) => c.id === Game.save.paper);
    const unseen = now && now.found && Game.save.hunt > 0; // 無線の来ていない事件は 名前も出さない
    if (paperCase) p.appendChild(el('p', 'todo', '【出していない書類】' + paperCase.paper.title + '（' + paperCase.paper.cost + ' pt）\n署の 自分の机か、マギーに話しかけると 書ける。出すまで 家に帰れない。'));
    else if (Game.save.rest) p.appendChild(el('p', 'todo', '今日の仕事は おしまい。\n家の 2階の ベッドで 寝ると、次の日になる。'));
    else p.appendChild(el('p', '', calm || unseen ? 'いまは 通報なし。\n町を 歩いていると、何か あるかもしれない。' : now ? '【いまの事件】' + (now.chap ? now.chap + '\n' : '') + now.title + '\n行き先: ' + now.place + '\n（目印は「！」か 怒りの印）' : '事件は 全部かたづいた。\n平和な町だ。……残念ながら。'));
    p.appendChild(el('p', '', '解決 ' + done.length + ' / ' + all.length));
    if (done.some((c) => c.note)) p.appendChild(el('p', 'hint', '📘 は 手続きのメモ。アメリカは 州によって 手順が違い、ゲーム用に 短くしています。'));
    done.forEach((c) => {
      const row = el('div', 'caserow');
      const name = el('span', 'casename', '✓ ' + (c.chap ? c.chap + '　' : '') + c.title);
      if (c.note) name.appendChild(el('small', 'note', '📘 ' + c.note));
      row.appendChild(name);
      row.appendChild(button('▶ もう一度', 'btn again', () => { close(); window.Game.replay(c.id); }));
      p.appendChild(row);
    });
  }

  // 直したメモ（js/fixed.js の 日時と 同じもの）
  const fixOf = (m) => (window.FIXED || []).find((f) => f.at === window.Memo.stamp(m.at));
  // 修正済みの 1件: 確認する（現場へ） → 確認OK を 1回押すと 消える
  function fixedRow(m, f) {
    const box = el('div', 'fixed');
    box.appendChild(el('b', 'tag', f.left ? '一部 修正（残り: ' + f.left + '）' : '修正済み'));
    box.appendChild(el('div', 'body', m.text));
    box.appendChild(el('div', 'what', '→ ' + f.what));
    const row = el('div', 'fixbtns');
    if (f.replay || f.go) {
      const ready = !f.replay || Game.save.opened[f.replay];
      const see = button(ready ? '▶ 確認する' : 'まだ起きていない事件', 'btn', () => {
        close();
        if (f.replay) window.Game.replay(f.replay);
        else window.Game.peek(f.go);
      });
      see.disabled = !ready;
      row.appendChild(see);
    }
    row.appendChild(button('✓ 確認OK（消す）', 'btn okfix', () => { window.Memo.remove(m.at); memos(); }));
    box.appendChild(row);
    return box;
  }

  // メモ: 一覧と まとめてコピー
  function memos() {
    const p = panel('メモ', top);
    const all = window.Memo.list();
    p.appendChild(button('＋ いまの場所で メモを書く', 'btn wide', () => window.Memo.open(window.Game.where(), memos)));
    if (!all.length) {
      p.appendChild(el('div', 'empty', 'メモは まだない。\n会話中は 右の 📝 から 書ける。'));
      return;
    }
    if (window.Memo.canSend() && all.some((m) => !m.sent)) {
      p.appendChild(button('未送信を 送る', 'btn wide', () => window.Memo.flush(memos)));
    }
    const msg = el('div', 'msg');
    const area = el('textarea', 'all');
    area.rows = 5;
    area.readOnly = true;
    area.value = window.Memo.asText();
    p.appendChild(button('全部コピー', 'btn wide', () => {
      msg.textContent = window.Memo.copy(area) ? 'コピーしました。そのまま 貼りつけてください。' : '下の文字を 長押しして コピーしてください。';
    }));
    p.appendChild(msg);
    // 直したメモを 上に まとめる
    all.filter(fixOf).reverse().forEach((m) => p.appendChild(fixedRow(m, fixOf(m))));
    all.filter((m) => !fixOf(m)).reverse().forEach((m) => {
      const row = el('div', 'memoitem');
      const body = el('div', 'body', m.text);
      body.appendChild(el('small', '', (m.sent ? '✓ 送信ずみ　' : window.Memo.canSend() ? '未送信　' : '') + window.Memo.stamp(m.at) + '　' + m.where));
      row.appendChild(body);
      const del = button('×', 'del', () => {
        if (del.dataset.sure) { window.Memo.remove(m.at); memos(); } else { del.dataset.sure = '1'; del.textContent = '消す？'; }
      });
      row.appendChild(del);
      p.appendChild(row);
    });
    p.appendChild(area);
  }

  function credits() {
    const p = panel('クレジット', top);
    p.appendChild(el('p', '', '画像素材\nModern Interiors / Modern Exteriors\nLimeZu（limezu.itch.io）\n\nSprout Lands\nCup Nooble（cupnooble.itch.io）\n\n町の家・車・小物\nGoogle Gemini で生成した画像を加工（一部は描き足し）\n\n繁華街の植物\nドット絵世界 http://yms.main.jp'));
  }

  // −　[数字]pt　＋ （数字は そのまま打ちこめる）。打っている途中に 画面を描き直さない
  function stepper(value, onChange) {
    const box = el('span', 'stepper');
    let now = value;
    const field = el('input', 'num');
    field.type = 'number';
    field.inputMode = 'numeric';
    field.min = '1';
    field.max = String(Tasks.MAX_PT);
    field.value = String(value);
    const set = (v, rewrite) => {
      now = Tasks.clamp(v);
      if (rewrite) field.value = String(now);
      minus.disabled = now <= 1;
      plus.disabled = now >= Tasks.MAX_PT;
      onChange(now);
    };
    const minus = button('−', 'step', () => set(now - 1, true));
    const plus = button('＋', 'step', () => set(now + 1, true));
    field.addEventListener('focus', () => field.select());
    field.addEventListener('input', () => { if (field.value !== '') set(field.value, Number(field.value) > Tasks.MAX_PT); });
    field.addEventListener('blur', () => { field.value = String(now); });
    field.addEventListener('keydown', (e) => { if (e.key === 'Enter') field.blur(); });
    minus.disabled = value <= 1;
    plus.disabled = value >= Tasks.MAX_PT;
    box.appendChild(minus);
    box.appendChild(field);
    box.appendChild(el('b', '', 'pt'));
    box.appendChild(plus);
    return box;
  }

  // カテゴリの 追加・名前の変更・並べ替え・削除
  function categories() {
    const save = Game.save;
    const list = Tasks.cats(save);
    const p = panel('カテゴリ', () => { message = ''; tasks(); });
    const done = () => { Game.store(); categories(); };
    list.forEach((c, i) => {
      const row = el('div', 'catrow');
      const name = el('input', 'name catname');
      name.type = 'text';
      name.value = c.name;
      name.maxLength = Tasks.MAX_NAME;
      name.addEventListener('change', () => {
        if (Tasks.renameCat(save, c.id, name.value)) { message = ''; Game.store(); }
        else { name.value = c.name; }
      });
      name.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) name.blur(); });
      row.appendChild(name);
      const up = button('▲', 'mini', () => { Tasks.moveCat(save, c.id, -1); done(); });
      const down = button('▼', 'mini', () => { Tasks.moveCat(save, c.id, 1); done(); });
      const del = button('×', 'mini del', () => {
        const n = save.tasks.filter((t) => t.cat === c.id).length;
        const to = list.find((x) => x.id !== c.id).name;
        if (!window.confirm('「' + c.name + '」を削除しますか？' + (n ? '\n中のタスク ' + n + '件は「' + to + '」に移します。' : ''))) return;
        Tasks.removeCat(save, c.id);
        done();
      });
      up.disabled = i === 0;
      down.disabled = i === list.length - 1;
      del.disabled = list.length < 2;
      [up, down, del].forEach((x) => row.appendChild(x));
      p.appendChild(row);
    });
    const input = el('input', 'name newcat');
    input.type = 'text';
    input.placeholder = '新しいカテゴリの名前';
    input.maxLength = Tasks.MAX_NAME;
    const add = () => {
      const c = Tasks.addCat(save, input.value);
      if (!c) return;
      cat = c.id;
      Sound.sfx('select');
      done();
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) add(); });
    p.appendChild(input);
    p.appendChild(button('カテゴリを追加', 'btn wide addcat', add));
    p.appendChild(el('p', '', '名前は そのまま書きかえられます（12文字まで・同じ名前は つけられません）。'));
  }

  function tasks() {
    const save = Game.save;
    const cats = Tasks.cats(save);
    if (!cats.some((c) => c.id === cat)) cat = cats[0].id;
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
    cats.forEach((c) => opts.appendChild(toggle(c.name, cat === c.id, () => { cat = c.id; })));
    opts.appendChild(button('✎ 編集', 'chip editcat', categories));
    p.appendChild(opts);
    const rep = el('div', 'row');
    rep.appendChild(toggle('毎日くり返し', daily, () => { daily = !daily; }));
    p.appendChild(rep);
    const add = el('div', 'row ptrow');
    add.appendChild(el('span', 'ptlabel', 'ポイント'));
    add.appendChild(stepper(newPt, (v) => { newPt = v; }));
    add.appendChild(button('追加', 'btn add', submit));
    p.appendChild(add);
    p.appendChild(el('div', 'msg', message));

    const list = el('div', 'list');
    const order = (t) => cats.findIndex((c) => c.id === t.cat);
    const sorted = save.tasks.slice().sort((a, b) => (Tasks.isDone(a) - Tasks.isDone(b)) || (order(a) - order(b)));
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
      label.appendChild(el('small', '', Tasks.catName(save, t.cat) + (t.daily ? '・毎日' : '') + (done ? '（今日は済）' : '')));
      // pt の札を押すと その場で pt と カテゴリを 変えられる
      const chip = button(Tasks.ptOf(t) + 'pt', 'ptchip' + (editing === t.id ? ' on' : ''), () => { editing = editing === t.id ? null : t.id; tasks(); });
      if (editing === t.id) {
        label.appendChild(stepper(Tasks.ptOf(t), (v) => { Tasks.setPt(save, t.id, v); Game.store(); chip.textContent = v + 'pt'; }));
        const move = el('div', 'movecat');
        cats.forEach((c) => move.appendChild(button(c.name, 'chip' + (t.cat === c.id ? ' on' : ''), () => { Tasks.setCat(save, t.id, c.id); Game.store(); tasks(); })));
        label.appendChild(move);
      }
      row.appendChild(label);
      row.appendChild(chip);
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
