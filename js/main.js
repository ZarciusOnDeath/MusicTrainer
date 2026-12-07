// App shell: routing, profiles, mic control, shared pitch loop
const App = {
  user: Users.active(),
  profile: Users.active().voice,
  view: 'profile',
  views: {},

  setProfile(p) {
    this.profile = p;
    this.user.voice = p;
    Users.persist();
    this.notify();
  },

  notify() {
    Object.values(this.views).forEach((v) => v.onProfile && v.onProfile(this.profile));
    Coach.renderBar();
    renderUserSelect();
  },

  switchUser(id) {
    PracticeView.leave();
    Users.persist();
    Users.switchTo(id);
    this.user = Users.active();
    this.profile = this.user.voice;
    Object.values(this.views).forEach((v) => v.onUser && v.onUser());
    this.notify();
    App.show(this.profile ? 'train' : 'profile');
    toast(`Switched to ${this.user.name}`, 'ok');
  },

  show(name) {
    const prev = this.views[this.view];
    if (prev && prev.leave && prev !== this.views[name]) prev.leave();
    this.view = name;
    $$('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${name}`));
    const tabName = name === 'practice' ? 'songs' : name;
    $$('.tab').forEach((t) => t.classList.toggle('active', t.dataset.view === tabName));
    const v = this.views[name];
    if (v && v.enter) v.enter();
    window.scrollTo({ top: 0 });
  },

  async ensureMic() {
    if (AudioEngine.micOn) return true;
    try {
      await AudioEngine.startMic();
      $('#mic-btn').classList.add('on');
      $('#mic-label').textContent = 'Listening';
      return true;
    } catch (e) {
      console.error(e);
      toast('Microphone unavailable. Please allow mic access in your browser (and open the site over http://localhost or https).', 'error');
      return false;
    }
  },

  stopMic() {
    AudioEngine.stopMic();
    $('#mic-btn').classList.remove('on');
    $('#mic-label').textContent = 'Mic off';
    $('#mic-level').style.width = '0';
  },
};

// ---------- profile switcher ----------
function renderUserSelect() {
  const sel = $('#user-sel');
  sel.innerHTML = Users.list().map((u) => `<option value="${u.id}">${escapeHtml(u.name)}${u.voice ? ` · ${u.voice.type}` : ''}</option>`).join('')
    + '<option value="__new">＋ New profile…</option><option value="__manage">⚙ Manage profiles &amp; backup…</option>';
  sel.value = App.user.id;
}

function onUserSelect(e) {
  const v = e.target.value;
  e.target.value = App.user.id;
  if (v === '__new') {
    const name = prompt('Name for the new profile (e.g. who is singing):');
    if (!name) return;
    PracticeView.leave();
    Users.create(name.trim());
    App.switchUser(Users.active().id);
  } else if (v === '__manage') manageProfiles();
  else if (v !== App.user.id) App.switchUser(v);
}

function manageProfiles() {
  const rows = Users.list().map((u) => `<div class="mp-row">
      <div><b>${escapeHtml(u.name)}</b>${u.id === App.user.id ? ' <span class="tag">active</span>' : ''}<br>
        <small class="muted">${u.voice ? `${u.voice.type} · natural ${Pitch.midiName(u.voice.speak)} · ${Profile.keyName(u.voice)}` : 'no voice map yet'} · ${u.sessions.length} sessions</small></div>
      <div class="btn-group"><button class="btn sm" data-ren="${u.id}">Rename</button><button class="btn sm danger" data-del="${u.id}">Delete</button></div></div>`).join('');
  $('#modal-card').innerHTML = `<h2>Profiles</h2><div class="mp-list">${rows}</div>
    <h3 style="margin-top:18px">Backup</h3>
    <p class="muted small">Profiles and songs are saved in this browser automatically. Export a backup file to keep them safe or move them to another computer.</p>
    <div class="row" style="justify-content:center"><button class="btn" id="mp-export">⬇ Export backup</button>
      <label class="btn">⬆ Import backup<input type="file" id="mp-import" accept=".json,application/json" hidden></label></div>
    <div class="row" style="justify-content:center;margin-top:16px"><button class="btn primary" id="mp-close">Close</button></div>`;
  $('#modal').classList.remove('hidden');
  $('#mp-close').addEventListener('click', () => $('#modal').classList.add('hidden'));
  $$('[data-ren]').forEach((b) => b.addEventListener('click', () => {
    const u = Users.list().find((x) => x.id === b.dataset.ren);
    const n = prompt('New name:', u.name);
    if (n) { Users.rename(u.id, n.trim()); App.notify(); manageProfiles(); }
  }));
  $$('[data-del]').forEach((b) => b.addEventListener('click', () => {
    const u = Users.list().find((x) => x.id === b.dataset.del);
    if (!confirm(`Delete profile "${u.name}" and all its progress? Songs stay in the library.`)) return;
    const wasActive = u.id === App.user.id;
    Users.remove(u.id);
    if (wasActive) App.switchUser(Users.active().id); else App.notify();
    manageProfiles();
  }));
  $('#mp-export').addEventListener('click', exportBackup);
  $('#mp-import').addEventListener('change', (e) => e.target.files[0] && importBackup(e.target.files[0]));
}

const blobToDataURL = (b) => new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(b); });

async function exportBackup() {
  const songs = await DB.all();
  const out = [];
  for (const s of songs) out.push({ ...s, audio: s.audio ? await blobToDataURL(s.audio) : null });
  const data = { app: 'voicecoach', version: 1, exported: Date.now(), profiles: Users.exportState(), songs: out };
  const a = el('a', { href: URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' })), download: `voicecoach-backup-${new Date().toISOString().slice(0, 10)}.json` });
  document.body.append(a); a.click(); a.remove();
  toast('Backup downloaded.', 'ok');
}

async function importBackup(file) {
  try {
    const data = JSON.parse(await file.text());
    if (data.app !== 'voicecoach') throw new Error('This is not a VoiceCoach backup file.');
    Users.importState(data.profiles);
    for (const s of data.songs || []) {
      if (s.audio) s.audio = await (await fetch(s.audio)).blob();
      await DB.put(s);
    }
    toast(`Imported ${Object.keys(data.profiles.users).length} profiles and ${(data.songs || []).length} songs.`, 'ok');
    setTimeout(() => location.reload(), 900);
  } catch (e) {
    toast(`Import failed: ${e.message}`, 'error');
  }
}

// ---------- loop ----------
function mainLoop(now) {
  const p = AudioEngine.micOn ? AudioEngine.detect() : null;
  if (p) $('#mic-level').style.width = `${clamp(p.rms * 400, 0, 100)}%`;
  const v = App.views[App.view];
  if (v && v.frame) v.frame(p, now);
  requestAnimationFrame(mainLoop);
}

window.addEventListener('DOMContentLoaded', async () => {
  App.views = { profile: ProfileView, train: TrainView, tuner: TunerView, notes: NotesView, songs: SongsView, practice: PracticeView };
  await SongsView.init();
  Object.values(App.views).forEach((v) => v !== SongsView && v.init && v.init());
  $$('.tab').forEach((t) => t.addEventListener('click', () => App.show(t.dataset.view)));
  $('#mic-btn').addEventListener('click', () => (AudioEngine.micOn ? App.stopMic() : App.ensureMic()));
  $('#user-sel').addEventListener('change', onUserSelect);
  $('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') $('#modal').classList.add('hidden'); });
  window.addEventListener('beforeunload', () => Users.persist());
  renderUserSelect();
  Coach.renderBar();
  App.show(App.profile ? 'train' : 'profile');
  requestAnimationFrame(mainLoop);
});
