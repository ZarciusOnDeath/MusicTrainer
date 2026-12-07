// Practice view: plays backing + guide melody, scrolls the piano roll, scores your singing
const PracticeView = (() => {
  let song = null, buffer = null, notes = [];
  let shift = 0, speed = 1, pps = 130, latency = 0.12, octTol = true, useBacking = true, useGuide = true;
  let lo = 48, hi = 72;
  // player
  let playing = false, startCtx = 0, startPos = 0, master = null, bgGain = null, guideGain = null, nodes = [];
  // scoring
  let trail = [], stats = [], tot = { frames: 0, voiced: 0, hits: 0, centsSum: 0, centsN: 0 };
  const bufCache = new Map();

  function init() {
    $('#pr-back').addEventListener('click', () => App.show('songs'));
    $('#pr-play').addEventListener('click', toggle);
    $('#pr-restart').addEventListener('click', () => { seek(0); resetScore(); });
    $('#pr-seek').addEventListener('input', (e) => { seek(+e.target.value); });
    $('#pr-tdown').addEventListener('click', () => setShift(shift - 1));
    $('#pr-tup').addEventListener('click', () => setShift(shift + 1));
    $('#pr-fit').addEventListener('click', () => {
      if (!App.profile) { toast('Set up your voice profile first (tab 1).'); return; }
      setShift(MelodyIO.fitShift(song.notes, App.profile, !!buffer));
      toast(shift === 0 ? 'This song already sits well in your range.' : `Moved the melody ${shift > 0 ? 'up' : 'down'} ${Math.abs(shift)} semitones to fit your voice.`, 'ok');
    });
    $('#pr-backing').addEventListener('change', (e) => { useBacking = e.target.checked; if (bgGain) bgGain.gain.value = useBacking ? 1 : 0; });
    $('#pr-guide').addEventListener('change', (e) => { useGuide = e.target.checked; if (guideGain) guideGain.gain.value = useGuide ? 1 : 0; });
    $('#pr-oct').addEventListener('change', (e) => { octTol = e.target.checked; });
    $('#pr-speed').addEventListener('change', (e) => { speed = +e.target.value; restartIfPlaying(); });
    $('#pr-zoom').addEventListener('change', (e) => { pps = +e.target.value; });
    $('#pr-sync').addEventListener('input', (e) => {
      song.offset = +e.target.value;
      $('#pr-sync-v').textContent = `${Math.round(song.offset * 1000)} ms`;
      rebuildNotes(); restartIfPlaying();
    });
    $('#pr-sync').addEventListener('change', () => SongsView.update(song));
    const savedLat = localStorage.getItem('voicecoach_latency');
    if (savedLat != null) latency = +savedLat;
    $('#pr-lat').value = latency;
    $('#pr-lat-v').textContent = `${Math.round(latency * 1000)} ms`;
    $('#pr-lat').addEventListener('input', (e) => {
      latency = +e.target.value;
      $('#pr-lat-v').textContent = `${Math.round(latency * 1000)} ms`;
      localStorage.setItem('voicecoach_latency', latency);
    });
    document.addEventListener('keydown', (e) => {
      if (App.view !== 'practice' || /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName) && document.activeElement.type !== 'range') return;
      if (e.code === 'Space') { e.preventDefault(); toggle(); }
    });
  }

  async function open(s) {
    stop();
    song = s;
    buffer = null;
    App.show('practice');
    $('#pr-title').textContent = s.name;
    $('#pr-note').textContent = '';
    if (s.audio) {
      $('#pr-note').textContent = 'Loading audio…';
      try {
        if (!bufCache.has(s.id)) bufCache.set(s.id, await AudioEngine.getCtx().decodeAudioData(await s.audio.arrayBuffer()));
        buffer = bufCache.get(s.id);
      } catch (e) {
        toast('Could not decode this audio file.', 'error');
      }
    }
    const hasAudio = !!buffer;
    $('#pr-backing').closest('label').classList.toggle('hidden', !hasAudio);
    $('#pr-sync-ctl').classList.toggle('hidden', !hasAudio);
    $('#pr-speed').disabled = hasAudio;
    $('#pr-speed').title = hasAudio ? 'Speed changes are only for songs without a backing track (it would change the pitch).' : '';
    if (hasAudio) { speed = 1; $('#pr-speed').value = '1'; }
    $('#pr-guide').checked = useGuide = !hasAudio || s.source !== 'extract';
    $('#pr-sync').value = s.offset || 0;
    $('#pr-sync-v').textContent = `${Math.round((s.offset || 0) * 1000)} ms`;
    // each profile remembers its own key for each song
    const mem = Users.songStat(s.id).shift;
    shift = mem != null ? mem : App.profile && !s.noFit ? MelodyIO.fitShift(s.notes, App.profile, hasAudio) : 0;
    rebuildNotes();
    seek(0);
    resetScore();
    noteText();
    $('#roll-hint').textContent = AudioEngine.micOn ? 'Space = play / pause' : 'Turn on the mic to see your voice on the roll';
    App.ensureMic().then((ok) => ok && ($('#roll-hint').textContent = 'Space = play / pause · headphones recommended'));
  }

  function noteText() {
    const parts = [];
    if (buffer && shift % 12 !== 0) parts.push('⚠ The backing track can\'t change key, so a non-octave shift will clash with it. Use octave shifts (±12) with audio.');
    if (buffer && song.source === 'extract') parts.push('Melody was auto-detected from the audio and may contain mistakes. Use "Melody sync" if it looks early or late.');
    if (App.profile && !song.noFit) {
      const [a, b] = MelodyIO.range(notes);
      const out = notes.filter((n) => n.midi < App.profile.low || n.midi > App.profile.high).length;
      parts.push(out ? `${out} note${out > 1 ? 's are' : ' is'} outside your comfortable range (shaded red). Try "Fit my voice".` : `Melody ${Pitch.midiName(a)}–${Pitch.midiName(b)} sits inside your range.`);
    }
    $('#pr-note').textContent = parts.join(' ');
  }

  function rebuildNotes() {
    const off = buffer ? song.offset || 0 : 0;
    notes = song.notes.map((n) => ({ t: n.t + off, d: n.d, midi: n.midi + shift })).sort((a, b) => a.t - b.t);
    const [a, b] = MelodyIO.range(notes);
    lo = a - 2; hi = b + 2;
    while (hi - lo < 14) { lo--; hi++; }
    $('#pr-trans').textContent = shift > 0 ? `+${shift}` : String(shift);
    stats = notes.map(() => ({ frames: 0, hits: 0 }));
    $('#pr-seek').max = duration().toFixed(2);
  }

  function setShift(s) {
    shift = clamp(s, -24, 24);
    Users.songStat(song.id).shift = shift;
    Users.touch();
    rebuildNotes(); noteText(); resetScore(); restartIfPlaying();
  }

  function duration() {
    const last = notes.length ? notes[notes.length - 1] : null;
    return Math.max(buffer ? buffer.duration : 0, last ? last.t + last.d : 0) + 0.8;
  }

  function position() {
    if (!playing) return startPos;
    return startPos + (AudioEngine.getCtx().currentTime - startCtx) * speed;
  }

  function play() {
    const c = AudioEngine.getCtx();
    if (startPos >= duration() - 0.3) { startPos = 0; resetScore(); }
    master = c.createGain(); master.connect(c.destination);
    bgGain = c.createGain(); bgGain.gain.value = useBacking ? 1 : 0; bgGain.connect(master);
    guideGain = c.createGain(); guideGain.gain.value = useGuide ? 1 : 0; guideGain.connect(master);
    startCtx = c.currentTime + 0.08;
    nodes = [];
    if (buffer) {
      const src = c.createBufferSource();
      src.buffer = buffer; src.connect(bgGain);
      if (startPos < buffer.duration) src.start(startCtx, startPos);
      nodes.push(src);
    }
    const guideVol = buffer ? 0.16 : 0.24;
    for (const n of notes) {
      if (n.t + n.d <= startPos) continue;
      const begin = Math.max(n.t, startPos);
      const when = startCtx + (begin - startPos) / speed;
      const d = (n.t + n.d - begin) / speed;
      if (d < 0.03) continue;
      nodes.push(...AudioEngine.scheduleNote(n.midi, when, d, guideGain, guideVol));
    }
    // trim trail after the seek point
    trail = trail.filter((p) => p.t < startPos);
    playing = true;
    $('#pr-play').textContent = '❚❚ Pause';
  }

  function stop() {
    if (!playing) return;
    startPos = position();
    playing = false;
    nodes.forEach((n) => { try { n.stop(); } catch {} });
    nodes = [];
    if (master) { master.disconnect(); master = null; }
    $('#pr-play').textContent = '▶ Play';
  }

  function toggle() { playing ? stop() : play(); }
  function restartIfPlaying() { if (playing) { stop(); play(); } }

  function seek(t) {
    const was = playing;
    stop();
    startPos = clamp(t, 0, duration());
    if (was) play();
  }

  function resetScore() {
    trail = [];
    stats = notes.map(() => ({ frames: 0, hits: 0 }));
    tot = { frames: 0, voiced: 0, hits: 0, centsSum: 0, centsN: 0 };
    $('#pr-score').textContent = '–';
  }

  function noteIdxAt(t) {
    let a = 0, b = notes.length - 1, r = -1;
    while (a <= b) { const m = (a + b) >> 1; if (notes[m].t <= t) { r = m; a = m + 1; } else b = m - 1; }
    return r >= 0 && t < notes[r].t + notes[r].d ? r : -1;
  }
  function nextIdx(t) { return notes.findIndex((n) => n.t > t); }

  function frame(p, now) {
    if (!song) return;
    const pos = position();
    const dur = duration();
    if (playing && pos >= dur) { stop(); startPos = dur; showResults(); }

    const voiceT = pos - latency * speed;
    const ti = noteIdxAt(voiceT);
    let m = p && p.midi != null ? p.midi : null;
    // fold to target octave when "any octave counts"
    const ref = ti >= 0 ? notes[ti].midi : null;
    if (m != null && octTol && ref != null) m = m - 12 * Math.round((m - ref) / 12);
    let ok = null;
    if (ti >= 0 && m != null) ok = Math.abs(m - notes[ti].midi) < 0.5;

    if (playing) {
      trail.push({ t: voiceT, m, ok });
      while (trail.length && trail[0].t < pos - 25) trail.shift();
      if (ti >= 0) {
        stats[ti].frames++; tot.frames++;
        if (m != null) {
          tot.voiced++;
          const diff = m - notes[ti].midi;
          if (Math.abs(diff) < 0.5) { stats[ti].hits++; tot.hits++; }
          Users.noteStat(notes[ti].midi, Math.abs(diff) < 0.5);
          if (Math.abs(diff) < 1.5) { tot.centsSum += diff * 100; tot.centsN++; }
        }
      }
      if (tot.frames > 10) $('#pr-score').textContent = `${Math.round((tot.hits / tot.frames) * 100)}%`;
    }

    // HUD
    const ci = noteIdxAt(pos);
    const ni = ci >= 0 ? ci : nextIdx(pos);
    $('#pr-target').textContent = ni >= 0 ? Pitch.midiName(notes[ni].midi) : '–';
    $('#pr-target').parentElement.querySelector('label').textContent = ci >= 0 ? 'Sing' : 'Next';
    $('#pr-you').textContent = p && p.midi != null ? Pitch.midiName(p.midi) : '–';
    const arrow = $('#pr-arrow');
    if (ti >= 0 && m != null) {
      const diff = m - notes[ti].midi;
      if (Math.abs(diff) < 0.3) { arrow.textContent = '✓ On pitch'; arrow.className = 'hud-box arrow good'; }
      else if (diff < 0) { arrow.textContent = diff < -1 ? '▲▲ Go higher' : '▲ Slightly higher'; arrow.className = 'hud-box arrow up'; }
      else { arrow.textContent = diff > 1 ? '▼▼ Go lower' : '▼ Slightly lower'; arrow.className = 'hud-box arrow down'; }
    } else { arrow.textContent = playing ? (ti >= 0 ? 'Sing!' : '…') : 'Paused'; arrow.className = 'hud-box arrow'; }

    $('#pr-time').textContent = `${fmtTime(pos)} / ${fmtTime(dur)}`;
    if (document.activeElement !== $('#pr-seek')) $('#pr-seek').value = pos;

    Roll.draw($('#roll'), {
      notes, pos, pps, lo, hi, trail, stats, curIdx: ci,
      profile: App.profile,
      voice: m, voiceT, voiceOk: ok,
    });
  }

  function showResults() {
    if (tot.frames < 20) return;
    const score = Math.round((tot.hits / tot.frames) * 100);
    const counted = stats.filter((s) => s.frames > 5);
    const good = counted.filter((s) => s.hits / s.frames > 0.5).length;
    const avg = tot.centsN ? tot.centsSum / tot.centsN : 0;
    const voicedPct = Math.round((tot.voiced / tot.frames) * 100);
    let tend = tot.centsN > 30 ? 'Your pitch was well centred overall. Nice!' : 'You were mostly far from the target notes. Try "Fit my voice", turn on the guide melody, and hum along first.';
    if (avg < -15) tend = `You tended to sing a little <b>flat</b> (${Math.round(avg)} cents). Add breath support and think "up" on long notes.`;
    else if (avg > 15) tend = `You tended to sing a little <b>sharp</b> (+${Math.round(avg)} cents). Relax your jaw and throat, and don't push.`;
    const st = Users.songStat(song.id);
    const newBest = st.best == null || score > st.best;
    st.last = score; st.plays++; if (newBest) st.best = score;
    Users.persist();
    const inSession = Coach.onSongResult(song.id, score);
    const msg = score >= 80 ? 'Fantastic!' : score >= 60 ? 'Great job!' : score >= 35 ? 'Good progress!' : 'Keep practising!';
    $('#modal-card').innerHTML = `
      <h2>${msg}</h2>
      <div class="big-score">${score}%</div>
      <p class="muted">time on pitch${newBest && st.plays > 1 ? ' · <b style="color:var(--accent2)">new personal best!</b>' : st.plays > 1 ? ` · best ${st.best}%` : ''}</p>
      <p><b>${good}</b> of ${counted.length} notes hit · you were singing ${voicedPct}% of the time</p>
      <p>${tend}</p>
      ${voicedPct < 50 ? '<p class="muted small">Tip: sing through every note, even quietly. Silence counts as a miss.</p>' : ''}
      <div class="row" style="justify-content:center;margin-top:14px">
        ${inSession ? '<button class="btn primary" id="rs-next">Next step →</button>' : ''}
        <button class="btn ${inSession ? '' : 'primary'}" id="rs-again">⟲ Try again</button><button class="btn" id="rs-close">Close</button></div>`;
    $('#modal').classList.remove('hidden');
    $('#rs-again').addEventListener('click', () => { $('#modal').classList.add('hidden'); resetScore(); seek(0); play(); });
    $('#rs-close').addEventListener('click', () => $('#modal').classList.add('hidden'));
    if (inSession) $('#rs-next').addEventListener('click', () => { $('#modal').classList.add('hidden'); Coach.next(); });
  }

  function leave() { stop(); Users.persist(); }

  return { init, open, frame, leave };
})();
