// Songs view: library (built-in + user songs in IndexedDB) and the add-song form
const SongsView = (() => {
  let userSongs = [];
  let midiTracks = null;

  const BUILTIN = [
    {
      id: 'b-ode', name: 'Ode to Joy (Beethoven)', builtin: true, bpm: 100,
      text: `E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 E4:1.5 D4:0.5 D4:2
             E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 D4:1.5 C4:0.5 C4:2
             D4 D4 E4 C4 D4 E4:0.5 F4:0.5 E4 C4 D4 E4:0.5 F4:0.5 E4 D4 C4 D4 G3:2
             E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 D4:1.5 C4:0.5 C4:2`,
    },
    {
      id: 'b-twinkle', name: 'Twinkle Twinkle Little Star', builtin: true, bpm: 92,
      text: `C4 C4 G4 G4 A4 A4 G4:2 F4 F4 E4 E4 D4 D4 C4:2
             G4 G4 F4 F4 E4 E4 D4:2 G4 G4 F4 F4 E4 E4 D4:2
             C4 C4 G4 G4 A4 A4 G4:2 F4 F4 E4 E4 D4 D4 C4:2`,
    },
  ];

  // Exercises generated from the user's profile
  function generated() {
    const p = App.profile;
    const tonic = p ? p.tonic : 60;
    const sc = Profile.MAJOR.map((i) => tonic + i);
    const up = sc.map((m) => `${Pitch.midiName(m)}:1`).join(' ');
    const down = sc.slice(0, -1).reverse().map((m, i, a) => `${Pitch.midiName(m)}:${i === a.length - 1 ? 3 : 1}`).join(' ');
    const longTones = [0, 4, 7, 12, 7, 4, 0].map((i) => `${Pitch.midiName(tonic + i)}:4 R:1`).join(' ');
    const five = [];
    for (let s = 0; s <= 4; s++) {
      const t = tonic - 2 + s;
      [0, 2, 4, 5, 7, 5, 4, 2].forEach((i) => five.push(`${Pitch.midiName(t + i)}:0.5`));
      five.push(`${Pitch.midiName(t)}:2 R:1`);
    }
    return [
      { id: 'g-scale', name: `Warm-up: your scale (${Profile.keyName({ tonic })})`, builtin: true, gen: true, bpm: 72, text: `${up} ${down}`, noFit: true },
      { id: 'g-long', name: 'Long tones: hold Do, Mi, Sol, Do', builtin: true, gen: true, bpm: 70, text: longTones, noFit: true },
      { id: 'g-five', name: 'Five-note scales, rising by semitone', builtin: true, gen: true, bpm: 96, text: five.join(' '), noFit: true },
    ];
  }

  function allBuiltins() {
    return [...generated(), ...BUILTIN].map((s) => ({ ...s, notes: MelodyIO.parseText(s.text, s.bpm), source: 'text' }));
  }

  async function init() {
    $$('input[name=as-src]').forEach((r) => r.addEventListener('change', updateForm));
    $('#as-midi').addEventListener('change', onMidiFile);
    $('#as-audio').addEventListener('change', () => {
      const f = $('#as-audio').files[0];
      if (f && !$('#as-name').value) $('#as-name').value = f.name.replace(/\.[^.]+$/, '');
    });
    $('#as-save').addEventListener('click', save);
    updateForm();
    try { userSongs = (await DB.all()) || []; } catch (e) { console.warn('IndexedDB unavailable', e); }
    renderList();
  }

  function enter() { renderList(); }
  function onProfile() { if (App.view === 'songs') renderList(); }
  function onUser() { renderList(); }
  const allSongs = () => [...userSongs.slice().reverse(), ...allBuiltins()];
  const find = (id) => allSongs().find((s) => s.id === id);

  function updateForm() {
    const v = $('input[name=as-src]:checked').value;
    $('#as-midi-box').classList.toggle('hidden', v !== 'midi');
    $('#as-text-box').classList.toggle('hidden', v !== 'text');
  }

  async function onMidiFile() {
    const f = $('#as-midi').files[0];
    const sel = $('#as-track');
    sel.innerHTML = '';
    midiTracks = null;
    if (!f) return;
    try {
      midiTracks = MelodyIO.parseMidi(await f.arrayBuffer());
      let bestI = 0, bestN = -1;
      midiTracks.forEach((t, i) => {
        const [lo, hi] = MelodyIO.range(t.notes);
        sel.append(el('option', { value: i }, `${t.name}: ${t.notes.length} notes, ${Pitch.midiName(lo)}–${Pitch.midiName(hi)}${t.drums ? ' (drums)' : ''}`));
        if (!t.drums && t.notes.length > bestN) { bestN = t.notes.length; bestI = i; }
      });
      sel.value = bestI;
      if (!$('#as-name').value) $('#as-name').value = f.name.replace(/\.[^.]+$/, '');
    } catch (e) {
      toast(`Couldn't read MIDI: ${e.message}`, 'error');
    }
  }

  function setStatus(msg, prog = null) {
    $('#as-status').textContent = msg;
    const pb = $('#as-progress');
    pb.classList.toggle('hidden', prog == null);
    if (prog != null) pb.firstElementChild.style.width = `${prog * 100}%`;
  }

  async function save() {
    const name = $('#as-name').value.trim() || 'Untitled song';
    const audio = $('#as-audio').files[0] || null;
    const src = $('input[name=as-src]:checked').value;
    const btn = $('#as-save');
    btn.disabled = true;
    try {
      let notes;
      if (src === 'extract') {
        if (!audio) throw new Error('Choose an audio file to detect the melody from (or pick another melody source).');
        setStatus('Decoding audio…', 0);
        const buf = await AudioEngine.getCtx().decodeAudioData(await audio.arrayBuffer());
        setStatus('Listening for the melody…', 0);
        notes = await Pitch.extractMelody(buf, (f) => setStatus(`Listening for the melody… ${Math.round(f * 100)}%`, f));
        if (notes.length < 4) throw new Error('No clear melody found. Try a vocals-only track, a MIDI file, or type the notes.');
      } else if (src === 'midi') {
        if (!midiTracks) throw new Error('Choose a MIDI file.');
        notes = MelodyIO.monophonic(midiTracks[+$('#as-track').value].notes);
      } else {
        notes = MelodyIO.parseText($('#as-text').value, +$('#as-bpm').value || 90);
      }
      const song = {
        id: 'u-' + Date.now().toString(36),
        name, source: src, notes,
        audio, audioName: audio ? audio.name : null,
        offset: 0, created: Date.now(),
      };
      await DB.put(song);
      userSongs.push(song);
      setStatus(`Added "${name}" with ${notes.length} notes.`);
      toast(`Added "${name}"`, 'ok');
      $('#as-name').value = ''; $('#as-audio').value = ''; $('#as-midi').value = ''; $('#as-text').value = '';
      $('#as-track').innerHTML = ''; midiTracks = null;
      renderList();
    } catch (e) {
      console.error(e);
      setStatus('');
      toast(e.message || String(e), 'error');
    } finally {
      btn.disabled = false;
    }
  }

  function fitInfo(song) {
    const p = App.profile;
    const [lo, hi] = MelodyIO.range(song.notes);
    let txt = `${Pitch.midiName(lo)}–${Pitch.midiName(hi)}`;
    if (!p || song.noFit) return { txt, fit: '' };
    const sh = MelodyIO.fitShift(song.notes, p, !!song.audio);
    if (lo >= p.low && hi <= p.high) return { txt, fit: '<span class="fit good">✓ fits your voice</span>' };
    if (sh === 0) return { txt, fit: '<span class="fit warn">partly outside your range</span>' };
    const s = sh % 12 === 0 ? `${Math.abs(sh / 12)} octave${Math.abs(sh) > 12 ? 's' : ''} ${sh < 0 ? 'down' : 'up'}` : `${sh > 0 ? '+' : ''}${sh} semitones`;
    return { txt, fit: `<span class="fit warn">best for you: ${s}</span>` };
  }

  function renderList() {
    const list = $('#song-list');
    list.innerHTML = '';
    const songs = allSongs();
    if (!userSongs.length) list.append(el('p', { class: 'muted small' }, 'Your added songs will appear here. They are saved in this browser and shared by all profiles; each profile keeps its own key and best score. Try the built-in exercises below to get started.'));
    for (const s of songs) {
      const dur = s.notes.length ? s.notes[s.notes.length - 1].t + s.notes[s.notes.length - 1].d : 0;
      const { txt, fit } = fitInfo(s);
      const icon = s.gen ? '🎯' : s.audio ? '🎧' : s.builtin ? '🎼' : '🎹';
      const tag = s.gen ? 'exercise' : s.builtin ? 'built-in' : s.audio ? 'audio' : s.source;
      const st = App.user.songStats[s.id];
      const best = st && st.best != null ? `<span class="song-best">★ ${escapeHtml(App.user.name)}'s best ${st.best}%</span>` : '';
      const item = el('div', { class: 'song-item' },
        el('div', { class: 'song-icon' }, icon),
        el('div', { class: 'song-meta', html: `<b>${escapeHtml(s.name)}<span class="tag">${tag}</span></b><small>${s.notes.length} notes · ${fmtTime(dur)} · ${txt}</small> ${fit}${best}` }),
        el('button', { class: 'btn primary sm', onclick: () => PracticeView.open(s) }, 'Practise ▶'));
      if (!s.builtin) item.append(el('button', { class: 'btn sm danger', title: 'Delete', onclick: () => remove(s) }, '✕'));
      list.append(item);
    }
  }

  async function remove(s) {
    if (!confirm(`Delete "${s.name}"?`)) return;
    await DB.del(s.id);
    userSongs = userSongs.filter((x) => x.id !== s.id);
    renderList();
  }

  async function update(song) {
    if (song.builtin) return;
    await DB.put(song);
    const i = userSongs.findIndex((x) => x.id === song.id);
    if (i >= 0) userSongs[i] = song;
  }

  return { init, enter, onProfile, onUser, update, find, allSongs };
})();

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
