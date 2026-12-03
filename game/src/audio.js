// LANTERN COAST GP — procedural WebAudio. No audio files: the engine is two
// detuned oscillators whose pitch follows the speed, tire squeal is band-passed
// noise while drifting, wind is filtered noise that grows with speed, the
// crowd swells at the finish, and a short original synth loop (a minor-key
// arpeggio over a soft bass) plays under the race. M mutes everything.

export function createAudio() {
  let ctx = null;
  let muted = false;
  let engineOsc1 = null;
  let engineOsc2 = null;
  let engineGain = null;
  let squealGain = null;
  let windGain = null;
  let musicGain = null;
  let musicTimer = null;
  let started = false;

  // An original 8-step loop in A minor: bass roots + a bright arpeggio.
  const BASS = [110, 87.31, 130.81, 98];
  const ARP = [220, 261.63, 329.63, 440, 329.63, 261.63, 329.63, 523.25];

  function ensure() {
    if (ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    const master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.9;
    master.connect(ctx.destination);

    // Engine: saw + square, one octave apart, through a low-pass.
    engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 900;
    engineOsc1 = ctx.createOscillator();
    engineOsc1.type = 'sawtooth';
    engineOsc1.frequency.value = 60;
    engineOsc2 = ctx.createOscillator();
    engineOsc2.type = 'square';
    engineOsc2.frequency.value = 30;
    const osc2Gain = ctx.createGain();
    osc2Gain.gain.value = 0.4;
    engineOsc1.connect(engineFilter);
    engineOsc2.connect(osc2Gain);
    osc2Gain.connect(engineFilter);
    engineFilter.connect(engineGain);
    engineGain.connect(master);
    engineOsc1.start();
    engineOsc2.start();

    // Tire squeal: looping noise through a high band-pass.
    const noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
    const squealSrc = ctx.createBufferSource();
    squealSrc.buffer = noiseBuf;
    squealSrc.loop = true;
    const squealFilter = ctx.createBiquadFilter();
    squealFilter.type = 'bandpass';
    squealFilter.frequency.value = 1100;
    squealFilter.Q.value = 6;
    squealGain = ctx.createGain();
    squealGain.gain.value = 0;
    squealSrc.connect(squealFilter);
    squealFilter.connect(squealGain);
    squealGain.connect(master);
    squealSrc.start();

    // Wind: looping noise through a low-pass whose gain follows speed.
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = noiseBuf;
    windSrc.loop = true;
    windSrc.playbackRate.value = 0.5;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'lowpass';
    windFilter.frequency.value = 420;
    windGain = ctx.createGain();
    windGain.gain.value = 0;
    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(master);
    windSrc.start();

    // Music bus.
    musicGain = ctx.createGain();
    musicGain.gain.value = 0.14;
    musicGain.connect(master);
    started = true;
  }

  function note(freq, when, dur, type, gain) {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(gain, when + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, when + dur);
    o.connect(g);
    g.connect(musicGain);
    o.start(when);
    o.stop(when + dur + 0.05);
  }

  function startMusic() {
    if (!ctx || musicTimer) return;
    let step = 0;
    const stepDur = 0.21;
    musicTimer = setInterval(() => {
      if (muted || !ctx) return;
      const now = ctx.currentTime + 0.05;
      const bar = Math.floor(step / 8) % 4;
      if (step % 8 === 0) note(BASS[bar], now, stepDur * 7, 'triangle', 0.5);
      note(ARP[step % 8], now, stepDur * 0.9, 'sine', 0.22);
      if (step % 4 === 2) note(ARP[(step + 3) % 8] * 2, now, stepDur * 0.5, 'sine', 0.1);
      step += 1;
    }, stepDur * 1000);
  }

  return {
    /** Call from a user gesture (Enter/click): creates the context and starts the loop. */
    unlock() {
      ensure();
      if (ctx && ctx.state === 'suspended') ctx.resume();
      startMusic();
    },
    /** Per-frame: speedRatio 0..1, drifting true/false, boosting true/false. */
    update(speedRatio, drifting, boosting) {
      if (!ctx || !started) return;
      const t = ctx.currentTime;
      engineGain.gain.setTargetAtTime(muted ? 0 : 0.05 + speedRatio * 0.11, t, 0.08);
      const f = 55 + speedRatio * 165 + (boosting ? 40 : 0);
      engineOsc1.frequency.setTargetAtTime(f, t, 0.06);
      engineOsc2.frequency.setTargetAtTime(f / 2, t, 0.06);
      squealGain.gain.setTargetAtTime(muted ? 0 : drifting ? 0.12 : 0, t, 0.05);
      windGain.gain.setTargetAtTime(muted ? 0 : speedRatio * speedRatio * 0.09, t, 0.1);
    },
    /** A short crowd swell: cheering noise that rises and falls. */
    crowd() {
      if (!ctx || !started) return;
      const dur = 2.4;
      const src = ctx.createBufferSource();
      const buf = ctx.createBuffer(1, ctx.sampleRate * dur, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i += 1) d[i] = (Math.random() * 2 - 1) * (0.4 + 0.6 * Math.sin((i / d.length) * Math.PI));
      src.buffer = buf;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 900;
      filter.Q.value = 0.6;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, ctx.currentTime);
      g.gain.linearRampToValueAtTime(muted ? 0 : 0.5, ctx.currentTime + 0.4);
      g.gain.linearRampToValueAtTime(0.0001, ctx.currentTime + dur);
      src.connect(filter);
      filter.connect(g);
      g.connect(ctx.destination);
      src.start();
    },
    toggleMute() {
      muted = !muted;
      if (ctx) ctx.resume();
      return muted;
    },
    get muted() {
      return muted;
    },
  };
}
