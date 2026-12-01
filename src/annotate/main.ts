/**
 * Annotation page for the key-art narrator (annotate.html): renders the LIVE drawing from source, lets you pin
 * notes (click) or mark areas (shift-drag) on any rig state, and saves them to director/reviews/keyart/notes.json
 * through the dev server (vite.config.ts → /__notes). Claude answers notes in that file (reply + before/after
 * crops); this page polls it, so answers appear here, and Vite reloads the page whenever the drawing changes.
 */
import { frameSvg } from './frame';
import { CATEGORIES, PRESETS, type Note } from './presets';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLDivElement>('canvas');
const viewport = $<HTMLDivElement>('viewport');
const list = $<HTMLDivElement>('list');
const stateSel = $<HTMLSelectElement>('state');
const zoomSel = $<HTMLSelectElement>('zoom');
const filterSel = $<HTMLSelectElement>('filter');
const filterStateSel = $<HTMLSelectElement>('filterState');
const gridBox = $<HTMLInputElement>('grid');
const pinsBox = $<HTMLInputElement>('pins');
const saveLbl = $<HTMLSpanElement>('save');

let notes: Note[] = [];
let selected: string | null = null;
let saveTimer: number | undefined;
let pendingSave = false;

// per-viewer conveniences (zoom, state, scroll); the notes themselves live in the project file
const prefs = (() => { try { return JSON.parse(localStorage.getItem('annotate-prefs') ?? '{}'); } catch { return {}; } })();
const savePrefs = () => { try { localStorage.setItem('annotate-prefs', JSON.stringify({ state: stateSel.value, zoom: zoomSel.value, grid: gridBox.checked, filter: filterSel.value, sx: viewport.scrollLeft, sy: viewport.scrollTop })); } catch { /* storage unavailable */ } };

for (const [k, p] of Object.entries(PRESETS)) {
  stateSel.add(new Option(p.label, k));
  filterStateSel.add(new Option(p.label, k));
}
stateSel.value = prefs.state && PRESETS[prefs.state] ? prefs.state : 'rest';
zoomSel.value = prefs.zoom ?? '3';
gridBox.checked = !!prefs.grid;
filterSel.value = prefs.filter ?? 'open';

const z = () => +zoomSel.value;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function gridSvg(): string {
  let g = '';
  for (let x = 0; x <= 1280; x += 10) g += `<line x1="${x}" y1="0" x2="${x}" y2="720" stroke="${x % 20 ? '#00e5ff' : '#ff2bd6'}" stroke-width="${x % 20 ? 0.2 : 0.35}" opacity="0.5"/>`;
  for (let y = 0; y <= 720; y += 10) g += `<line x1="0" y1="${y}" x2="1280" y2="${y}" stroke="${y % 20 ? '#00e5ff' : '#ff2bd6'}" stroke-width="${y % 20 ? 0.2 : 0.35}" opacity="0.5"/>`;
  for (let x = 0; x <= 1280; x += 40) for (let y = 0; y <= 720; y += 40) g += `<text x="${x + 0.6}" y="${y + 3.4}" font-size="3" font-family="monospace" fill="#ff2bd6">${x},${y}</text>`;
  return g;
}

function renderStage() {
  const k = z();
  canvas.style.width = `${1280 * k}px`;
  canvas.style.height = `${720 * k}px`;
  const marks = pinsBox.checked ? notes.filter((n) => n.state === stateSel.value || filterStateSel.value === '') : [];
  canvas.innerHTML = `<svg viewBox="0 0 1280 720" width="${1280 * k}" height="${720 * k}">${frameSvg(stateSel.value)}${gridBox.checked ? gridSvg() : ''}</svg>` +
    marks.map((n) => {
      const cls = `${n.status === 'open' ? (n.severity === 'major' ? 'major' : '') : n.status} ${n.id === selected ? 'sel' : ''}`;
      const box = n.w && n.h ? `<div class="box ${cls}" style="left:${n.x * k}px;top:${n.y * k}px;width:${n.w * k}px;height:${n.h * k}px"></div>` : '';
      return `${box}<div class="pin ${cls}" data-id="${n.id}" style="left:${n.x * k}px;top:${n.y * k}px" title="${esc(n.text)}"><b>${n.n}</b></div>`;
    }).join('');
}

