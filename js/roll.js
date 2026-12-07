// FL-Studio-style scrolling piano roll with live voice trail
const Roll = (() => {
  const KW = 58; // keyboard strip width

  // st: {notes, pos, pps, lo, hi, trail, profile, stats, curIdx, voice, voiceT}
  function draw(cv, st) {
    const dpr = window.devicePixelRatio || 1;
    const W = cv.clientWidth, H = cv.clientHeight;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    const g = cv.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);

    const { notes, pos, pps, lo, hi, trail, profile, stats, curIdx } = st;
    const rows = hi - lo + 1;
    const rh = H / rows;
    const yTop = (m) => H - (m - lo + 1) * rh;
    const yC = (m) => H - (m - lo + 0.5) * rh;
    const PX = KW + (W - KW) * 0.28;               // playhead x
    const xOf = (t) => PX + (t - pos) * pps;

    // background rows
    g.fillStyle = '#0a0c11'; g.fillRect(0, 0, W, H);
    for (let m = lo; m <= hi; m++) {
      const out = profile && (m < profile.low || m > profile.high);
      g.fillStyle = Pitch.isBlack(m) ? (out ? '#160e13' : '#0e1118') : (out ? '#1d1218' : '#131722');
      g.fillRect(KW, yTop(m), W - KW, rh);
      g.fillStyle = Pitch.pc(m) === 0 ? '#2a3045' : '#181c28';
      g.fillRect(KW, yTop(m) + rh - 1, W - KW, 1);
    }
    // natural pitch row
    if (profile && profile.speak >= lo && profile.speak <= hi) {
      g.fillStyle = 'rgba(255,255,255,.06)';
      g.fillRect(KW, yTop(profile.speak), W - KW, rh);
      g.fillStyle = 'rgba(255,255,255,.35)';
      g.font = '10px system-ui';
      g.fillText('your natural pitch', KW + 6, yTop(profile.speak) + Math.min(rh - 3, 11));
    }
    // time grid (every second)
    g.font = '10px system-ui';
    const t0 = Math.floor(pos - (PX - KW) / pps), t1 = Math.ceil(pos + (W - PX) / pps);
    for (let t = Math.max(0, t0); t <= t1; t++) {
      const x = xOf(t);
      if (x < KW) continue;
      g.fillStyle = t % 5 === 0 ? '#262c3e' : '#171b27';
      g.fillRect(x, 0, 1, H);
      if (t % 5 === 0) { g.fillStyle = '#4a5068'; g.fillText(fmtTime(t), x + 3, 11); }
    }

    // notes
    const rad = Math.min(5, rh / 3);
    g.font = `${Math.max(9, Math.min(12, rh * 0.6))}px system-ui`;
    for (let i = 0; i < notes.length; i++) {
      const n = notes[i];
      const x = xOf(n.t), w = Math.max(3, n.d * pps);
      if (x + w < KW || x > W) continue;
      if (n.midi < lo || n.midi > hi) continue;
      const y = yTop(n.midi) + 1, h = rh - 2;
      let fill = '#4fd1c5', stroke = '#9af3ea';
      const s = stats[i];
      if (n.t + n.d < pos && s && s.frames > 3) {
        const r = s.hits / s.frames;
        fill = r > 0.6 ? '#1fbf7f' : r > 0.3 ? '#d9a23a' : '#c2415b'; stroke = 'transparent';
      } else if (i === curIdx) {
        fill = '#8b6cff'; stroke = '#d4c8ff';
      } else if (n.t + n.d < pos) {
        fill = '#3a4058'; stroke = 'transparent';
      }
      g.fillStyle = fill;
      roundRect(g, Math.max(KW, x), y, w - (Math.max(KW, x) - x), h, rad);
      g.fill();
      if (stroke !== 'transparent') { g.strokeStyle = stroke; g.lineWidth = 1; g.stroke(); }
      if (w > 26 && h > 9 && x > KW) {
        g.fillStyle = 'rgba(0,0,0,.65)';
        g.fillText(Pitch.midiName(n.midi), x + 4, y + h / 2 + 4);
      }
    }

    // voice trail
    g.lineWidth = 3; g.lineCap = 'round'; g.lineJoin = 'round';
    let prev = null;
    for (const p of trail) {
      if (p.m == null) { prev = null; continue; }
      if (prev && p.t - prev.t < 0.15 && Math.abs(p.m - prev.m) < 2) {
        const x0 = xOf(prev.t), x1 = xOf(p.t);
        if (x1 >= KW) {
          g.strokeStyle = p.ok === true ? '#2ee59d' : p.ok === false ? '#ffb347' : '#e8eaf0';
          g.beginPath(); g.moveTo(Math.max(KW, x0), yC(clamp(prev.m, lo - 0.5, hi + 0.5)));
          g.lineTo(x1, yC(clamp(p.m, lo - 0.5, hi + 0.5))); g.stroke();
        }
      }
      prev = p;
    }
    // current voice dot
    if (st.voice != null) {
      const vx = xOf(st.voiceT), vy = yC(clamp(st.voice, lo - 0.5, hi + 0.5));
      g.fillStyle = '#fff';
      g.beginPath(); g.arc(vx, vy, 6, 0, Math.PI * 2); g.fill();
      g.strokeStyle = st.voiceOk ? '#2ee59d' : '#ffb347'; g.lineWidth = 3; g.stroke();
    }

    // playhead
    g.fillStyle = 'rgba(255,255,255,.85)'; g.fillRect(PX - 1, 0, 2, H);
    g.fillStyle = 'rgba(139,108,255,.08)'; g.fillRect(PX - 1, 0, (W - PX), H);

    // keyboard strip
    for (let m = lo; m <= hi; m++) {
      const black = Pitch.isBlack(m);
      const isCur = curIdx >= 0 && notes[curIdx] && notes[curIdx].midi === m;
      g.fillStyle = isCur ? '#8b6cff' : black ? '#1c1f29' : '#dfe2ea';
      g.fillRect(0, yTop(m), black ? KW * 0.65 : KW, rh - (black ? 0 : 1));
      if (!black || isCur) {
        if (Pitch.pc(m) === 0 || isCur || rh >= 14) {
          g.fillStyle = isCur ? '#fff' : black ? '#aaa' : '#333';
          g.font = `${Pitch.pc(m) === 0 ? 'bold ' : ''}${Math.max(8, Math.min(11, rh * 0.7))}px system-ui`;
          g.fillText(Pitch.midiName(m), KW - 30, yC(m) + 4);
        }
      }
    }
    // your scale: small dot on the keyboard strip
    if (profile) {
      const scalePcs = Profile.MAJOR.map((i) => (profile.tonic + i) % 12);
      for (let m = lo; m <= hi; m++) {
        if (!scalePcs.includes(Pitch.pc(m))) continue;
        g.fillStyle = '#8b6cff';
        g.beginPath(); g.arc(7, yC(m), Math.min(3.5, rh / 4), 0, Math.PI * 2); g.fill();
      }
      if (profile.speak >= lo && profile.speak <= hi) {
        g.fillStyle = '#4fd1c5'; g.fillRect(KW - 3, yTop(profile.speak), 3, rh);
      }
    }
    g.fillStyle = '#272c3c'; g.fillRect(KW, 0, 1, H);
  }

  function roundRect(g, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    g.beginPath();
    g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }

  return { draw };
})();
