// Notes view: explore notes on a keyboard, with per-note singing guidance
const NotesView = (() => {
  let selected = null;

  function init() { render(); }
  function enter() { render(); }
  function onProfile() { if (App.view === 'notes') render(); }

  function render() {
    const p = App.profile;
    const sc = p ? Profile.scale(p).map((m) => Pitch.pc(m)) : [];
    renderKeyboard($('#notes-kbd'), {
      from: 36, to: 84,
      classFor: (m) => [
        p ? (m >= p.low && m <= p.high ? 'in' : 'out') : '',
        sc.includes(Pitch.pc(m)) && p && m >= p.low && m <= p.high ? 'scale' : '',
        p && m === p.speak ? 'home' : '',
        m === selected ? 'sel' : '',
      ].join(' '),
      labelFor: (m) => Pitch.noteLetter(m) + (Pitch.pc(m) === 0 ? Math.floor(m / 12) - 1 : ''),
      onClick: (m) => select(m),
    });
    if (selected != null) info(selected);
  }

  function select(m) {
    selected = m;
    AudioEngine.playTone(m, 1.4);
    $$('#notes-kbd .key').forEach((k) => k.classList.toggle('sel', +k.dataset.midi === m));
    info(m);
  }

  function info(m) {
    const p = App.profile;
    const reg = Profile.register(p, m);
    const name = Pitch.midiName(m);
    const sharp = name.includes('#');
    const flatName = sharp ? `${Pitch.NOTE_NAMES[(Pitch.pc(m) + 1) % 12]}b${Math.floor(m / 12) - 1}`.replace(/^(.)#?b/, '$1b') : '';
    const regInfo = {
      chest: ['Chest voice', 'Sing it like confident speech. Feel the buzz in your chest. Keep the volume moderate and the vowel open ("ah", "oh").'],
      mix: ['Mixed voice', 'This is your bridge zone. Lighten the sound a little, narrow the vowel ("oo", "ee" or "uh"), and let some resonance move into your face. Don\'t carry heavy chest voice up here.'],
      head: ['Head voice', 'Light and floaty. Think "up and over". Use less pressure, not more. A gentle "oo" is the easiest start. A little breathiness is okay while you learn.'],
      outside: ['Outside your comfortable range', m < (p ? p.low : 0)
        ? 'This is below your comfortable range. Lower notes need relaxation, not pressure. Try it gently, or sing it an octave higher.'
        : 'This is above your comfortable range. Approach it with sirens ("woo" slides), never by shouting. Sing it an octave lower for now.'],
    }[reg];
    const other = sharp ? `Also called <b>${flatName}</b>. ` : '';
    $('#note-info').innerHTML = `
      <div class="note-head"><span class="big">${name}</span>
        <span class="muted">${Pitch.solfege(m)} · ${Pitch.midiToFreq(m).toFixed(1)} Hz</span></div>
      <p>${other}One octave up is <b>${Pitch.midiName(m + 12)}</b> (${Pitch.midiToFreq(m + 12).toFixed(0)} Hz), one octave down is <b>${Pitch.midiName(m - 12)}</b>.</p>
      ${regInfo ? `<h3>${regInfo[0]}</h3><p>${regInfo[1]}</p>` : '<p class="muted">Set up your voice profile (tab 1) to get advice tailored to your voice.</p>'}
      <h3>How to hold ${name}</h3>
      <ol class="small">
        <li>Press ▶ and listen. Hum it quietly back first.</li>
        <li>Breathe low, then open to "ah" and keep the same pitch.</li>
        <li>Watch the tuner needle. Keep it in the green zone and keep your air steady.</li>
        <li>Aim for 5 seconds, then 8, then 12. Stop before you run out of air.</li>
      </ol>
      <div class="row wrap">
        <button class="btn" id="ni-play">▶ Play ${name}</button>
        <button class="btn" id="ni-fifth">▶ ${name} → 5th → octave</button>
        <button class="btn primary" id="ni-hold">Practise holding ${name} →</button>
      </div>`;
    $('#ni-play').addEventListener('click', () => AudioEngine.playTone(m, 1.6));
    $('#ni-fifth').addEventListener('click', () => AudioEngine.playSequence([m, m + 7, m + 12, m + 7, m], 0.5));
    $('#ni-hold').addEventListener('click', () => { TunerView.setTarget(m); App.show('tuner'); });
  }

  return { init, enter, onProfile };
})();
