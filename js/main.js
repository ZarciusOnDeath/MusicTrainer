// App shell: routing, mic control, shared pitch loop
const App = {
  profile: Profile.load(),
  view: 'profile',
  views: {},

  setProfile(p) {
    this.profile = p;
    if (p) Profile.save(p); else Profile.clear();
    Object.values(this.views).forEach((v) => v.onProfile && v.onProfile(p));
  },

  show(name) {
    const prev = this.views[this.view];
    if (prev && prev.leave) prev.leave();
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

function mainLoop(now) {
  const p = AudioEngine.micOn ? AudioEngine.detect() : null;
  if (p) $('#mic-level').style.width = `${clamp(p.rms * 400, 0, 100)}%`;
  const v = App.views[App.view];
  if (v && v.frame) v.frame(p, now);
  requestAnimationFrame(mainLoop);
}

window.addEventListener('DOMContentLoaded', () => {
  App.views = { profile: ProfileView, tuner: TunerView, notes: NotesView, songs: SongsView, practice: PracticeView };
  Object.values(App.views).forEach((v) => v.init && v.init());
  $$('.tab').forEach((t) => t.addEventListener('click', () => App.show(t.dataset.view)));
  $('#mic-btn').addEventListener('click', () => (AudioEngine.micOn ? App.stopMic() : App.ensureMic()));
  $('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') $('#modal').classList.add('hidden'); });
  App.show(App.profile ? 'tuner' : 'profile');
  requestAnimationFrame(mainLoop);
});
