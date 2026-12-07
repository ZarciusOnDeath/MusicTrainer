// Tuner & Hold view: gauge, hold timer, steadiness, coaching tips, pitch history
const TunerView = (() => {
  const IN_TUNE = 15;            // cents
  const RING = 2 * Math.PI * 52; // ring circumference
  let target = null;             // midi or null (auto: nearest note)
  let goal = 5;
  let holdStart = null, outSince = null, lastVoice = 0, best = 0, celebrated = false;
  let shownCents = 0;
  const hist = [];               // {t, m}
  const centsWin = [];           // {t, c} last ~1.2s while voiced

  // ---- gauge drawing ----
  const CX = 150, CY = 160, R = 128;
  const pt = (deg, r) => [CX + r * Math.sin((deg * Math.PI) / 180), CY - r * Math.cos((deg * Math.PI) / 180)];
  const c2d = (c) => clamp(c, -50, 50) * 1.8;
  function arc(c0, c1, color, w = 14) {
    const [x0, y0] = pt(c2d(c0), R), [x1, y1] = pt(c2d(c1), R);
    return `<path d="M${x0},${y0} A${R},${R} 0 0 1 ${x1},${y1}" stroke="${color}" stroke-width="${w}" fill="none"/>`;
  }
  function buildGauge() {
    let s = '';
    s += arc(-50, -30, '#ff5c7a55') + arc(30, 50, '#ff5c7a55');
    s += arc(-30, -15, '#ffc85766') + arc(15, 30, '#ffc85766');
    s += arc(-15, 15, '#2ee59d88') + arc(-5, 5, '#2ee59d', 18);
    for (let c = -50; c <= 50; c += 5) {
      const big = c % 25 === 0;
      const [x0, y0] = pt(c2d(c), R - 14), [x1, y1] = pt(c2d(c), R - (big ? 28 : 20));
      s += `<line x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}" stroke="#8c92a6" stroke-width="${big ? 2 : 1}"/>`;
    }
    const lab = (c, t) => { const [x, y] = pt(c2d(c), R - 40); return `<text x="${x}" y="${y + 4}" fill="#8c92a6" font-size="11" text-anchor="middle">${t}</text>`; };
    s += lab(-50, '-50') + lab(-25, '-25') + lab(0, '0') + lab(25, '+25') + lab(50, '+50');
    s += `<text x="22" y="172" fill="#6cb6ff" font-size="12">♭ flat</text><text x="278" y="172" fill="#ffc857" font-size="12" text-anchor="end">sharp ♯</text>`;
    s += `<g id="needle"><line x1="${CX}" y1="${CY}" x2="${CX}" y2="${CY - R + 8}" stroke="#fff" stroke-width="3" stroke-linecap="round"/></g>`;
    s += `<circle cx="${CX}" cy="${CY}" r="8" fill="#fff"/>`;
    $('#gauge').innerHTML = s;
  }

  function fillTargets() {
    const p = App.profile;
    const sel = $('#tn-target');
    let s = `<option value="auto">Auto (nearest note)</option>`;
    for (let m = 36; m <= 84; m++) {
      const inR = p && m >= p.low && m <= p.high;
      s += `<option value="${m}">${Pitch.midiName(m)}${inR ? '  ★' : ''}</option>`;
    }
    sel.innerHTML = s;
    sel.value = target == null ? 'auto' : String(target);
  }

  function init() {
    buildGauge();
    fillTargets();
    $('#tn-ring').style.strokeDasharray = RING;
    $('#tn-target').addEventListener('change', (e) => setTarget(e.target.value === 'auto' ? null : +e.target.value));
    $('#tn-prev').addEventListener('click', () => step(-1));
    $('#tn-next').addEventListener('click', () => step(1));
    $('#tn-play').addEventListener('click', () => { if (target != null) AudioEngine.playTone(target, 1.6); else toast('Choose a target note first.'); });
    $('#tn-goal').addEventListener('change', (e) => { goal = +e.target.value; resetHold(); });
    window.addEventListener('resize', () => App.view === 'tuner' && drawHistory(performance.now()));
  }

  function step(d) {
    const base = target ?? (App.profile ? App.profile.tonic : 57);
    setTarget(clamp(base + d, 36, 84));
    AudioEngine.playTone(target, 1);
  }

  function setGoal(g) {
    const sel = $('#tn-goal');
    if (![...sel.options].some((o) => +o.value === g)) {
      sel.append(el('option', { value: g }, `${g} s`));
      [...sel.options].sort((a, b) => a.value - b.value).forEach((o) => sel.append(o));
    }
    sel.value = String(g);
    goal = g;
    resetHold();
  }

  function setTarget(m) {
    target = m;
    if ($('#tn-target').options.length) $('#tn-target').value = m == null ? 'auto' : String(m);
    best = 0; resetHold();
    $('#tn-best').textContent = 'best 0.0 s';
    const p = App.profile;
    let lab = 'Sing any note';
    if (m != null) {
      const reg = Profile.register(p, m);
      const regTxt = { chest: 'chest voice', mix: 'mixed voice', head: 'head voice', outside: 'outside your comfortable range' }[reg] || '';
      lab = `Target: <b>${Pitch.midiName(m)}</b> (${Pitch.solfege(m)}, ${Pitch.midiToFreq(m).toFixed(1)} Hz)${regTxt ? ' · ' + regTxt : ''}`;
    }
    $('#tn-target-label').innerHTML = lab;
  }

  function resetHold() { holdStart = null; outSince = null; celebrated = false; setRing(0); }

  function setRing(sec) {
    const f = clamp(sec / goal, 0, 1);
    const r = $('#tn-ring');
    r.style.strokeDashoffset = RING * (1 - f);
    r.classList.toggle('done', f >= 1);
    $('#tn-held').textContent = sec.toFixed(1);
  }

  async function enter() {
    fillTargets();
    if (target == null && App.profile) setTarget(App.profile.tonic); else setTarget(target);
    await App.ensureMic();
  }

  function tip(text, cls = '') {
    const t = $('#tn-tip');
    if (t.textContent !== text) t.textContent = text;
    t.className = `tip ${cls}`;
  }

  function frame(p, now) {
    if (App.view !== 'tuner') return;
    hist.push({ t: now, m: p ? p.midi : null });
    while (hist.length && now - hist[0].t > 8000) hist.shift();
    while (centsWin.length && now - centsWin[0].t > 1200) centsWin.shift();

    const noteEl = $('#tn-note'), dir = $('#tn-direction');
    if (!p || p.midi == null) {
      if (now - lastVoice > 350) {
        if (holdStart != null && (now - holdStart) / 1000 > 0.5) best = Math.max(best, (now - holdStart) / 1000);
        holdStart = null; setRing(0);
        noteEl.textContent = '–'; noteEl.className = 'note-big';
        $('#tn-freq').textContent = '— Hz'; $('#tn-cents').textContent = '±0 cents';
        dir.textContent = ''; dir.className = 'direction';
        shownCents *= 0.85;
        tip(AudioEngine.micOn
          ? (target != null ? `Press "Hear it", then sing an "ah" on ${Pitch.midiName(target)}. Take a low breath first.` : 'Sing an "ah" on any comfortable note.')
          : 'Turn on the mic (top right) and sing an "ah".');
      }
      $('#needle').setAttribute('transform', `rotate(${c2d(shownCents)} ${CX} ${CY})`);
      drawHistory(now);
      return;
    }
    lastVoice = now;
    const nearest = Math.round(p.midi);
    const tgt = target ?? nearest;
    const diff = p.midi - tgt;          // semitones from target
    const cents = diff * 100;
    const centsNearest = (p.midi - nearest) * 100;

    shownCents += (clamp(cents, -55, 55) - shownCents) * 0.35;
    $('#needle').setAttribute('transform', `rotate(${c2d(shownCents)} ${CX} ${CY})`);

    const abs = Math.abs(cents);
    noteEl.textContent = Pitch.midiName(nearest);
    noteEl.className = `note-big ${abs <= IN_TUNE ? 'good' : abs <= 35 ? 'ok' : 'bad'}`;
    $('#tn-freq').textContent = `${p.freq.toFixed(1)} Hz`;
    $('#tn-cents').textContent = `${centsNearest >= 0 ? '+' : ''}${centsNearest.toFixed(0)} cents`;

    // direction
    if (abs <= IN_TUNE) { dir.textContent = '✓ Hold it right there'; dir.className = 'direction good'; }
    else if (Math.abs(diff) >= 0.5) {
      const n = Math.round(Math.abs(diff));
      dir.textContent = diff < 0 ? `▲ Go up ${n} semitone${n > 1 ? 's' : ''}` : `▼ Go down ${n} semitone${n > 1 ? 's' : ''}`;
      dir.className = `direction ${diff < 0 ? 'up' : 'down'}`;
    } else {
      dir.textContent = diff < 0 ? '▲ A little higher' : '▼ A little lower';
      dir.className = `direction ${diff < 0 ? 'up' : 'down'}`;
    }

    // hold timer (tolerate brief wobbles)
    const inTune = abs <= IN_TUNE;
    if (inTune) {
      outSince = null;
      if (holdStart == null) holdStart = now;
    } else if (holdStart != null) {
      if (outSince == null) outSince = now;
      if (now - outSince > 250) {
        best = Math.max(best, (outSince - holdStart) / 1000);
        holdStart = null; celebrated = false;
      }
    }
    const held = holdStart != null ? (now - holdStart) / 1000 : 0;
    setRing(held);
    if (held > best) best = held;
    $('#tn-best').textContent = `best ${best.toFixed(1)} s`;
    if (held >= goal && !celebrated) {
      celebrated = true;
      Coach.onHoldGoal(tgt, held);
      toast(`🎉 You held ${Pitch.midiName(tgt)} for ${goal} seconds!`, 'ok');
    }

    if (target != null) Users.noteStat(target, inTune);

    // steadiness & accuracy
    centsWin.push({ t: now, c: cents });
    const cs = centsWin.map((x) => x.c);
    const mean = cs.reduce((a, b) => a + b, 0) / cs.length;
    const sd = Math.sqrt(cs.reduce((a, b) => a + (b - mean) ** 2, 0) / cs.length);
    const steady = clamp(100 - sd * 3, 0, 100);
    const acc = clamp(100 - Math.abs(mean) * 1.4, 0, 100);
    $('#tn-steady').style.width = `${steady}%`; $('#tn-steady-v').textContent = `${steady.toFixed(0)}%`;
    $('#tn-acc').style.width = `${acc}%`; $('#tn-acc-v').textContent = `${acc.toFixed(0)}%`;

    // coaching
    const reg = Profile.register(App.profile, tgt);
    if (Math.abs(diff) >= 1) {
      tip(`You're singing ${Pitch.midiName(nearest)}. Slide ${diff < 0 ? 'up' : 'down'} toward ${Pitch.midiName(tgt)}. Press "Hear it" and hum it first if that helps.`, 'warn');
    } else if (sd > 14 && cs.length > 20) {
      tip('Your pitch is wavering. Keep the air flowing slowly and evenly from your belly, and keep your jaw loose. Don\'t push.', 'warn');
    } else if (mean < -IN_TUNE) {
      tip(reg === 'head' || reg === 'mix'
        ? 'A little flat. Lift your eyebrows and soft palate (like starting a yawn) and add a bit more breath support.'
        : 'A little flat. Add breath support from your belly and think of the note as slightly higher.', 'warn');
    } else if (mean > IN_TUNE) {
      tip('A little sharp. Relax your throat and jaw and ease off the pressure. Let the note settle down.', 'warn');
    } else if (held >= goal) {
      tip('Excellent, steady and in tune! Try a longer goal, or move to the next note with ▲.', 'good');
    } else {
      tip('Locked in. Keep the vowel the same and the air steady. Stay relaxed.', 'good');
    }
    drawHistory(now);
  }

  function drawHistory(now) {
    const cv = $('#tn-history');
    const dpr = window.devicePixelRatio || 1;
    const W = cv.clientWidth, H = cv.clientHeight;
    if (cv.width !== W * dpr) { cv.width = W * dpr; cv.height = H * dpr; }
    const g = cv.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    // center on target or recent average
    let center = target;
    if (center == null) {
      const v = hist.filter((h) => h.m != null);
      center = v.length ? Math.round(v[v.length - 1].m) : 60;
    }
    const span = 3; // semitones each side
    const y = (m) => H / 2 - ((m - center) / span) * (H / 2 - 10);
    // grid
    g.font = '11px system-ui';
    for (let s = -span; s <= span; s++) {
      const yy = y(center + s);
      g.strokeStyle = s === 0 ? '#3d4560' : '#1f2433';
      g.lineWidth = 1;
      g.beginPath(); g.moveTo(44, yy); g.lineTo(W, yy); g.stroke();
      g.fillStyle = s === 0 ? '#e8eaf0' : '#6b7186';
      g.fillText(Pitch.midiName(center + s), 6, yy + 4);
    }
    g.fillStyle = 'rgba(46,229,157,.12)';
    g.fillRect(44, y(center + 0.15), W - 44, y(center - 0.15) - y(center + 0.15));
    // trace
    const x = (t) => 44 + (W - 44) * (1 - (now - t) / 8000);
    g.lineWidth = 3; g.lineJoin = 'round'; g.lineCap = 'round';
    let prev = null;
    for (const h of hist) {
      if (h.m == null) { prev = null; continue; }
      const c = Math.abs(h.m - center) * 100;
      if (prev) {
        g.strokeStyle = c <= IN_TUNE ? '#2ee59d' : c <= 35 ? '#ffc857' : '#ff5c7a';
        g.beginPath(); g.moveTo(x(prev.t), y(clamp(prev.m, center - span - 1, center + span + 1)));
        g.lineTo(x(h.t), y(clamp(h.m, center - span - 1, center + span + 1))); g.stroke();
      }
      prev = h;
    }
  }

  function onProfile() { fillTargets(); }

  return { init, enter, frame, setTarget, setGoal, onProfile };
})();