function renderList() {
  const shown = notes.filter((n) => (filterSel.value === 'all' || n.status === filterSel.value || (filterSel.value === 'open' && n.status === 'open')) && (!filterStateSel.value || n.state === filterStateSel.value));
  if (!shown.length) { list.innerHTML = `<div class="empty">No ${filterSel.value === 'all' ? '' : filterSel.value} notes${filterStateSel.value ? ' on this state' : ''}. Click the drawing to add one.</div>`; return; }
  list.innerHTML = shown.map((n) => `
    <div class="note ${n.id === selected ? 'sel' : ''}" data-id="${n.id}">
      <div class="row">
        <span class="num">#${n.n}</span>
        <select data-f="category">${CATEGORIES.map((c) => `<option ${c === n.category ? 'selected' : ''}>${c}</option>`).join('')}</select>
        <select data-f="severity"><option ${n.severity === 'minor' ? 'selected' : ''}>minor</option><option ${n.severity === 'major' ? 'selected' : ''}>major</option></select>
        <span class="tag ${n.status}">${n.status}</span>
        <span class="where">${PRESETS[n.state]?.label ?? n.state} · ${Math.round(n.x)},${Math.round(n.y)}${n.w ? ` ${Math.round(n.w)}×${Math.round(n.h!)}` : ''}</span>
      </div>
      <textarea data-f="text" placeholder="What should change here?">${esc(n.text)}</textarea>
      <div class="row" style="margin:6px 0 0">
        ${n.status !== 'open' ? '<button data-a="reopen">Reopen</button>' : '<button data-a="wontfix">Won\'t fix</button>'}
        <button data-a="go">Show</button>
        <button data-a="del" class="x">Delete</button>
      </div>
      ${n.reply ? `<div class="reply">${esc(n.reply)}${n.before || n.after ? `<br>${n.before ? `<a href="/${n.before}" target="_blank">before</a>` : ''} ${n.after ? `<a href="/${n.after}" target="_blank">after</a>` : ''}` : ''}</div>` : ''}
    </div>`).join('');
}

const render = () => { renderStage(); renderList(); };

