// 効果音と BGM を WebAudio で合成する（音声ファイルは使わない）。6souQuest の audio.js がもと。
// 曲はこのゲーム用に書いた短いループ（外・家（静か）・楽しげな曲（cozy）・警察署・スーパーなど）。直すときは SONGS の数字を変える。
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

  // ---- BGM ----（1要素 = 8分音符。数字は MIDI ノート、0 は休み。hold は音の長さ）
  const SONGS = {
    // 外：明るくのんびり（ハ長調。はずむ感じに短めの音）
    outside: {
      bpm: 108,
      hold: 1.5,
      lead: [72, 0, 76, 79, 0, 76, 79, 0, 81, 0, 79, 76, 0, 0, 74, 76, 77, 0, 81, 84, 0, 81, 79, 0, 76, 0, 74, 72, 74, 0, 0, 0,
        72, 0, 76, 79, 0, 76, 84, 0, 83, 0, 81, 79, 0, 0, 76, 79, 81, 0, 77, 74, 0, 76, 79, 0, 76, 0, 74, 0, 72, 0, 0, 0],
      bass: [48, 55, 52, 55, 45, 52, 48, 52, 41, 48, 45, 48, 43, 50, 47, 50, 48, 55, 52, 55, 43, 50, 47, 50, 41, 48, 43, 50, 48, 55, 48, 55],
    },
    // 家：憂鬱（イ短調。ゆっくり・低め・下がっていく旋律。F の音で 暗くする）
    home: {
      bpm: 62,
      hold: 3.0,
      lead: [72, 0, 0, 71, 0, 0, 69, 0, 67, 0, 0, 0, 65, 0, 0, 0, 64, 0, 0, 67, 0, 0, 65, 0, 64, 0, 0, 0, 0, 0, 0, 0,
        72, 0, 0, 69, 0, 0, 71, 0, 69, 0, 0, 0, 67, 0, 0, 0, 65, 0, 0, 64, 0, 0, 62, 0, 64, 0, 0, 0, 0, 0, 0, 0],
      bass: [45, 0, 52, 0, 41, 0, 48, 0, 43, 0, 50, 0, 45, 0, 52, 0, 45, 0, 52, 0, 41, 0, 48, 0, 40, 0, 47, 0, 45, 0, 0, 0],
    },
    // 楽しげにはずむ（ハ長調）。モールとコーディの家で使う（もとは家の曲）
    cozy: {
      bpm: 96,
      hold: 1.6,
      lead: [76, 0, 79, 76, 72, 0, 74, 76, 77, 0, 81, 77, 74, 0, 0, 0, 74, 0, 79, 74, 71, 0, 72, 74, 76, 0, 72, 0, 72, 0, 0, 0,
        76, 0, 79, 84, 83, 0, 79, 0, 81, 0, 77, 81, 79, 0, 76, 0, 74, 76, 77, 0, 79, 0, 71, 0, 72, 0, 0, 0, 67, 0, 0, 0],
      bass: [48, 55, 52, 55, 41, 48, 45, 48, 43, 50, 47, 50, 48, 55, 48, 0, 48, 55, 52, 55, 41, 48, 45, 48, 43, 50, 43, 47, 48, 55, 48, 0],
    },
    // 警察署：はりきった足どりの曲（ト長調。裏拍に軽いシャカ音と、歩くような低音）
    police: {
      bpm: 128,
      hold: 1.1,
      hat: true,
      lead: [67, 0, 71, 0, 74, 73, 74, 0, 76, 74, 71, 0, 67, 0, 0, 0, 72, 0, 76, 0, 79, 78, 79, 0, 74, 0, 71, 0, 74, 0, 0, 0,
        78, 0, 78, 0, 81, 78, 74, 0, 76, 0, 76, 0, 79, 76, 72, 0, 74, 71, 67, 71, 74, 76, 78, 0, 79, 0, 74, 0, 79, 0, 0, 0],
      bass: [43, 47, 50, 52, 55, 52, 50, 47, 48, 52, 55, 57, 55, 50, 47, 45, 50, 54, 57, 54, 48, 52, 55, 52, 43, 47, 50, 52, 55, 50, 43, 0],
    },
    // ダイナー：古いロックンロール風（ハ長調。低音がぐるぐる歩く）
    diner: {
      bpm: 138,
      hold: 1.2,
      hat: true,
      lead: [72, 0, 76, 0, 79, 81, 79, 0, 76, 0, 72, 0, 0, 0, 0, 0, 72, 0, 76, 0, 79, 81, 82, 81, 79, 0, 76, 0, 79, 0, 0, 0,
        77, 0, 81, 0, 84, 86, 84, 0, 76, 0, 79, 0, 72, 0, 0, 0, 79, 0, 83, 0, 77, 0, 81, 0, 79, 0, 76, 74, 72, 0, 0, 0],
      bass: [48, 52, 55, 57, 58, 57, 55, 52, 48, 52, 55, 57, 58, 57, 55, 52, 41, 45, 48, 50, 48, 52, 55, 52, 43, 47, 41, 45, 48, 52, 55, 43],
    },
    // 教会：明るくてゆったりした讃美歌風（ヘ長調）
    church: {
      bpm: 84,
      hold: 2.6,
      lead: [77, 0, 77, 0, 81, 0, 84, 0, 82, 0, 81, 0, 79, 0, 0, 0, 81, 0, 82, 0, 84, 0, 86, 0, 84, 0, 81, 0, 84, 0, 0, 0,
        86, 0, 84, 0, 82, 0, 81, 0, 79, 0, 81, 0, 82, 0, 0, 0, 81, 0, 79, 0, 77, 0, 79, 0, 77, 0, 0, 0, 0, 0, 0, 0],
      bass: [53, 0, 53, 0, 55, 0, 48, 0, 53, 0, 50, 0, 53, 0, 48, 0, 46, 0, 53, 0, 48, 0, 46, 0, 48, 0, 48, 0, 53, 0, 0, 0],
    },
    // スーパー：軽くて陽気な店内の曲（ヘ長調）
    shop: {
      bpm: 116,
      hold: 1.3,
      hat: true,
      lead: [81, 0, 77, 0, 0, 79, 81, 0, 82, 0, 81, 0, 79, 0, 77, 0, 79, 0, 76, 0, 0, 77, 79, 0, 81, 0, 0, 77, 0, 0, 0, 0,
        84, 0, 81, 0, 0, 82, 84, 0, 86, 0, 84, 0, 82, 0, 81, 0, 79, 81, 82, 0, 76, 0, 79, 0, 77, 0, 0, 0, 72, 0, 0, 0],
      bass: [41, 0, 48, 48, 46, 0, 53, 53, 48, 0, 43, 43, 41, 0, 48, 48, 41, 0, 48, 48, 46, 0, 53, 53, 48, 0, 43, 43, 41, 48, 41, 0],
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
        if (song.hat && step % 2) noise(nextTime, 0.035, 0.035, 6000);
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

  // 画面を閉じたり別のアプリに切りかえたら音を止める（スマホで鳴りっぱなしになるのを防ぐ）
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    if (document.hidden) ctx.suspend();
    else ctx.resume();
  });
  window.addEventListener('pagehide', () => { if (ctx) ctx.suspend(); });

  window.Sound = {
    SONGS,
    sfx,
    bgm,
    unlock: ensure,
    get muted() { return muted; },
    setMuted,
  };
})();
