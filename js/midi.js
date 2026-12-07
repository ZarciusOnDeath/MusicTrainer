// Standard MIDI file parser + melody helpers + text notation
const MelodyIO = (() => {
  function parseMidi(ab) {
    const d = new DataView(ab);
    let p = 0;
    const u8 = () => d.getUint8(p++);
    const u16 = () => { const v = d.getUint16(p); p += 2; return v; };
    const u32 = () => { const v = d.getUint32(p); p += 4; return v; };
    const str = (n) => { let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(u8()); return s; };
    const vlq = () => { let v = 0, b; do { b = u8(); v = (v << 7) | (b & 0x7f); } while (b & 0x80); return v; };

    if (str(4) !== 'MThd') throw new Error('Not a MIDI file');
    const hlen = u32();
    const hstart = p;
    u16(); // format
    const ntrks = u16();
    const div = u16();
    p = hstart + hlen;
    if (div & 0x8000) throw new Error('SMPTE-timed MIDI files are not supported');

    const tempos = [];
    const tracks = [];
    for (let ti = 0; ti < ntrks && p < d.byteLength; ti++) {
      const id = str(4);
      const len = u32();
      const end = p + len;
      if (id !== 'MTrk') { p = end; continue; }
      let tick = 0, status = 0, name = '';
      const open = new Map();
      const notes = [];
      while (p < end) {
        tick += vlq();
        let b = d.getUint8(p);
        if (b & 0x80) { status = b; p++; }
        if (status === 0xff) {
          const type = u8(); const l = vlq();
          if (type === 0x51 && l === 3) tempos.push({ tick, us: (d.getUint8(p) << 16) | (d.getUint8(p + 1) << 8) | d.getUint8(p + 2) });
          if (type === 0x03) { const s = p; name = ''; for (let i = 0; i < l; i++) name += String.fromCharCode(d.getUint8(s + i)); }
          p += l;
          continue;
        }
        if (status === 0xf0 || status === 0xf7) { p += vlq(); continue; }
        const type = status & 0xf0, ch = status & 0x0f;
        if (type === 0x80 || type === 0x90) {
          const n = u8(), v = u8();
          const key = ch * 128 + n;
          if (type === 0x90 && v > 0) {
            if (!open.has(key)) open.set(key, []);
            open.get(key).push(tick);
          } else if (open.has(key) && open.get(key).length) {
            notes.push({ t0: open.get(key).shift(), t1: tick, midi: n, ch });
          }
        } else if (type === 0xa0 || type === 0xb0 || type === 0xe0) p += 2;
        else if (type === 0xc0 || type === 0xd0) p += 1;
        else p++; // unknown, skip
      }
      p = end;
      tracks.push({ name: name.trim(), notes });
    }

    tempos.sort((a, b) => a.tick - b.tick);
    const segs = [{ tick: 0, us: 500000, sec: 0 }];
    for (const t of tempos) {
      const last = segs[segs.length - 1];
      const sec = last.sec + ((t.tick - last.tick) * last.us) / 1e6 / div;
      if (t.tick === last.tick) last.us = t.us; else segs.push({ tick: t.tick, us: t.us, sec });
    }
    const toSec = (tick) => {
      let s = segs[0];
      for (const g of segs) if (g.tick <= tick) s = g; else break;
      return s.sec + ((tick - s.tick) * s.us) / 1e6 / div;
    };

    return tracks
      .map((tr, i) => ({
        name: tr.name || `Track ${i + 1}`,
        drums: tr.notes.length > 0 && tr.notes.every((n) => n.ch === 9),
        notes: tr.notes.map((n) => {
          const t = toSec(n.t0);
          return { t, d: Math.max(0.05, toSec(n.t1) - t), midi: n.midi };
        }).sort((a, b) => a.t - b.t),
      }))
      .filter((t) => t.notes.length > 0);
  }

  // Reduce polyphony to a single melody line (highest note wins)
  function monophonic(notes) {
    const s = notes.slice().sort((a, b) => a.t - b.t || b.midi - a.midi);
    const out = [];
    for (const n of s) {
      const last = out[out.length - 1];
      if (last && last.t + last.d > n.t + 0.01) {
        if (n.t - last.t < 0.04) {
          if (n.midi > last.midi) out[out.length - 1] = { ...n };
          continue;
        }
        last.d = n.t - last.t;
        if (last.d < 0.05) out.pop();
      }
      out.push({ ...n });
    }
    return out;
  }

  // Text notation: "C4 D4 E4:2 R:1 G4:0.5" — number after ':' is beats (default 1)
  function parseText(text, bpm = 90) {
    const beat = 60 / bpm;
    const notes = [];
    let t = 0;
    const toks = text.split(/[\s,|]+/).filter(Boolean);
    for (const tok of toks) {
      const r = /^([A-Ga-g][#b]?\d|[Rr_])(?:[:/*](\d*\.?\d+))?$/.exec(tok);
      if (!r) throw new Error(`Couldn't read "${tok}". Use notes like C4, F#3:2, Bb4:0.5 or R:1 for a rest.`);
      const beats = r[2] ? parseFloat(r[2]) : 1;
      if (/^[Rr_]$/.test(r[1])) { t += beats * beat; continue; }
      notes.push({ t, d: beats * beat * 0.94, midi: Pitch.parseNote(r[1]) });
      t += beats * beat;
    }
    if (!notes.length) throw new Error('No notes found.');
    return notes;
  }

  function range(notes) {
    let lo = Infinity, hi = -Infinity;
    for (const n of notes) { lo = Math.min(lo, n.midi); hi = Math.max(hi, n.midi); }
    return [lo, hi];
  }

  // Best transposition to fit song into user's range. If octavesOnly, keep it a multiple of 12.
  function fitShift(notes, profile, octavesOnly) {
    if (!profile || !notes.length) return 0;
    // weight by duration so long notes matter more
    const pts = notes.map((n) => [n.midi, n.d]);
    const total = notes.reduce((a, n) => a + n.d, 0);
    let best = 0, bestCost = Infinity;
    for (let s = -24; s <= 24; s++) {
      if (octavesOnly && s % 12 !== 0) continue;
      let cost = 0;
      for (const [m, d] of pts) {
        const v = m + s;
        if (v < profile.low) cost += (profile.low - v) * 3 * d;
        else if (v > profile.high) cost += (v - profile.high) * 3 * d;
        else if (v < profile.low + 2 || v > profile.high - 2) cost += 0.5 * d;
      }
      cost += Math.abs(s) * 0.01;
      if (s % 12 !== 0) cost += 0.2 * total; // prefer keeping the original key
      if (cost < bestCost) { bestCost = cost; best = s; }
    }
    return best;
  }

  return { parseMidi, monophonic, parseText, range, fitShift };
})();
