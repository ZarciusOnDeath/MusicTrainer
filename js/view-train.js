// Train view: voice map + curated session plan + history + weak spots
const TrainView = (() => {
  function init() {}
  function enter() { render(); }
  function onProfile() { if (App.view === 'train') render(); }

  function render() {
    const u = App.user, p = App.profile;
    const box = $('#train-body');
    if (!p) {
      box.innerHTML = `<div class="card hero"><h1>Your training plan</h1>
        <p>First I need to hear your voice. Speak for 10 seconds and I'll map your natural pitch, your scale and your range, then build a session around them.</p>
        <button class="btn primary" id="tr-rec">Map my voice →</button></div>`;
      $('#tr-rec').addEventListener('click', () => App.show('profile'));
      return;
    }
    const s = Coach.session();
    const plan = s ? s.plan : Coach.buildPlan(u, u.lastSongId || 'b-twinkle');
    const songs = SongsView.allSongs().filter((x) => !x.gen);
    const songSel = songs.map((x) => `<option value="${x.id}" ${x.id === (s ? s.songId : u.lastSongId || 'b-twinkle') ? 'selected' : ''}>${escapeHtml(x.name)}</option>`).join('');

    box.innerHTML = `
      <div class="card hero">
        <h2>${escapeHtml(u.name)}'s voice map</h2>
        <p class="map-sentence">${Coach.mapSentence(p)}</p>
        <div id="tr-map"></div>
      </div>
      <div class="train-grid">
        <div class="card">
          <div class="row between wrap"><h2>${s ? 'Your session (in progress)' : "Today's session"}</h2>
            <span class="muted small">Level ${u.level + 1} · hold goal ${Coach.holdGoal(u)} s</span></div>
          <p class="muted small">Built from your natural pitch (${Pitch.midiName(p.speak, Profile.flatKey(p))}), your scale (${Profile.keyName(p)}) and the notes you've found hardest. Your voice map stays at the top of the screen the whole time, including while you sing songs.</p>
          <ol class="plan">${plan.map((st, i) => `
            <li class="${st.done ? 'done' : st.skipped ? 'skipped' : ''} ${s && i === s.idx ? 'cur' : ''} ${st.focus ? 'focus' : ''}">
              <span class="pl-icon">${st.done ? '✓' : st.kind === 'hold' ? '◎' : '♫'}</span>
              <div class="pl-body"><b>${escapeHtml(st.title)}</b>${st.kind === 'hold' ? ` <span class="muted">hold ${st.goal} s</span>` : ''}${st.focus ? ' <span class="tag">focus</span>' : ''}
                <small>${escapeHtml(st.how)}</small></div>
              <span class="pl-res">${st.result ? (st.result.score != null ? `${st.result.score}%` : `${st.result.held.toFixed(1)} s`) : st.skipped ? 'skipped' : ''}</span>
              ${s ? `<button class="btn sm" data-go="${i}">${i === s.idx ? 'Go' : '↺'}</button>` : ''}
            </li>`).join('')}</ol>
          <div class="row wrap">
            <label class="field">Finish with song<select id="tr-song" ${s ? 'disabled' : ''}>${songSel}</select></label>
            ${s ? `<button class="btn primary" id="tr-resume">▶ Continue step ${s.idx + 1}</button><button class="btn" id="tr-end">End session</button>`
                : `<button class="btn primary" id="tr-start">▶ Start session</button>`}
          </div>
        </div>
        <div>
          <div class="card"><h3>How accurate each note is</h3>
            <p class="muted small">From everything you've sung (tuner and songs). Red notes get added to your sessions as focus notes.</p>
            <div id="tr-acc"></div>
            <div class="legend"><span><i class="lg ag"></i> 75%+</span><span><i class="lg am"></i> 50–75%</span><span><i class="lg ab"></i> under 50%</span><span><i class="lg in"></i> not practised yet</span></div>
          </div>
          <div class="card"><h3>History</h3>${history(u)}</div>
        </div>
      </div>`;
    Coach.renderMap($('#tr-map'), p);
    renderKeyboard($('#tr-acc'), {
      from: Math.max(36, p.low - 2), to: Math.min(88, p.high + 2),
      classFor: (m) => {
        if (m < p.low || m > p.high) return 'out';
        const s = u.noteStats[m];
        if (!s || s[1] < 30) return 'in';
        const a = s[0] / s[1];
        return a >= 0.75 ? 'acc-g' : a >= 0.5 ? 'acc-m' : 'acc-b';
      },
      labelFor: (m) => { const s = u.noteStats[m]; return s && s[1] >= 30 ? `${Math.round((s[0] / s[1]) * 100)}` : (Pitch.pc(m) === 0 ? Pitch.midiName(m) : ''); },
      onClick: (m) => AudioEngine.playTone(m),
    });
    const on = (id, fn) => { const e = $(id); if (e) e.addEventListener('click', fn); };
    on('#tr-start', () => Coach.start($('#tr-song').value));
    on('#tr-resume', () => Coach.go(s.idx));
    on('#tr-end', () => { Coach.end(); render(); });
    $$('#train-body [data-go]').forEach((b) => b.addEventListener('click', () => Coach.go(+b.dataset.go)));
    if (!s) $('#tr-song').addEventListener('change', (e) => { u.lastSongId = e.target.value; Users.persist(); render(); });
  }

  function history(u) {
    if (!u.sessions.length) return '<p class="muted small">No sessions yet. Your first one is waiting!</p>';
    return `<table class="hist"><tr><th>Date</th><th>Steps</th><th>Songs</th><th>Longest hold</th></tr>
      ${u.sessions.slice(-8).reverse().map((h) => `<tr><td>${new Date(h.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</td>
        <td>${h.done}/${h.steps}</td><td>${h.songAvg != null ? h.songAvg + '%' : '–'}</td><td>${h.longestHold != null ? h.longestHold.toFixed(1) + ' s' : '–'}</td></tr>`).join('')}</table>`;
  }

  return { init, enter, onProfile, render };
})();
