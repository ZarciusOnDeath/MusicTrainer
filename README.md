# VoiceCoach 🎤

A browser-based singing trainer. Speak normally, and it works out your voice type, range and a key that suits you. Then it coaches you to hit and hold notes, and lets you sing along with your own songs on a scrolling FL-Studio-style piano roll.

Everything runs locally in your browser. Nothing is uploaded anywhere.

## Features

**Profiles**: Each singer gets their own profile, chosen from the 👤 menu at the top. A profile keeps its own voice map, training level, session history, per-note accuracy, and the key and best score for every song. Songs are saved in the browser and shared by all profiles. **⚙ Manage profiles & backup** exports everything, including song audio, to a single file and imports it again on another computer.

**Voice bar**: Shown at the top of every screen, including while you practise a song. It shows your natural pitch, your scale, your range and voice type, and the current training step with Skip/Next.

**Train**: Your voice map ("Your natural pitch is A3. Your scale is B♭ major…") with a chart of your chest, mixed and head voice, followed by a training session curated from it:
1. Hum your natural pitch
2. Hold Do, Mi and Sol of your scale
3. Sing your scale, then five-note scales, on the piano roll
4. Gentle stretches at the low and high ends of your range
5. **Focus notes**: the notes you've been least accurate on
6. A song of your choice, automatically moved into your range

Hold steps move on automatically when you hit the goal. Song steps record your score. Finishing most of a session levels you up, so the next session asks for longer holds (4 → 12 s). A keyboard heat-map shows your accuracy on every note, and the history lists your past sessions.

**1 · My Voice**: Read a sentence aloud. The app measures your speaking pitch and estimates:
- voice type (bass, baritone, tenor, alto, mezzo-soprano or soprano)
- comfortable singing range (two optional steps, "go low" and "go high", measure it exactly)
- your best key and scale (with do-re-mi), shown on a keyboard
- where your chest, mixed and head voice sit

**2 · Tuner & Hold**: A live tuning gauge: the needle shows flat (left) or sharp (right) in cents, with a green zone at ±15 cents.
- Pick a target note, hear it, then sing it
- A hold ring fills while you stay in tune, toward a goal (3 to 20 s)
- Steadiness and accuracy meters
- Coaching tips that react to your voice: flat, sharp, wavering, or the wrong note (with "go up 2 semitones" hints)
- A pitch-over-time graph

**3 · Notes**: A tappable keyboard showing your range, your scale and your speaking pitch. Each note shows its frequency, solfège, register (chest, mix or head) and how to hold it.

**4 · Songs**: Add songs and practise along:
- **Backing track**: any audio file (mp3, wav, m4a…)
- **Melody** from one of:
  - automatic detection from the audio (best with vocals-only or a cappella tracks)
  - a **MIDI file** (most accurate; choose the melody track)
  - **typed notes**, e.g. `C4 D4 E4:2 R:1 Bb4:0.5` (number = beats)
- Built-in songs plus warm-ups generated from *your* key (scale, long tones, five-note scales)

**Practice mode**: The notes scroll past a playhead like FL Studio's piano roll, and your voice is drawn as a live line (green = on pitch, orange = off). The display shows the note to sing, the note you're singing, and an arrow (▲ higher or ▼ lower).
- **Fit my voice** transposes the melody into your range. With a backing track it shifts by octaves only, because audio can't change key.
- Guide melody on/off, speed (synth-only songs), zoom, melody sync, and voice-delay compensation
- "Any octave counts" lets e.g. a baritone sing a soprano melody an octave down
- At the end you get a score, notes hit, and whether you tend to sing flat or sharp

## Running it

It's a static site with no build step. The microphone needs `localhost` or `https`:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000 in Chrome, Edge or Firefox and allow the microphone.

It can also be hosted on GitHub Pages or any static host.

**Wear headphones** when practising with songs, so the music doesn't leak into the mic.

## Files

| File | Purpose |
|---|---|
| `js/pitch.js` | YIN pitch detection, note maths, melody extraction from audio |
| `js/audio.js` | Microphone capture and the synth for reference tones and the guide melody |
| `js/profile.js` | Voice type, range, key and register model; multiple profiles (`Users`) |
| `js/coach.js` | Voice map, curated training plan, session runner, voice bar |
| `js/midi.js` | MIDI parser, typed-note parser, auto-fit transposition |
| `js/roll.js` | Piano-roll canvas renderer |
| `js/view-*.js` | The individual screens |
| `js/main.js` | App shell, tabs, shared pitch loop |

## Running on Streamlit

`streamlit_app.py` inlines the page, styles and scripts into a single document and shows it in a Streamlit component. All audio processing still runs in the browser.

```bash
pip install -r requirements.txt
```

```bash
streamlit run streamlit_app.py
```

**Deploy to Streamlit Community Cloud:** push this repo to GitHub, go to https://share.streamlit.io → **Create app**, pick the repo and branch, and set the main file to `streamlit_app.py`. The app is served over https, so the microphone works.

Add `?height=1200` to the URL to make the embedded app taller.
