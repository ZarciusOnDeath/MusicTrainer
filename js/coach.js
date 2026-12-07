// Coach: voice map, curated training sessions, and the always-visible voice bar
const Coach = (() => {
  let advanceTimer = null;

  const nm = (p, m) => Pitch.midiName(m, Profile.flatKey(p));
  const scaleNames = (p) => Profile.scale(p).slice(0, 7).map((m) => Pitch.noteLetter(m, Profile.flatKey(p)));

  // ---------- voice map ----------
  function mapSentence(p) {
    const oct = ((p.high - p.low) / 12).toFixed(1);
    return `Your natural pitch is <b>${nm(p, p.speak)}</b> (${Pitch.midiToFreq(p.speak).toFixed(0)} Hz).
      Your scale is <b>${Profile.keyName(p)}</b>: ${scaleNames(p).join(' · ')}.
      You sing comfortably from <b>${nm(p, p.low)}</b> to <b>${nm(p, p.high)}</b> (${oct} octaves), which makes you ${/^[AEIOU]/.test(p.type) ? "an" : "a"} <b>${p.type}</b>.`;
  }

  // Horizontal map of the voice across C2..C6
  function renderMap(container, p) {
    const from = 36, to = 84, span = to - from;
    const x = (m) => `${((m - from) / span) * 100}%`;
    const w = (a, b) => `${((b - a + 1) / span) * 100}%`;
    const r = p.registers;
    let h = '<div class="vmap">';
    for (let m = from; m <= to; m += 12) h += `<span class="vm-oct" style="left:${x(m)}">${Pitch.midiName(m)}</span>`;
    h += `<div class="vm-track">`;
    h += `<div class="vm-reg chest" style="left:${x(r.chest[0])};width:${w(r.chest[0], r.chest[1])}" title="Chest voice"></div>`;
    if (r.mix[1] >= r.mix[0]) h += `<div class="vm-reg mix" style="left:${x(r.mix[0])};width:${w(r.mix[0], r.mix[1])}" title="Mixed voice"></div>`;
    if (r.head[1] >= r.head[0]) h += `<div class="vm-reg head" style="left:${x(r.head[0])};width:${w(r.head[0], r.head[1])}" title="Head voice"></div>`;
    for (const m of Profile.scale(p)) h += `<i class="vm-dot" style="left:${x(m + 0.5)}" title="${nm(p, m)} (${Pitch.solfege(m)})"></i>`;
    h += `</div>`;
    h += `<div class="vm-pin" style="left:${x(p.speak + 0.5)}"><span>natural<br><b>${nm(p, p.speak)}</b></span></div>`;
    h += `<span class="vm-end" style="left:${x(p.low)}">${nm(p, p.low)}</span><span class="vm-end" style="left:${x(p.high + 1)}">${nm(p, p.high)}</span>`;
    h += `</div><div class="vm-legend"><span><i class="lg c"></i>chest</span><span><i class="lg m"></i>mixed</span><span><i class="lg h"></i>head</span><span><i class="lg s"></i>your scale</span><span><i class="lg n"></i>natural pitch</span></div>`;
    container.innerHTML = h;
  }

  // ---------- plan ----------
  const holdGoal = (u) => [4, 6, 8, 10, 12][Math.min(4, u.level || 0)];

  function weakNotes(u, p, exclude) {
    return Object.entries(u.noteStats)
      .map(([m, [hits, frames]]) => ({ m: +m, acc: hits / frames, frames }))
      .filter((n) => n.frames >= 60 && n.acc < 0.6 && n.m >= p.low && n.m <= p.high && !exclude.has(n.m))
      .sort((a, b) => a.acc - b.acc)
      .slice(0, 2);
  }

  function buildPlan(u, songId) {
    const p = u.voice;
    const t = p.tonic, g = holdGoal(u);
    const steps = [
      { kind: 'hold', target: p.speak, goal: Math.max(3, g - 2), title: `Hum your natural pitch: ${nm(p, p.speak)}`,
        how: 'Close your lips and hum the note you speak on. This is where your voice is most relaxed. Feel the buzz on your lips.' },
      { kind: 'hold', target: t, goal: g, title: `Hold Do: ${nm(p, t)}`, how: `The home note of ${Profile.keyName(p)}. Sing "ah" with a low, relaxed breath.` },
      { kind: 'hold', target: t + 4, goal: g, title: `Hold Mi: ${nm(p, t + 4)}`, how: 'Keep the same open "ah". Think of the note slightly above you so you don\'t go flat.' },
      { kind: 'hold', target: t + 7, goal: g, title: `Hold Sol: ${nm(p, t + 7)}`, how: 'A bright, stable note. Keep the air steady and don\'t push volume.' },
      { kind: 'song', songId: 'g-scale', title: `Sing your scale: ${Profile.keyName(p)}`, how: 'Follow the piano roll up and down your scale. Keep each note centred in its bar.' },
      { kind: 'song', songId: 'g-five', title: 'Five-note scales (rising)', how: 'Short quick patterns that climb a semitone each time. Stay light as they go up.' },
      { kind: 'hold', target: p.low + 1, goal: 3, title: `Gentle low: ${nm(p, p.low + 1)}`, how: 'Low notes need relaxation, not pressure. Drop your jaw, sing softly.' },
      { kind: 'hold', target: p.high - 1, goal: 3, title: `Gentle high: ${nm(p, p.high - 1)}`, how: 'Use a light "oo" in head voice. Less air pressure, not more. Never strain.' },
    ];
    const used = new Set(steps.filter((s) => s.kind === 'hold').map((s) => s.target));
    for (const w of weakNotes(u, p, used)) {
      steps.push({ kind: 'hold', target: w.m, goal: g, focus: true, title: `Focus note: ${nm(p, w.m)}`,
        how: `You've been on pitch only ${Math.round(w.acc * 100)}% of the time on this note recently. Hear it first, hum it, then open to "ah".` });
    }
    const song = SongsView.find(songId) || SongsView.find('b-twinkle');
    steps.push({ kind: 'song', songId: song.id, title: `Song: ${song.name}`, how: 'Put it all together. The melody is moved into your range automatically.' });
    return steps.map((s, i) => ({ ...s, i, done: false, skipped: false, result: null }));
  }

  // ---------- session ----------
  const session = () => App.user && App.user.session;
  const current = () => { const s = session(); return s ? s.plan[s.idx] : null; };

  function start(songId) {
    const u = App.user;
    if (!u.voice) { toast('Record your voice first so I can build your session.'); App.show('profile'); return; }
    u.session = { started: Date.now(), idx: 0, songId, plan: buildPlan(u, songId) };
    u.lastSongId = songId;
    Users.persist();
    go(0);
  }

  function go(i) {
    clearTimeout(advanceTimer);
    const s = session(); if (!s) return;
    s.idx = i; Users.persist();
    const st = s.plan[i];
    if (st.kind === 'hold') {
      TunerView.setTarget(st.target);
      TunerView.setGoal(st.goal);
      App.show('tuner');
    } else {
      const song = SongsView.find(st.songId);
      if (!song) { toast('That song is no longer in the library. Skipping.'); skip(); return; }
      PracticeView.open(song);
    }
    renderBar();
  }

  function complete(result) {
    const st = current(); if (!st) return;
    st.done = true; st.result = result;
    Users.persist();
    renderBar();
  }

  // hooks from the tuner and the practice view
  function onHoldGoal(target, held) {
    const st = current();
    if (!st || st.kind !== 'hold' || st.target !== target || App.view !== 'tuner') return;
    complete({ held });
    const s = session();
    const nxt = s.plan[s.idx + 1];
    toast(nxt ? `✓ Step done! Next: ${nxt.title}` : '✓ Last step done!', 'ok');
    advanceTimer = setTimeout(next, 2200);
  }
  function onSongResult(songId, score) {
    const st = current();
    if (!st || st.kind !== 'song' || st.songId !== songId) return false;
    complete({ score });
    return true;
  }

  function next() {
    const s = session(); if (!s) return;
    if (s.idx < s.plan.length - 1) go(s.idx + 1); else finish();
  }
  function skip() { const st = current(); if (st) st.skipped = !st.done; next(); }

  function finish() {
    clearTimeout(advanceTimer);
    const u = App.user, s = session(); if (!s) return;
    const done = s.plan.filter((x) => x.done);
    const songs = done.filter((x) => x.kind === 'song').map((x) => x.result.score);
    const holds = done.filter((x) => x.kind === 'hold').map((x) => x.result.held);
    const summary = {
      date: Date.now(), steps: s.plan.length, done: done.length,
      songAvg: songs.length ? Math.round(songs.reduce((a, b) => a + b, 0) / songs.length) : null,
      longestHold: holds.length ? Math.max(...holds) : null,
      level: u.level,
    };
    u.sessions.push(summary);
    const levelUp = done.length / s.plan.length >= 0.7 && u.level < 4;
    if (levelUp) u.level++;
    u.session = null;
    Users.persist();
    renderBar();
    App.show('train');
    $('#modal-card').innerHTML = `<h2>Session complete 🎉</h2>
      <div class="big-score">${done.length}/${summary.steps}</div><p class="muted">steps completed</p>
      ${summary.songAvg != null ? `<p>Average song accuracy: <b>${summary.songAvg}%</b></p>` : ''}
      ${summary.longestHold != null ? `<p>Longest hold: <b>${summary.longestHold.toFixed(1)} s</b></p>` : ''}
      <p>${levelUp ? `Level up! Your next session asks you to hold notes for <b>${holdGoal(u)} s</b>.` : 'Complete most steps next time to level up.'}</p>
      <button class="btn primary" onclick="document.getElementById('modal').classList.add('hidden')">Done</button>`;
    $('#modal').classList.remove('hidden');
  }

  function end() { if (session() && confirm('End this training session? Your progress so far is saved to your history.')) finish(); }

  // ---------- voice bar (visible on every screen) ----------
  function renderBar() {
    const bar = $('#voicebar');
    const u = App.user, p = App.profile;
    if (!p) {
      bar.innerHTML = `<div class="vb-left"><span class="vb-chip"><b>${escapeHtml(u.name)}</b></span>
        <span class="muted">No voice map yet. <a href="#" id="vb-rec">Record your voice</a> to get your natural pitch, scale and a training plan.</span></div>`;
      $('#vb-rec').addEventListener('click', (e) => { e.preventDefault(); App.show('profile'); });
      return;
    }
    const s = session(), st = current();
    let right;
    if (s) {
      const pct = (s.plan.filter((x) => x.done || x.skipped).length / s.plan.length) * 100;
      right = `<div class="vb-session">
        <div class="vb-prog"><div style="width:${pct}%"></div></div>
        <div class="vb-step"><span class="muted">Step ${s.idx + 1}/${s.plan.length}</span> <b>${st.done ? '✓ ' : ''}${escapeHtml(st.title)}</b>${st.kind === 'hold' ? ` <span class="muted">· ${st.goal} s</span>` : ''}</div>
        <div class="vb-how">${escapeHtml(st.how || '')}</div></div>
        <div class="vb-btns">${s.idx > 0 ? '<button class="btn sm" id="vb-prev" title="Previous step">◀</button>' : ''}
          <button class="btn sm ${st.done ? 'primary' : ''}" id="vb-next">${st.done ? 'Next step →' : 'Skip →'}</button>
          <button class="btn sm" id="vb-end">End</button></div>`;
    } else {
      right = `<button class="btn sm primary" id="vb-start">▶ Start training session</button>`;
    }
    bar.innerHTML = `<div class="vb-left">
        <span class="vb-chip"><b>${escapeHtml(u.name)}</b> · ${p.type}</span>
        <span class="vb-chip" title="Your speaking pitch"><label>Natural</label> <b>${nm(p, p.speak)}</b></span>
        <span class="vb-chip" title="${scaleNames(p).join(' ')}"><label>Scale</label> <b>${Profile.keyName(p)}</b> <span class="muted vb-scale">${scaleNames(p).join(' ')}</span></span>
        <span class="vb-chip"><label>Range</label> <b>${nm(p, p.low)}–${nm(p, p.high)}</b></span>
      </div><div class="vb-right">${right}</div>`;
    const on = (id, fn) => { const e = $(id); if (e) e.addEventListener('click', fn); };
    on('#vb-start', () => App.show('train'));
    on('#vb-next', () => (current().done ? next() : skip()));
    on('#vb-prev', () => go(session().idx - 1));
    on('#vb-end', end);
  }

  return { mapSentence, renderMap, buildPlan, start, go, next, skip, end, finish, onHoldGoal, onSongResult, renderBar, session, current, holdGoal };
})();
