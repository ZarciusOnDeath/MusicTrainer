// Voice profile model: speaking pitch -> range, voice type, comfortable key
const Profile = (() => {
  const KEY = 'voicecoach_profile_v1';
  const TYPES = [
    { name: 'Bass', low: 40, high: 64, desc: 'The deepest voice. Rich, dark low notes.' },
    { name: 'Baritone', low: 45, high: 69, desc: 'The most common male voice. Warm middle range.' },
    { name: 'Tenor', low: 48, high: 72, desc: 'A higher male voice. Bright, ringing top.' },
    { name: 'Alto', low: 53, high: 77, desc: 'The lowest female voice. Full, warm low range.' },
    { name: 'Mezzo-soprano', low: 57, high: 81, desc: 'A middle female voice. Very versatile.' },
    { name: 'Soprano', low: 60, high: 84, desc: 'The highest voice. Light, soaring top notes.' },
  ];

  function load() {
    try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; }
  }
  function save(p) { localStorage.setItem(KEY, JSON.stringify(p)); }
  function clear() { localStorage.removeItem(KEY); }

  function classify(low, high, speak) {
    let best = TYPES[0], bestScore = Infinity;
    for (const t of TYPES) {
      const score = Math.abs((low + high) / 2 - (t.low + t.high) / 2)
        + 0.5 * Math.abs(low - t.low)
        + (speak != null ? 0.6 * Math.abs(speak - (t.low + 6)) : 0);
      if (score < bestScore) { bestScore = score; best = t; }
    }
    return best;
  }

  // measured: {speak, low, high} (any can be null, speak required unless low&high given)
  function build(measured) {
    let { speak, low, high } = measured;
    if (speak == null && low != null && high != null) speak = low + 5;
    if (speak == null) return null;
    speak = Math.round(speak);
    const estLow = low == null, estHigh = high == null;
    low = Math.round(low ?? speak - 5);
    high = Math.round(high ?? speak + 14);
    if (high - low < 8) high = low + 8;
    const type = classify(low, high, speak);
    // Comfortable key: tonic whose octave fits in range, near a bit above speaking pitch
    let tonic = low, bestD = Infinity;
    const maxT = Math.max(low, high - 12);
    for (let t = low; t <= maxT; t++) {
      const d = Math.abs(t - (speak + 1));
      if (d < bestD) { bestD = d; tonic = t; }
    }
    return {
      speak, low, high, tonic,
      type: type.name, typeDesc: type.desc,
      estimated: { low: estLow, high: estHigh },
      registers: {
        chest: [low, Math.min(high, speak + 5)],
        mix: [Math.min(high, speak + 6), Math.min(high, speak + 11)],
        head: [Math.min(high, speak + 12), high],
      },
      updated: Date.now(),
    };
  }

  const MAJOR = [0, 2, 4, 5, 7, 9, 11, 12];
  const scale = (p) => MAJOR.map((i) => p.tonic + i);
  // keys conventionally written with flats
  const flatKey = (p) => [1, 3, 5, 8, 10].includes(Pitch.pc(p.tonic));
  const keyName = (p) => `${Pitch.noteLetter(p.tonic, flatKey(p))} major`;

  function register(p, m) {
    if (!p) return null;
    if (m < p.low - 0.5 || m > p.high + 0.5) return 'outside';
    if (m <= p.registers.chest[1]) return 'chest';
    if (m <= p.registers.mix[1]) return 'mix';
    return 'head';
  }

  return { TYPES, load, save, clear, build, scale, keyName, flatKey, register, MAJOR };
})();
