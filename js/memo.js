// あそびながら残す メモ（ここを直したい、など）。セーブとは別に この端末に残る（「最初から」でも消えない）。
// 保存すると 作者の Google フォームにも 送る（公開ページから開いたときだけ。回答は スプレッドシートにたまる）。
// ≡ の「メモ」で 見返して、まとめてコピーもできる。
(function () {
  'use strict';
  const KEY = 'tq_memo';
  const list = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) { return []; } };
  const keep = (a) => { try { localStorage.setItem(KEY, JSON.stringify(a)); return true; } catch (e) { return false; } };
  const add = (where, text) => keep(list().concat([{ at: Date.now(), where: where, text: text }]));
  const remove = (at) => keep(list().filter((m) => m.at !== at));
  const stamp = (t) => { const d = new Date(t); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + d.getHours() + ':' + ('0' + d.getMinutes()).slice(-2); };
  const asText = () => 'タスククエスト メモ\n\n' + list().map((m, i) => (i + 1) + '. ' + stamp(m.at) + '\n場面: ' + m.where + '\nメモ: ' + m.text).join('\n\n');

  // ---------- 送る ----------
  const FORM = 'https://docs.google.com/forms/d/e/1FAIpQLSdDTeRFhmNU4e1-TsuEn3hfsnZinoT_VJkAj0VWD6U_iL8pdg/formResponse';
  const ENTRY = 'entry.929910581'; // 「メモ」の欄の 番号
  const HOST = 'nknknmp.github.io'; // 手元のテストからは 送らない
  const busy = {};
  const canSend = () => location.hostname === HOST;
  const body = (m) => m.text + '\n\n場面: ' + m.where + '\n書いた日時: ' + stamp(m.at);
  // まだ送っていない物を 送る。返事の中身は 読めないので、通信できたら「送信ずみ」にする
  function flush(done) {
    if (!canSend()) return;
    list().filter((m) => !m.sent && !busy[m.at]).forEach((m) => {
      busy[m.at] = true;
      const data = new URLSearchParams();
      data.append(ENTRY, body(m));
      fetch(FORM, { method: 'POST', mode: 'no-cors', body: data }).then(() => {
        delete busy[m.at];
        keep(list().map((x) => (x.at === m.at ? Object.assign({}, x, { sent: true }) : x)));
        if (done) done();
      }, () => { delete busy[m.at]; }); // 圏外などは 次に開いたときや 次の保存で もう一度
    });
  }

  // 書く画面。where は「どの場面か」（自動で入る）
  function open(where, done) {
    if (document.getElementById('memo')) return;
    const back = document.createElement('div');
    back.id = 'memo';
    back.innerHTML = '<div class="sheet"><b>📝 メモ</b><p class="where"></p><textarea rows="4" placeholder="気になったことを 書く"></textarea><div class="memobtns"><button class="cancel">やめる</button><button class="save">保存して送る</button></div></div>';
    back.querySelector('.where').textContent = where;
    const area = back.querySelector('textarea');
    const finish = () => { back.remove(); document.body.classList.remove('memo-open'); if (done) done(); };
    back.querySelector('.cancel').addEventListener('click', finish);
    back.querySelector('.save').addEventListener('click', () => {
      const text = area.value.trim();
      if (!text) return finish();
      if (add(where, text)) { finish(); flush(); }
      else back.querySelector('.where').textContent = '保存できませんでした';
    });
    document.body.appendChild(back);
    document.body.classList.add('memo-open');
    area.focus();
  }

  // まとめてコピー。できないときは false（画面の文字を 長押しでコピーする）
  function copy(area) {
    area.focus();
    area.select();
    area.setSelectionRange(0, area.value.length);
    let done = false;
    try { done = document.execCommand('copy'); } catch (e) {}
    return done;
  }

  window.addEventListener('online', () => flush());
  flush();

  window.Memo = { list: list, add: add, remove: remove, open: open, asText: asText, copy: copy, stamp: stamp, flush: flush, canSend: canSend };
})();
