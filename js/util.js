// Small DOM helpers, storage, keyboard widget
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'html') e.innerHTML = v;
    else e.setAttribute(k, v);
  }
  for (const k of kids) if (k != null) e.append(k.nodeType ? k : document.createTextNode(k));
  return e;
}

function fmtTime(s) {
  s = Math.max(0, s);
  const m = Math.floor(s / 60);
  const ss = Math.floor(s % 60).toString().padStart(2, '0');
  return `${m}:${ss}`;
}

function toast(msg, kind = 'info') {
  const t = el('div', { class: `toast ${kind}` }, msg);
  $('#toasts').append(t);
  setTimeout(() => t.classList.add('show'), 10);
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, 4200);
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function percentile(sorted, p) {
  if (!sorted.length) return null;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(p * (sorted.length - 1))))];
}

// Piano keyboard (DOM). opts: {from, to, classFor(m), labelFor(m), onClick(m)}
function renderKeyboard(container, opts) {
  const { from, to, classFor = () => '', labelFor = (m) => (Pitch.pc(m) === 0 ? Pitch.midiName(m) : ''), onClick } = opts;
  container.innerHTML = '';
  container.classList.add('kbd');
  const whites = [];
  for (let m = from; m <= to; m++) if (!Pitch.isBlack(m)) whites.push(m);
  const w = 100 / whites.length;
  let wi = 0;
  for (let m = from; m <= to; m++) {
    const black = Pitch.isBlack(m);
    const k = el('div', { class: `key ${black ? 'black' : 'white'} ${classFor(m)}`, 'data-midi': m, title: `${Pitch.midiName(m)} · ${Pitch.midiToFreq(m).toFixed(1)} Hz` });
    if (black) {
      k.style.left = `${wi * w - w * 0.32}%`;
      k.style.width = `${w * 0.64}%`;
    } else {
      k.style.left = `${wi * w}%`;
      k.style.width = `${w}%`;
      const lab = labelFor(m);
      if (lab) k.append(el('span', { class: 'klabel' }, lab));
      wi++;
    }
    if (onClick) k.addEventListener('pointerdown', (e) => { e.preventDefault(); onClick(m, k); });
    container.append(k);
  }
}

// IndexedDB store for user songs (audio blobs + melody notes)
const DB = (() => {
  let dbp = null;
  function open() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open('voicecoach', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('songs', { keyPath: 'id' });
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return dbp;
  }
  async function tx(mode, fn) {
    const db = await open();
    return new Promise((res, rej) => {
      const t = db.transaction('songs', mode);
      const req = fn(t.objectStore('songs'));
      t.oncomplete = () => res(req && req.result);
      t.onerror = () => rej(t.error);
    });
  }
  return {
    all: () => tx('readonly', (s) => s.getAll()),
    put: (song) => tx('readwrite', (s) => s.put(song)),
    del: (id) => tx('readwrite', (s) => s.delete(id)),
  };
})();
