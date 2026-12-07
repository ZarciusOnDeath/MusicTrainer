// Pitch math + YIN pitch detection
const Pitch = (() => {
  const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const NOTE_NAMES_FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
  const SOLFEGE = ['Do', 'Di', 'Re', 'Ri', 'Mi', 'Fa', 'Fi', 'Sol', 'Si', 'La', 'Li', 'Ti'];

  const freqToMidi = (f) => 69 + 12 * Math.log2(f / 440);
  const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const pc = (m) => ((Math.round(m) % 12) + 12) % 12;
  const midiName = (m, flat = false) => (flat ? NOTE_NAMES_FLAT : NOTE_NAMES)[pc(m)] + (Math.floor(Math.round(m) / 12) - 1);
  const noteLetter = (m, flat = false) => (flat ? NOTE_NAMES_FLAT : NOTE_NAMES)[pc(m)];
  const solfege = (m) => SOLFEGE[pc(m)];
  const isBlack = (m) => [1, 3, 6, 8, 10].includes(pc(m));

  function parseNote(s) {
    const r = /^([A-Ga-g])([#b]?)(\d)$/.exec(s.trim());
    if (!r) return null;
    const base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[r[1].toUpperCase()];
    const acc = r[2] === '#' ? 1 : r[2] === 'b' ? -1 : 0;
    return (parseInt(r[3], 10) + 1) * 12 + base + acc;
  }

  // YIN fundamental frequency estimator.
  // Returns {freq, clarity, rms}; freq = -1 when nothing usable was found.
  function yin(buf, sr, minF = 60, maxF = 1200, threshold = 0.15, scratch = null, rmsGate = 0.008) {
    const n = buf.length;
    let rms = 0;
    for (let i = 0; i < n; i++) rms += buf[i] * buf[i];
    rms = Math.sqrt(rms / n);
    if (rms < rmsGate) return { freq: -1, clarity: 0, rms };

    const maxTau = Math.min(Math.floor(sr / minF), Math.floor(n / 2));
    const minTau = Math.max(2, Math.floor(sr / maxF));
    const W = n - maxTau;
    const d = scratch && scratch.length > maxTau ? scratch : new Float32Array(maxTau + 1);

    for (let tau = 1; tau <= maxTau; tau++) {
      let s = 0;
      for (let i = 0; i < W; i++) {
        const x = buf[i] - buf[i + tau];
        s += x * x;
      }
      d[tau] = s;
    }
    d[0] = 1;
    let running = 0;
    for (let tau = 1; tau <= maxTau; tau++) {
      running += d[tau];
      d[tau] = running > 0 ? (d[tau] * tau) / running : 1;
    }

    let tau = -1;
    for (let t = minTau; t <= maxTau; t++) {
      if (d[t] < threshold) {
        while (t + 1 <= maxTau && d[t + 1] < d[t]) t++;
        tau = t;
        break;
      }
    }
    if (tau < 0) return { freq: -1, clarity: 0, rms };

    let better = tau;
    if (tau > 1 && tau < maxTau) {
      const s0 = d[tau - 1], s1 = d[tau], s2 = d[tau + 1];
      const denom = s0 + s2 - 2 * s1;
      if (denom !== 0) better = tau + (s0 - s2) / (2 * denom);
    }
    return { freq: sr / better, clarity: 1 - d[tau], rms };
  }

  // Offline melody extraction from a decoded AudioBuffer.
  // Works best with isolated vocals / a cappella / a clear lead line.
  async function extractMelody(audioBuffer, onProgress = () => {}) {
    const sr = 11025;
    const len = Math.ceil(audioBuffer.duration * sr);
    const off = new OfflineAudioContext(1, len, sr);
    const src = off.createBufferSource();
    src.buffer = audioBuffer;
    const hp = off.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 75;
    const lp = off.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400;
    src.connect(hp); hp.connect(lp); lp.connect(off.destination);
    src.start();
    const rendered = await off.startRendering();
    const x = rendered.getChannelData(0);

    let peak = 0;
    for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]));
    if (peak > 0) for (let i = 0; i < x.length; i++) x[i] /= peak;

    const N = 640, hop = 220, hopT = hop / sr;
    const frames = Math.max(0, Math.floor((x.length - N) / hop));
    const midi = new Float32Array(frames).fill(NaN);
    const rmsArr = new Float32Array(frames);
    const scratch = new Float32Array(N);
    const frame = new Float32Array(N);

    for (let i = 0; i < frames; i++) {
      frame.set(x.subarray(i * hop, i * hop + N));
      const r = yin(frame, sr, 70, 1100, 0.18, scratch, 0.004);
      rmsArr[i] = r.rms;
      if (r.freq > 0 && r.clarity > 0.72) midi[i] = freqToMidi(r.freq);
      if (i % 400 === 0) {
        onProgress(i / frames);
        await new Promise((res) => setTimeout(res, 0));
      }
    }
    onProgress(1);

    // loudness gate relative to the song
    const sortedR = Array.from(rmsArr).filter((v) => v > 0).sort((a, b) => a - b);
    const medR = sortedR.length ? sortedR[Math.floor(sortedR.length / 2)] : 0;
    const gate = Math.max(0.01, medR * 0.3);
    for (let i = 0; i < frames; i++) if (rmsArr[i] < gate) midi[i] = NaN;

    // median filter (5) on voiced frames
    const sm = new Float32Array(frames).fill(NaN);
    for (let i = 0; i < frames; i++) {
      if (isNaN(midi[i])) continue;
      const w = [];
      for (let k = -2; k <= 2; k++) { const v = midi[i + k]; if (v !== undefined && !isNaN(v)) w.push(v); }
      w.sort((a, b) => a - b);
      sm[i] = w[Math.floor(w.length / 2)];
    }
    // octave-error correction against a wider neighbourhood
    for (let i = 0; i < frames; i++) {
      if (isNaN(sm[i])) continue;
      const w = [];
      for (let k = -12; k <= 12; k++) { const v = sm[i + k]; if (v !== undefined && !isNaN(v)) w.push(v); }
      w.sort((a, b) => a - b);
      const ref = w[Math.floor(w.length / 2)];
      if (Math.abs(sm[i] - ref) > 8) sm[i] -= 12 * Math.round((sm[i] - ref) / 12);
    }

    // segment into notes with hysteresis
    const tOf = (i) => (i * hop + N / 2) / sr;
    const notes = [];
    const close = (seg) => {
      if (!seg) return;
      const dur = (seg.end - seg.start + 1) * hopT;
      if (dur < 0.1) return;
      const v = seg.vals.slice().sort((a, b) => a - b);
      notes.push({ t: tOf(seg.start), d: dur, midi: Math.round(v[Math.floor(v.length / 2)]) });
    };
    const newSeg = (i, v) => ({ start: i, end: i, vals: [v], sum: v });
    let cur = null, pend = null, gap = 0;
    for (let i = 0; i < frames; i++) {
      const v = sm[i];
      if (isNaN(v)) {
        if (++gap >= 3) { close(cur); cur = null; pend = null; }
        continue;
      }
      gap = 0;
      if (!cur) { cur = newSeg(i, v); continue; }
      const mean = cur.sum / cur.vals.length;
      if (Math.abs(v - mean) < 0.7) {
        cur.end = i; cur.vals.push(v); cur.sum += v; pend = null;
      } else if (pend && Math.abs(v - pend.sum / pend.vals.length) < 0.7) {
        pend.end = i; pend.vals.push(v); pend.sum += v;
        if (pend.vals.length >= 3) { cur.end = Math.min(cur.end, pend.start - 1); close(cur); cur = pend; pend = null; }
      } else {
        pend = newSeg(i, v);
      }
    }
    close(cur);

    // merge same-pitch neighbours separated by tiny gaps
    const merged = [];
    for (const n of notes) {
      const last = merged[merged.length - 1];
      if (last && last.midi === n.midi && n.t - (last.t + last.d) < 0.09) last.d = n.t + n.d - last.t;
      else merged.push({ ...n });
    }
    return merged;
  }

  return { NOTE_NAMES, NOTE_NAMES_FLAT, freqToMidi, midiToFreq, midiName, noteLetter, solfege, isBlack, parseNote, yin, extractMelody, pc };
})();
