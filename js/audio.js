// 効果音と BGM を WebAudio で合成する（音声ファイルは使わない）。6souQuest の audio.js が もと。
// 曲は このゲーム用に書いた 短いループ（外は明るく、家の中は静か）。直すときは SONGS の数字を変える。
(function () {
  let ctx = null;
  let master = null;
  let muted = false;
  try { muted = localStorage.getItem('tq_mute') === '1'; } catch (e) {}

  function ensure() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.5;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  const freq = (n) => 440 * Math.pow(2, (n - 69) / 12);

  function tone(note, start, dur, type = 'square', vol = 0.12, slideTo = null) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq(note), start);
    if (slideTo !== null) o.frequency.exponentialRampToValueAtTime(freq(slideTo), start + dur);
    g.gain.setValueAtTime(vol, start);
    g.gain.exponentialRampToValueAtTime(0.0008, start + dur);
    o.connect(g);
    g.connect(master);
    o.start(start);
    o.stop(start + dur + 0.02);
  }

  function noise(start, dur, vol = 0.2, hp = 800) {
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = hp;
    const g = ctx.createGain();
    g.gain.value = vol;
    src.connect(f);
    f.connect(g);
    g.connect(master);
    src.start(start);
  }

  const SFX = {
    talk: (t) => tone(76, t, 0.05, 'triangle', 0.07),
    select: (t) => tone(81, t, 0.07, 'triangle', 0.09),
    point: (t) => { tone(81, t, 0.1, 'triangle', 0.12); tone(88, t + 0.1, 0.35, 'triangle', 0.1); },
    open: (t) => [64, 69, 71, 76].forEach((n, i) => tone(n, t + i * 0.13, 0.5, 'triangle', 0.12)),
    no: (t) => { tone(57, t, 0.16, 'triangle', 0.12); tone(52, t + 0.16, 0.3, 'triangle', 0.12); },
  };

  function sfx(name) {
    if (muted || !ensure()) return;
    const f = SFX[name];
    if (f) f(ctx.currentTime + 0.01);
  }

  // ---- BGM ----（1要素 = 8分音符。数字は MIDI ノート、0 は休み。hold は 音の長さ）
  const SONGS = {
    // 外：明るく のんびり（ハ長調。はずむ感じに 短めの音）
    outside: {
      bpm: 108,
      hold: 1.5,
      lead: [72, 0, 76, 79, 0, 76, 79, 0, 81, 0, 79, 76, 0, 0, 74, 76, 77, 0, 81, 84, 0, 81, 79, 0, 76, 0, 74, 72, 74, 0, 0, 0,
        72, 0, 76, 79, 0, 76, 84, 0, 83, 0, 81, 79, 0, 0, 76, 79, 81, 0, 77, 74, 0, 76, 79, 0, 76, 0, 74, 0, 72, 0, 0, 0],
      bass: [48, 55, 52, 55, 45, 52, 48, 52, 41, 48, 45, 48, 43, 50, 47, 50, 48, 55, 52, 55, 43, 50, 47, 50, 41, 48, 43, 50, 48, 55, 48, 55],
    },
    inside: {
      bpm: 56,
      lead: [69, 0, 0, 0, 72, 0, 76, 0, 74, 0, 0, 0, 0, 0, 0, 0, 67, 0, 0, 0, 71, 0, 74, 0, 72, 0, 0, 0, 0, 0, 0, 0],
      bass: [45, 0, 52, 0, 41, 0, 48, 0, 43, 0, 50, 0, 40, 0, 47, 0],
    },
  };

  let current = null;
  let timer = null;
  let step = 0;
  let nextTime = 0;

  function bgm(name) {
    if (current === name) return;
    current = name;
    if (timer) { clearInterval(timer); timer = null; }
    if (!name || !ensure()) return;
    const song = SONGS[name];
    if (!song) return;
    step = 0;
    nextTime = ctx.currentTime + 0.1;
    const beat = 60 / song.bpm / 2; // 8分音符
    timer = setInterval(() => {
      if (muted) { nextTime = ctx.currentTime + 0.1; return; }
      while (nextTime < ctx.currentTime + 0.25) {
        const n = song.lead[step % song.lead.length];
        if (n) tone(n, nextTime, beat * (song.hold || 3.2), 'triangle', 0.075);
        if (step % 2 === 0) {
          const b = song.bass[(step / 2) % song.bass.length];
          if (b) tone(b, nextTime, beat * (song.hold || 2.8), 'sine', 0.09);
        }
        step++;
        nextTime += beat;
      }
    }, 60);
  }

  function setMuted(m) {
    muted = m;
    try { localStorage.setItem('tq_mute', m ? '1' : '0'); } catch (e) {}
    if (master) master.gain.value = m ? 0 : 0.5;
  }

  // 画面を 閉じたり 別のアプリに 切りかえたら 音を 止める（スマホで 鳴りっぱなしに なるのを 防ぐ）
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    if (document.hidden) ctx.suspend();
    else ctx.resume();
  });
  window.addEventListener('pagehide', () => { if (ctx) ctx.suspend(); });

  window.Sound = {
    sfx,
    bgm,
    unlock: ensure,
    get muted() { return muted; },
    setMuted,
  };
})();
