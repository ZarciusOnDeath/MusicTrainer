// "My Voice" view: record speaking / low / high, build profile, show summary
const ProfileView = (() => {
  let rec = null; // {step, secs, start, samples, voiced, frames}
  let measured = {};

  function loadUser() {
    measured = App.user.measured;
    for (const k of ['speak', 'low', 'high']) {
      if (measured[k] != null) showResult(k, measured[k]);
      else $(`#step-${k} .step-result`).innerHTML = '';
    }
  }

  function init() {
    loadUser();
    $$('#view-profile .rec').forEach((b) => b.addEventListener('click', () => record(b.dataset.step, +b.dataset.secs, b)));
    render();
  }

  function onUser() { if (rec) finish(); loadUser(); }

  async function record(step, secs, btn) {
    if (rec) return;
    if (!(await App.ensureMic())) return;
    rec = { step, secs, start: performance.now(), samples: [], frames: 0, btn };
    btn.classList.add('recording');
    btn.textContent = '■ Listening…';
    $$('#view-profile .rec').forEach((b) => (b.disabled = b !== btn));
  }

  function frame(p, now) {
    if (!rec) return;
    const el = $(`#step-${rec.step} .step-live`);
    const elapsed = (now - rec.start) / 1000;
    rec.frames++;
    if (p && p.midi != null) rec.samples.push(p.midi);
    const cur = p && p.midi != null ? `${Pitch.midiName(p.midi)} <span class="muted">${p.freq.toFixed(0)} Hz</span>` : '<span class="muted">…</span>';
    el.innerHTML = `<div class="live-bar"><div style="width:${clamp((elapsed / rec.secs) * 100, 0, 100)}%"></div></div>Hearing: <b>${cur}</b>`;
    if (elapsed >= rec.secs) finish();
  }

  function finish() {
    const { step, samples, btn } = rec;
    rec = null;
    btn.classList.remove('recording');
    btn.textContent = btn.dataset.secs ? `● Record again (${btn.dataset.secs} s)` : '● Record';
    $$('#view-profile .rec').forEach((b) => (b.disabled = false));
    $(`#step-${step} .step-live`).innerHTML = '';
    if (samples.length < 12) {
      $(`#step-${step} .step-result`).innerHTML = `<span style="color:var(--red)">I couldn't hear enough voice. Move closer to the mic and try again.</span>`;
      return;
    }
    const s = samples.slice().sort((a, b) => a - b);
    const val = step === 'speak' ? percentile(s, 0.5) : step === 'low' ? percentile(s, 0.08) : percentile(s, 0.92);
    measured[step] = val;
    showResult(step, val);
    rebuild();
    if (step === 'speak') toast('Got it! Scroll down to see your voice profile.', 'ok');
  }

  function showResult(step, val) {
    const label = { speak: 'Your speaking pitch', low: 'Lowest comfortable note', high: 'Highest comfortable note' }[step];
    $(`#step-${step} .step-result`).innerHTML = `${label}: <b>${Pitch.midiName(val)}</b> <span class="muted">(${Pitch.midiToFreq(val).toFixed(0)} Hz)</span>`;
  }

  function rebuild() {
    Users.persist();
    const p = Profile.build(measured);
    if (p) App.setProfile(p); else render();
  }

  function render() {
    const box = $('#profile-summary');
    const p = App.profile;
    if (!p) {
      box.innerHTML = `<h2>${escapeHtml(App.user.name)}'s voice profile</h2><p class="muted">Complete step 1 to see your voice type, range and best key. Or set a range by hand:</p>${manualHTML()}`;
      bindManual();
      return;
    }
    const octaves = ((p.high - p.low) / 12).toFixed(1);
    const sc = Profile.scale(p);
    const est = (b) => (b ? ' <span class="badge-est">estimated</span>' : '');
    box.innerHTML = `
      <div class="row between wrap"><h2>${escapeHtml(App.user.name)}'s voice map</h2>
        <div class="row"><button class="btn sm primary" id="pf-train">Start my training session →</button><button class="btn sm" id="pf-tuner">Practise holding notes</button><button class="btn sm danger" id="pf-reset">Reset</button></div></div>
      <p class="map-sentence">${Coach.mapSentence(p)}</p>
      <div id="pf-map"></div>
      <div class="summary-grid">
        <div class="stat"><label>Voice type</label><b>${p.type}</b><small>${p.typeDesc}</small></div>
        <div class="stat"><label>Speaking pitch</label><b>${Pitch.midiName(p.speak)}</b><small>${Pitch.midiToFreq(p.speak).toFixed(0)} Hz, your "home" note</small></div>
        <div class="stat"><label>Comfortable range</label><b>${Pitch.midiName(p.low)} – ${Pitch.midiName(p.high)}</b><small>${octaves} octaves${est(p.estimated.low || p.estimated.high)}</small></div>
        <div class="stat"><label>Your key</label><b>${Profile.keyName(p)}</b><small>a scale that sits well in your voice</small></div>
      </div>
      <div id="pf-kbd"></div>
      <h3>Your scale: ${Profile.keyName(p)}</h3>
      <div class="chips">${sc.map((m) => `<button class="chip" data-m="${m}">${Pitch.midiName(m, Profile.flatKey(p))}<small>${Pitch.solfege(m)}</small></button>`).join('')}
        <button class="btn sm primary" id="pf-playscale">▶ Play scale</button></div>
      <div class="registers">
        <div class="reg chest"><b>Chest voice · ${Pitch.midiName(p.registers.chest[0])}–${Pitch.midiName(p.registers.chest[1])}</b><span class="muted small">Full and speech-like. You feel buzzing in your chest. Most songs live here.</span></div>
        <div class="reg mix"><b>Mixed voice · ${Pitch.midiName(p.registers.mix[0])}–${Pitch.midiName(p.registers.mix[1])}</b><span class="muted small">The "bridge". Lighten up a bit, keep the vowel narrow ("oo", "ee") and don't push volume.</span></div>
        <div class="reg head"><b>Head voice · ${Pitch.midiName(p.registers.head[0])}–${Pitch.midiName(p.registers.head[1])}</b><span class="muted small">Light and ringing. Feel it in your face and head. Use less air pressure, not more.</span></div>
      </div>
      <details style="margin-top:14px"><summary class="muted">Adjust range by hand</summary>${manualHTML()}</details>`;
    Coach.renderMap($('#pf-map'), p);
    $('#pf-train').addEventListener('click', () => App.show('train'));
    renderKeyboard($('#pf-kbd'), {
      from: 36, to: 84,
      classFor: (m) => [m >= p.low && m <= p.high ? 'in' : 'out', sc.includes(m) ? 'scale' : '', m === p.speak ? 'home' : ''].join(' '),
      onClick: (m) => AudioEngine.playTone(m),
    });
    $$('#profile-summary .chip').forEach((c) => c.addEventListener('click', () => AudioEngine.playTone(+c.dataset.m)));
    $('#pf-playscale').addEventListener('click', () => AudioEngine.playSequence([...sc, ...sc.slice(0, -1).reverse()], 0.42));
    $('#pf-tuner').addEventListener('click', () => { TunerView.setTarget(p.tonic); App.show('tuner'); });
    $('#pf-reset').addEventListener('click', () => {
      if (!confirm(`Clear ${App.user.name}'s voice map?`)) return;
      measured.speak = measured.low = measured.high = null;
      Users.persist();
      $$('#view-profile .step-result').forEach((e) => (e.innerHTML = ''));
      App.setProfile(null); render();
    });
    bindManual();
  }

  function noteOptions(sel) {
    let s = '';
    for (let m = 36; m <= 88; m++) s += `<option value="${m}" ${m === sel ? 'selected' : ''}>${Pitch.midiName(m)}</option>`;
    return s;
  }
  function manualHTML() {
    const p = App.profile;
    return `<div class="row wrap" style="margin-top:10px">
      <label class="field">Lowest<select id="mn-low">${noteOptions(p ? p.low : 45)}</select></label>
      <label class="field">Speaking<select id="mn-speak">${noteOptions(p ? p.speak : 50)}</select></label>
      <label class="field">Highest<select id="mn-high">${noteOptions(p ? p.high : 64)}</select></label>
      <button class="btn sm" id="mn-apply" style="align-self:flex-end">Apply</button></div>`;
  }
  function bindManual() {
    const b = $('#mn-apply');
    if (!b) return;
    b.addEventListener('click', () => {
      measured.low = +$('#mn-low').value; measured.high = +$('#mn-high').value; measured.speak = +$('#mn-speak').value;
      if (measured.high <= measured.low) { toast('Highest must be above lowest.', 'error'); return; }
      for (const k of ['speak', 'low', 'high']) showResult(k, measured[k]);
      rebuild();
    });
  }

  function leave() { if (rec) finish(); }

  return { init, frame, leave, onUser, onProfile: () => render() };
})();
