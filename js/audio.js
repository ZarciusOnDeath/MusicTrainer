// Microphone capture, live pitch, and a tiny synth for reference tones.
const AudioEngine = (() => {
  let ctx = null, analyser = null, stream = null, buf = null, scratch = null;
  let micOn = false;
  const hist = [];

  function getCtx() {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  async function startMic() {
    if (micOn) return true;
    const c = getCtx();
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    const src = c.createMediaStreamSource(stream);
    analyser = c.createAnalyser();
    analyser.fftSize = c.sampleRate > 50000 ? 4096 : 2048;
    src.connect(analyser);
    buf = new Float32Array(analyser.fftSize);
    scratch = new Float32Array(analyser.fftSize);
    micOn = true;
    return true;
  }

  function stopMic() {
    if (stream) stream.getTracks().forEach((t) => t.stop());
    stream = null; micOn = false; hist.length = 0;
  }

  // Returns {midi|null, freq, clarity, rms}
  function detect() {
    if (!micOn) return { midi: null, freq: -1, clarity: 0, rms: 0 };
    analyser.getFloatTimeDomainData(buf);
    const r = Pitch.yin(buf, ctx.sampleRate, 60, 1400, 0.15, scratch);
    let midi = null;
    if (r.freq > 0 && r.clarity > 0.8) {
      const m = Pitch.freqToMidi(r.freq);
      hist.push(m);
      if (hist.length > 3) hist.shift();
      const s = hist.slice().sort((a, b) => a - b);
      midi = s[Math.floor(s.length / 2)];
      // keep fresh value if median lags behind a real jump
      if (Math.abs(midi - m) > 0.5 && hist.length >= 2 && Math.abs(hist[hist.length - 2] - m) < 0.5) midi = m;
    } else {
      hist.length = 0;
    }
    return { midi, freq: midi != null ? Pitch.midiToFreq(midi) : -1, clarity: r.clarity, rms: r.rms };
  }

  // Soft "voice-like" synth note. Returns the oscillators so callers may stop them.
  function scheduleNote(midi, when, dur, dest, vol = 0.22) {
    const c = getCtx();
    const f = Pitch.midiToFreq(midi);
    const g = c.createGain();
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = Math.min(4000, f * 6); lp.Q.value = 0.5;
    const o1 = c.createOscillator(); o1.type = 'triangle'; o1.frequency.value = f;
    const o2 = c.createOscillator(); o2.type = 'sine'; o2.frequency.value = f * 2;
    const g2 = c.createGain(); g2.gain.value = 0.25;
    o1.connect(lp); o2.connect(g2); g2.connect(lp); lp.connect(g); g.connect(dest || c.destination);
    const a = 0.02, r = Math.min(0.12, dur * 0.3);
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(vol, when + a);
    g.gain.setValueAtTime(vol * 0.85, Math.max(when + a, when + dur - r));
    g.gain.linearRampToValueAtTime(0, when + dur);
    o1.start(when); o2.start(when);
    o1.stop(when + dur + 0.05); o2.stop(when + dur + 0.05);
    return [o1, o2];
  }

  function playTone(midi, dur = 1.2) {
    const c = getCtx();
    return scheduleNote(midi, c.currentTime + 0.02, dur);
  }

  function playSequence(midis, step = 0.45) {
    const c = getCtx();
    const t0 = c.currentTime + 0.05;
    midis.forEach((m, i) => scheduleNote(m, t0 + i * step, step * 0.95));
  }

  return {
    getCtx, startMic, stopMic, detect, scheduleNote, playTone, playSequence,
    get micOn() { return micOn; },
  };
})();
