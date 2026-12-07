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

// Multiple people: each user has their own voice profile, stats and training history
const Users = (() => {
  const KEY = 'voicecoach_users_v1';
  let state = null;
  let timer = null;

  const newId = () => 'p-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  function blank(name) {
    return { id: newId(), name, voice: null, measured: {}, created: Date.now(), songStats: {}, noteStats: {}, sessions: [], session: null, level: 0 };
  }

  function load() {
    try { state = JSON.parse(localStorage.getItem(KEY)); } catch { state = null; }
    if (!state || !state.users || !Object.keys(state.users).length) {
      state = { activeId: null, users: {} };
      const u = blank('Me');
      const old = Profile.load(); // migrate single-profile data from v1
      if (old) { u.voice = old; u.measured = { speak: old.speak, low: old.estimated.low ? null : old.low, high: old.estimated.high ? null : old.high }; }
      state.users[u.id] = u;
      state.activeId = u.id;
      persist();
    }
    if (!state.users[state.activeId]) state.activeId = Object.keys(state.users)[0];
    for (const u of Object.values(state.users)) {
      u.songStats ||= {}; u.noteStats ||= {}; u.sessions ||= []; u.measured ||= {}; u.level ||= 0;
    }
  }

  function persist() { clearTimeout(timer); timer = null; localStorage.setItem(KEY, JSON.stringify(state)); }
  function touch() { if (!timer) timer = setTimeout(persist, 1500); }

  const active = () => state.users[state.activeId];
  const list = () => Object.values(state.users).sort((a, b) => a.created - b.created);

  function create(name) {
    const u = blank(name || `Singer ${list().length + 1}`);
    state.users[u.id] = u; state.activeId = u.id; persist();
    return u;
  }
  function switchTo(id) { if (state.users[id]) { state.activeId = id; persist(); } }
  function rename(id, name) { if (state.users[id] && name) { state.users[id].name = name; persist(); } }
  function remove(id) {
    delete state.users[id];
    if (!Object.keys(state.users).length) { const u = blank('Me'); state.users[u.id] = u; }
    if (!state.users[state.activeId]) state.activeId = list()[0].id;
    persist();
  }

  // stats helpers (for the active user)
  function noteStat(midi, hit) {
    const ns = active().noteStats;
    const k = Math.round(midi);
    const s = ns[k] || (ns[k] = [0, 0]);
    s[1]++; if (hit) s[0]++;
    // let old data fade so recent practice matters most
    if (s[1] > 3000) { s[0] = Math.round(s[0] / 2); s[1] = Math.round(s[1] / 2); }
    touch();
  }
  function songStat(songId) {
    const ss = active().songStats;
    return ss[songId] || (ss[songId] = { best: null, last: null, plays: 0, shift: null });
  }

  function exportState() { persist(); return JSON.parse(JSON.stringify(state)); }
  function importState(s) {
    if (!s || !s.users) throw new Error('No profiles in this file');
    for (const [id, u] of Object.entries(s.users)) state.users[id] = u;
    persist(); load();
  }

  load();
  return { active, list, create, switchTo, rename, remove, persist, touch, noteStat, songStat, exportState, importState };
})();