function scheduleSave() {
  pendingSave = true;
  saveLbl.textContent = 'saving…';
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(async () => {
    try {
      const r = await fetch('/__notes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(notes) });
      saveLbl.textContent = r.ok ? 'saved' : 'save failed';
    } catch { saveLbl.textContent = 'save failed'; }
    pendingSave = false;
  }, 500);
}

function addNote(x: number, y: number, w?: number, h?: number) {
  const now = new Date().toISOString();
  const n: Note = {
    id: Math.random().toString(36).slice(2, 10), n: notes.reduce((m, o) => Math.max(m, o.n), 0) + 1,
    x, y, ...(w && h ? { w, h } : {}), state: stateSel.value, category: guessCategory(x + (w ?? 0) / 2, y + (h ?? 0) / 2), severity: 'minor',
    text: '', status: 'open', created: now, updated: now,
  };
  notes.push(n);
  selected = n.id;
  if (filterSel.value === 'done') filterSel.value = 'open';
  render();
  scheduleSave();
  (list.querySelector(`.note[data-id="${n.id}"] textarea`) as HTMLTextAreaElement | null)?.focus();
}

/** rough guess from where the pin lands (full-frame), so most notes need no category change */
function guessCategory(x: number, y: number): string {
  if (y < 220 && x > 450 && x < 620) return 'face';
  if (y >= 220 && y < 255 && x > 500 && x < 610) return 'eyes';
  if (y >= 255 && y < 290 && x > 555 && x < 600) return 'nose';
  if (y >= 290 && y < 320 && x > 535 && x < 600) return 'mouth';
  if (y >= 230 && y < 300 && x < 500) return 'hair';
  if (y >= 260 && y < 400 && x > 480 && x < 620) return 'beard';
  if (y >= 400 && y < 480 && x > 480 && x < 700) return 'hands';
  if (y >= 480 && y < 700 && x > 440 && x < 760) return 'legs';
  if (x > 280 && x < 720) return 'body';
  return 'room';
}

// --- stage interaction: click = pin, shift-drag = area box
let drag: { x0: number; y0: number; el: HTMLDivElement } | null = null;
const pt = (e: MouseEvent) => { const r = canvas.getBoundingClientRect(); return { x: (e.clientX - r.left) / z(), y: (e.clientY - r.top) / z() }; };
canvas.addEventListener('mousedown', (e) => {
  const pin = (e.target as HTMLElement).closest('.pin') as HTMLElement | null;
  if (pin) { selected = pin.dataset.id!; render(); list.querySelector('.note.sel')?.scrollIntoView({ block: 'nearest' }); return; }
  const p = pt(e);
  if (e.shiftKey) {
    const el = document.createElement('div');
    el.className = 'box sel';
    canvas.appendChild(el);
    drag = { x0: p.x, y0: p.y, el };
  } else addNote(p.x, p.y);
});
window.addEventListener('mousemove', (e) => {
  if (!drag) return;
  const p = pt(e), k = z();
  const x = Math.min(p.x, drag.x0), y = Math.min(p.y, drag.y0);
  Object.assign(drag.el.style, { left: `${x * k}px`, top: `${y * k}px`, width: `${Math.abs(p.x - drag.x0) * k}px`, height: `${Math.abs(p.y - drag.y0) * k}px` });
});
window.addEventListener('mouseup', (e) => {
  if (!drag) return;
  const p = pt(e);
  const x = Math.min(p.x, drag.x0), y = Math.min(p.y, drag.y0), w = Math.abs(p.x - drag.x0), h = Math.abs(p.y - drag.y0);
  drag = null;
  if (w < 3 || h < 3) addNote(p.x, p.y); else addNote(x, y, w, h);
});

// --- note list editing
list.addEventListener('input', (e) => {
  const t = e.target as HTMLTextAreaElement | HTMLSelectElement;
  const card = t.closest('.note') as HTMLElement | null;
  const n = notes.find((o) => o.id === card?.dataset.id);
  if (!n || !t.dataset.f) return;
  (n as unknown as Record<string, string>)[t.dataset.f] = t.value;
  n.updated = new Date().toISOString();
  if (t.dataset.f !== 'text') renderStage();
  scheduleSave();
});
list.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
  const card = (e.target as HTMLElement).closest('.note') as HTMLElement | null;
  if (!card) return;
  const n = notes.find((o) => o.id === card.dataset.id);
  if (!n) return;
  selected = n.id;
  if (b?.dataset.a === 'del') { if (!confirm(`Delete note #${n.n}?`)) return; notes = notes.filter((o) => o !== n); selected = null; scheduleSave(); }
  else if (b?.dataset.a === 'wontfix') { n.status = 'wontfix'; n.updated = new Date().toISOString(); scheduleSave(); }
  else if (b?.dataset.a === 'reopen') { n.status = 'open'; n.updated = new Date().toISOString(); scheduleSave(); }
  else if (b?.dataset.a === 'go' || !b) {
    if (stateSel.value !== n.state) { stateSel.value = n.state; }
    const k = z();
    viewport.scrollTo({ left: n.x * k - viewport.clientWidth / 2, top: n.y * k - viewport.clientHeight / 2, behavior: 'smooth' });
  }
  if (b || (e.target as HTMLElement).tagName !== 'TEXTAREA') render();
});

for (const el of [stateSel, zoomSel, gridBox, pinsBox]) el.addEventListener('change', () => { renderStage(); savePrefs(); });
for (const el of [filterSel, filterStateSel]) el.addEventListener('change', () => { render(); savePrefs(); });
viewport.addEventListener('scroll', () => savePrefs(), { passive: true });

// --- load + poll for Claude's replies (skipped while you are typing or a save is pending)
async function load() {
  try {
    const r = await fetch('/__notes');
    const d = await r.json();
    const incoming: Note[] = d.notes ?? [];
    if (JSON.stringify(incoming) !== JSON.stringify(notes)) { notes = incoming; render(); }
  } catch { saveLbl.textContent = 'offline'; }
}
void load().then(() => {
  render();
  if (prefs.sx || prefs.sy) viewport.scrollTo(prefs.sx ?? 0, prefs.sy ?? 0);
  else viewport.scrollTo({ left: 560 * z() - viewport.clientWidth / 2, top: 330 * z() - viewport.clientHeight / 2 });
});
setInterval(() => { if (!pendingSave && document.activeElement?.tagName !== 'TEXTAREA') load(); }, 4000);
