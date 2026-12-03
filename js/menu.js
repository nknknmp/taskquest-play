// 右上の ≡ で開くメニュー（タスク・音・クレジット）
(function () {
  'use strict';
  const root = document.getElementById('menu');
  let cat = 'priority';
  let daily = false;
  let newPt = 1;      // 追加するタスクの pt（追加するたびに 1 に戻る）
  let editing = null; // pt を直しているタスクの id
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
    p.appendChild(button('💾 セーブ・はじめから', 'btn wide', () => { saveMsg = ''; confirmKey = ''; saves(); }));
    p.appendChild(button('🗺 地図', 'btn wide', worldMap));
    p.appendChild(button('🛒 お店', 'btn wide', () => { shopMsg = ''; shop(); }));
    const done = window.Memo.list().filter(fixOf).length;
    p.appendChild(button(done ? '✏️ メモ（修正済み ' + done + '件）' : '✏️ メモ', 'btn wide', memos));
    p.appendChild(button(Sound.muted ? '🔇 音：オフ' : '🔊 音：オン', 'btn wide', () => { Sound.setMuted(!Sound.muted); top(); }));
    p.appendChild(button('クレジット', 'btn wide', credits));
  }

  // セーブ: スロット 1〜3 と「自動」。ロードの前には、いまの進み具合を自動に残す
  let saveMsg = '';
  let confirmKey = '';   // 「本当に？」を出しているボタン（'save1' / 'new' など）
  const slotName = { 1: 'スロット1', 2: 'スロット2', 3: 'スロット3', auto: '自動（ロード・はじめから の直前）' };
  function metaText(m) {
    const d = new Date(m.at);
    const pad = (n) => String(n).padStart(2, '0');
    return m.day + '日目・' + m.time + '／' + m.where + '／解決 ' + m.solved + ' / ' + m.total + '\n' + (d.getMonth() + 1) + '/' + d.getDate() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ' に保存';
  }
  function saves() {
    const p = panel('💾 セーブ', top);
    const list = Game.slotList();
    p.appendChild(el('p', '', 'いまの場所や進み具合を、スロットに残せます。あとでロードして戻れます。\nロードや「はじめから」の前には、いまの進み具合が「自動」に残ります。'));
    if (saveMsg) p.appendChild(el('p', 'todo', saveMsg));
    ['1', '2', '3', 'auto'].forEach((k) => {
      const m = list[k];
      const row = el('div', 'caserow');
      const name = el('span', 'casename', slotName[k]);
      name.appendChild(el('small', 'note', m ? metaText(m) : '（空き）'));
      row.appendChild(name);
      if (k !== 'auto') {
        const key = 'save' + k;
        if (confirmKey === key) {
          row.appendChild(button('上書きする', 'btn again', () => { Game.slotSave(k); saveMsg = slotName[k] + 'に保存しました。'; confirmKey = ''; saves(); }));
          row.appendChild(button('やめる', 'btn', () => { confirmKey = ''; saves(); }));
        } else {
          row.appendChild(button('セーブ', 'btn again', () => {
            if (m) { confirmKey = key; return saves(); }
            Game.slotSave(k); saveMsg = slotName[k] + 'に保存しました。'; saves();
          }));
        }
      }
      if (m) row.appendChild(button('ロード', 'btn again', () => { Game.slotLoad(k); }));
      p.appendChild(row);
    });
    const nw = el('div', 'caserow');
    nw.appendChild(el('span', 'casename', 'はじめから遊ぶ'));
    if (confirmKey === 'new') {
      nw.appendChild(button('はじめから始める', 'btn again', () => { Game.newGame(); }));
      nw.appendChild(button('やめる', 'btn', () => { confirmKey = ''; saves(); }));
    } else nw.appendChild(button('はじめから', 'btn again', () => { confirmKey = 'new'; saves(); }));
    p.appendChild(nw);
    if (confirmKey === 'new') p.appendChild(el('p', 'todo', 'いまの進み具合は「自動」に残ります。ポイントはそのままです。'));
  }

  // 地図: 町全体を小さく描く。いる場所に点、行ける場所の名前、まだ行けない所は暗く
  const PLACES = { floor1: 'ラリーの家', church: '教会', diner: 'ダイナー', market: 'スーパー', police: '警察署', school: '学校', court: '裁判所', trailer: 'コーディの家', bar: 'バー', george: 'ジョージの家', mall: 'モール' };
  function worldMap() {
    const SC = window.SCENARIO;
    const m = SC.maps.town;
    const S = 5; // 1マス = 5ドット
    const w = m.tiles[0].length, h = m.tiles.length;
    const p = panel('🗺 地図', top);
    const cv = el('canvas', 'worldmap');
    cv.width = w * S; cv.height = h * S;
    const g = cv.getContext('2d');
    const color = (ch) => {
      const t = SC.legend[ch] || {};
      const i = t.img || '';
      if (t.edge) return '#8a7c80';
      if (/^road/.test(i)) return '#6c6c76';
      if (/^walk|curb|sidewalk|plaza/.test(i)) return i === 'plaza' ? '#d9c9a2' : '#cbc6ba';
      if (/^(dirt|path)/.test(i)) return '#8fae5c';
      if (/floor|carpet/.test(i)) return '#b98a5a';
      return '#a3c46c';
    };
    m.tiles.forEach((row, y) => { for (let x = 0; x < w; x++) { g.fillStyle = color(row[x]); g.fillRect(x * S, y * S, S, S); } });
    const fr = (window.TOWN && window.TOWN.f) || {};
    (m.objects || []).forEach(([name, x, y]) => {
      const f = fr[name];
      if (!f) return;
      const ow = Math.max(1, Math.round(f[2] / 32)), oh = Math.max(1, Math.round(f[3] / 32));
      const tree = /tree|bush|hedge|pine/.test(name);
      g.fillStyle = tree ? '#5f8f4a' : /trailer/.test(name) ? '#9a9aa4' : /car|truck|van/.test(name) ? '#c0504d' : '#c9a98a';
      g.fillRect(x * S, (y + 1 - oh) * S, ow * S, oh * S);
      if (!tree) { g.strokeStyle = '#5a4a44'; g.lineWidth = 1; g.strokeRect(x * S + 0.5, (y + 1 - oh) * S + 0.5, ow * S - 1, oh * S - 1); }
    });
    // まだ行けない所（ポイントで開く所・イベントで開く所）を暗く
    (m.gates || []).forEach((gt) => {
      if (Game.save.opened[gt.id]) return;
      g.fillStyle = 'rgba(20, 20, 40, 0.4)';
      // 東の門は、その向こう全体がまだ行けない
      if (gt.id === 'east') g.fillRect(gt.x * S, 0, (w - gt.x) * S, h * S);
      else g.fillRect(gt.x * S, gt.y * S, (gt.w || 1) * S, (gt.h || 1) * S);
    });
    // 場所の名前
    g.font = 'bold 15px sans-serif';
    g.textBaseline = 'middle';
    const seen = {};
    const used = [];
    (m.warps || []).forEach((wp) => {
      const name = PLACES[wp.to];
      if (!name || seen[wp.to]) return;
      seen[wp.to] = true;
      const tw = g.measureText(name).width;
      const lx = Math.min(w * S - tw - 4, Math.max(2, wp.x * S - tw / 2));
      let ly = Math.max(10, wp.y * S - 9);
      // ほかの名前と重なるときは、上へずらす
      while (used.some(([ux, uy, uw]) => Math.abs(uy - ly) < 16 && lx < ux + uw + 4 && ux < lx + tw + 4)) ly -= 17;
      used.push([lx, ly, tw]);
      g.fillStyle = 'rgba(255, 255, 255, 0.85)';
      g.fillRect(lx - 2, ly - 8, tw + 4, 16);
      g.fillStyle = '#3a2f3a';
      g.fillText(name, lx, ly);
    });
    // いまいる場所（建物の中なら、その入口に点）
    const here = Game.save.map === 'town' ? { x: Game.save.x, y: Game.save.y } : (m.warps || []).find((wp) => wp.to === Game.save.map);
    let dot = null;
    if (here) {
      dot = { x: (here.x + 0.5) * S, y: (here.y + 0.5) * S };
      g.fillStyle = '#e8453c';
      g.beginPath(); g.arc(dot.x, dot.y, 7, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#fff'; g.lineWidth = 2.5; g.stroke();
    }
    p.appendChild(cv);
    const inside = Game.save.map !== 'town' && PLACES[Game.save.map];
    p.appendChild(el('p', 'hint', '赤い点がいまいる場所' + (inside ? '（' + PLACES[Game.save.map] + 'の中）' : '') + '。暗い所は、まだ行けない。'));
  }

  // お店: ポイントでラリーの家の飾りを買う
  let shopMsg = '';
  function shop() {
    if (window.Points && window.Points.refresh) window.Points.refresh();
    Game.refresh();
    const p = panel('🛒 お店', top);
    p.appendChild(el('p', '', 'いまのポイント: ' + Game.available() + ' pt\nポイントで家の飾りが買える。買うとラリーの家（1階）に置かれる。'));
    if (shopMsg) p.appendChild(el('p', 'todo', shopMsg));
    (window.SCENARIO.shop || []).forEach((it) => {
      const owned = Game.save.items && Game.save.items[it.id];
      const row = el('div', 'caserow');
      const name = el('span', 'casename', (owned ? '✓ ' : '') + it.name + '（' + it.cost + ' pt）');
      if (it.info) name.appendChild(el('small', 'note', it.info));
      row.appendChild(name);
      if (owned) row.appendChild(el('span', 'hint', '買った'));
      else row.appendChild(button('買う', 'btn again', () => {
        const r = Game.buy(it.id);
        shopMsg = r === 'ok' ? it.name + ' を買った。家に置いてある。' : r === 'lack' ? 'ポイントが足りない。（' + it.cost + ' pt 必要）' : '';
        shop();
      }));
      p.appendChild(row);
    });
  }

  // 事件簿: いまの事件（どこへ行くか）と、解決した事件
  function caseBook() {
    const p = panel('事件簿', top);
    const all = window.SCENARIO.cases || [];
    const done = all.filter((c) => Game.save.opened[c.id]);
    const now = all.find((c) => !Game.save.opened[c.id]);
    const calm = now && Game.save.calm > 0;
    const paperCase = Game.save.paper && all.find((c) => c.id === Game.save.paper);
    const unseen = now && now.found && Game.save.hunt > 0; // 無線の来ていない事件は名前も出さない
    if (paperCase) p.appendChild(el('p', 'todo', '【出していない書類】' + paperCase.paper.title + '（' + paperCase.paper.cost + ' pt）\n署の自分の机か、ロレッタに話しかけると書ける。出すまで家に帰れない。'));
    else if (Game.save.rest) p.appendChild(el('p', 'todo', '今日の仕事はおしまい。\n家の 2階のベッドで寝ると、次の日になる。'));
    else p.appendChild(el('p', '', calm || unseen ? 'いまは通報なし。\n町を歩いていると、何かあるかもしれない。' : now ? '【いまの事件】' + (now.chap ? now.chap + '\n' : '') + now.title + '\n行き先: ' + now.place + '\n（目印は「！」か怒りの印）' : '事件は全部かたづいた。\n平和な町だ。……残念ながら。'));
    p.appendChild(el('p', '', '解決 ' + done.length + ' / ' + all.length));
    if (done.some((c) => c.note)) p.appendChild(el('p', 'hint', '📘 は手続きのメモ。アメリカは州によって手順が違い、ゲーム用に短くしています。'));
    done.forEach((c) => {
      const row = el('div', 'caserow');
      const name = el('span', 'casename', '✓ ' + (c.chap ? c.chap + '　' : '') + c.title);
      if (c.note) name.appendChild(el('small', 'note', '📘 ' + c.note));
      row.appendChild(name);
      row.appendChild(button('▶ もう一度', 'btn again', () => { close(); window.Game.replay(c.id); }));
      p.appendChild(row);
    });
  }

  // 直したメモ（js/fixed.js の日時と同じもの）
  const fixOf = (m) => (window.FIXED || []).find((f) => f.at === window.Memo.stamp(m.at));
  // 修正済みの 1件: 確認する（現場へ） → 確認OK を 1回押すと消える
  function fixedRow(m, f) {
    const box = el('div', 'fixed');
    box.appendChild(el('b', 'tag', f.left ? '一部修正（残り: ' + f.left + '）' : '修正済み'));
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

  // メモ: 一覧とまとめてコピー
  function memos() {
    const p = panel('メモ', top);
    const all = window.Memo.list();
    p.appendChild(button('＋いまの場所でメモを書く', 'btn wide', () => window.Memo.open(window.Game.where(), memos)));
    if (!all.length) {
      p.appendChild(el('div', 'empty', 'メモはまだない。\n会話中は右の 📝 から書ける。'));
      return;
    }
    if (window.Memo.canSend() && all.some((m) => !m.sent)) {
      p.appendChild(button('未送信を送る', 'btn wide', () => window.Memo.flush(memos)));
    }
    const msg = el('div', 'msg');
    const area = el('textarea', 'all');
    area.rows = 5;
    area.readOnly = true;
    area.value = window.Memo.asText();
    p.appendChild(button('全部コピー', 'btn wide', () => {
      msg.textContent = window.Memo.copy(area) ? 'コピーしました。そのまま貼りつけてください。' : '下の文字を長押ししてコピーしてください。';
    }));
    p.appendChild(msg);
    // 直したメモを上にまとめる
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

  // −　[数字]pt　＋（数字はそのまま打ちこめる）。打っている途中に画面を描き直さない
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

  // カテゴリの追加・名前の変更・並べ替え・削除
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
    p.appendChild(el('p', '', '名前はそのまま書きかえられます（12文字まで・同じ名前はつけられません）。'));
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
    // 画面を描き直しても、打ちかけの名前は残す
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
      // pt の札を押すとその場で pt とカテゴリを変えられる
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
