/* Interface de Scan papier. Un document = des pages ; une page garde la photo
   d'origine (src) et ses réglages, on peut donc tout corriger plus tard. */
{
const $ = id => document.getElementById(id), app = $('app'), layer = $('layer');
const framed = self !== top;                       // affiché dans une autre page (aperçu)
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const LONG = 2400, PREVIEW = 1300, VERSION = 4;
const ICON = {
  cam: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.6"/>', vid: '<path d="M3 6h12v12H3zM15 10l6-3v10l-6-3"/>', img: '<path d="M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4"/><circle cx="15.5" cy="9" r="1.2"/>',
  back: '<path d="M15 5l-7 7 7 7"/>', left: '<path d="M14 6l-6 6 6 6"/>', right: '<path d="M10 6l6 6-6 6"/>', share: '<path d="M12 15V3M8 7l4-4 4 4M6 11H5v10h14V11h-1"/>', more: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/>',
  crop: '<path d="M7 2v15h15M2 7h15v15"/>', rot: '<path d="M20 12a8 8 0 1 1-3-6.2M17 2v4h-4"/>', fil: '<circle cx="12" cy="12" r="8"/><path d="M12 4v16M12 8h7M12 12h8M12 16h7"/>', sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6L19 19M5 19l1.4-1.4M17.6 6.4L19 5"/>',
  pen: '<path d="M4 20l1-5L16 4l4 4L9 19z"/>', txt: '<path d="M5 7V5h14v2M12 5v14M9 19h6"/>', hide: '<path d="M8 20h12M5 15L14 5l6 6-8 9H9z"/>', hi: '<path d="M8 15L16 4l5 4-9 10zM8 15l-3 5h5l2-2"/>', sign: '<path d="M3 17c4 0 6-12 9-12s-3 12 0 12 3-5 5-5 0 4 4 4M3 21h18"/>',
  undo: '<path d="M8 5L4 9l4 4M4 9h10a6 6 0 0 1 0 12h-3"/>', bin: '<path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13"/>', plus: '<path d="M12 5v14M5 12h14"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>', ok: '<path d="M5 13l5 5L19 7"/>', find: '<circle cx="11" cy="11" r="6"/><path d="M16 16l4 4"/>', auto: '<path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M8 9h8v6H8z"/>', full: '<path d="M4 4h16v16H4z"/>', name: '<path d="M4 19h16M6 15l1-4 8-8 3 3-8 8z"/>', down: '<path d="M12 4v11M8 11l4 4 4-4M5 20h14"/>',
};
const ic = n => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'i'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = ICON[n]; return s; };
function h(tag, props, ...kids) {
  const [t, ...cl] = tag.split('.'), e = document.createElement(t || 'div'); if (cl.length) e.className = cl.join(' ');
  for (const [k, v] of Object.entries(props || {})) k.startsWith('on') ? e.addEventListener(k.slice(2), v) : k in e && k !== 'list' ? e[k] = v : v != null && e.setAttribute(k, v);
  e.append(...kids.flat().filter(k => k != null && k !== false)); return e;
}
const btn = (cls, icon, label, on, extra) => h('button' + (cls && '.' + cls), { type: 'button', onclick: on, ...extra }, icon && ic(icon), label);
const iconBtn = (icon, name, on, extra) => btn('', icon, null, on, { 'aria-label': name, ...extra });
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const plural = n => n + (n > 1 ? ' pages' : ' page');
const day = t => new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
let toastT; const toast = m => { $('toast').textContent = m; $('toast').classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => $('toast').classList.remove('on'), 3200); };
async function busy(text, fn) {
  $('busyText').textContent = text; $('busy').hidden = false;
  await new Promise(r => requestAnimationFrame(() => setTimeout(r, 30)));
  try { return await fn(t => $('busyText').textContent = t); }
  catch (e) { console.error(e); toast(e?.name === 'QuotaExceededError' ? 'Plus assez de place sur le téléphone.' : e?.say || 'Cette opération a échoué. Réessayez.'); }
  finally { $('busy').hidden = true; }
}
const fail = say => Object.assign(Error(say), { say });

/* ---------- Mémoire du téléphone ---------- */
const mem = { docs: new Map(), pages: new Map() }; let dbp;
const open = () => dbp ??= new Promise((res, rej) => {
  const r = indexedDB.open('scan-papier', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('docs', { keyPath: 'id' }); r.result.createObjectStore('pages', { keyPath: 'id' }); };
  r.onsuccess = () => { r.result.onclose = () => { dbp = null; }; res(r.result); }; r.onerror = () => rej(r.error);
}).catch(() => { toast('Mémoire indisponible : vos scans seront perdus à la fermeture.'); return null; });
async function tx(store, mode, fn) { // iOS coupe parfois la base en arrière-plan : on se reconnecte une fois
  try { return await tx1(store, mode, fn); }
  catch (e) { if (e?.name === 'QuotaExceededError' || e?.name === 'DataCloneError') throw e; const old = dbp; dbp = null; try { (await old)?.close(); } catch {} return tx1(store, mode, fn); }
}
async function tx1(store, mode, fn) {
  const db = await open(); if (!db) return;
  return new Promise((res, rej) => { const t = db.transaction(store, mode), r = fn(t.objectStore(store)); t.oncomplete = () => res(r?.result); t.onabort = t.onerror = () => rej(t.error || r?.error); });
}
const put = async (s, v) => { await tx(s, 'readwrite', o => o.put(v)); if (!await open()) mem[s].set(v.id, v); };
const get = async (s, id) => await open() ? tx(s, 'readonly', o => o.get(id)) : mem[s].get(id);
const all = async s => await open() ? tx(s, 'readonly', o => o.getAll()) : [...mem[s].values()];
const del = async (s, id) => { await tx(s, 'readwrite', o => o.delete(id)); mem[s].delete(id); };
/* Pages : les images sont gardées en octets, à part de la fiche. Safari peut rendre
   illisible un Blob relu de la base dès que sa fiche est réécrite. */
async function putMany(list) { await tx('pages', 'readwrite', o => { let q; for (const v of list) q = o.put(v); return q; }); if (!await open()) list.forEach(v => mem.pages.set(v.id, v)); }
const jpg = b => new Blob([b], { type: 'image/jpeg' });
async function savePage(p, { src, out, thumb } = {}) {
  const { src: _s, out: _o, thumb: _t, ...card } = p, list = [];
  if (src) list.push({ id: p.id + ':src', b: await src.arrayBuffer() });
  if (out) list.push({ id: p.id + ':out', b: await out.arrayBuffer() });
  if (thumb) p.thumbBuf = await thumb.arrayBuffer();
  await putMany([...list, { ...card, thumbBuf: p.thumbBuf }]);
}
async function loadPage(id) {
  const p = await get('pages', id); if (!p) return null;
  if (p.src) { // ancien format : conversion à la première lecture
    try { await savePage(p, { src: p.src, out: p.out, thumb: p.thumb }); } catch (e) { const n = await get('pages', id); if (n && !n.src) return loadPage(id); console.error(e); return p; }
    delete p.src; delete p.out;
  }
  if (p.thumbBuf) p.thumb = jpg(p.thumbBuf);
  return p;
}
async function pic(p, k) { // k : 'src' (photo d'origine) ou 'out' (page nettoyée)
  if (p[k]) return p[k];
  const r = await get('pages', p.id + ':' + k); if (!r) throw fail('Image introuvable pour cette page.');
  return jpg(r.b);
}
const dropPage = async id => { for (const k of ['', ':src', ':out']) await del('pages', id + k); };
const free = (...l) => l.forEach(c => { if (c) c.width = c.height = 0; }); // Safari limite la mémoire des images
const pref = (k, v) => { try { if (v === undefined) return JSON.parse(localStorage.getItem('sp-' + k)); localStorage.setItem('sp-' + k, JSON.stringify(v)); } catch { return null; } };

let urls = []; const urlOf = b => { const u = URL.createObjectURL(b); urls.push(u); return u; };
let leaving = []; const onLeave = fn => leaving.push(fn); // ménage à faire quand la vue affichée est remplacée
function show(...kids) { const old = urls, bye = leaving; urls = []; leaving = []; layer.replaceChildren(); app.replaceChildren(h('.view', {}, ...kids)); bye.forEach(f => f()); setTimeout(() => old.forEach(URL.revokeObjectURL), 500); }
/* Une feuille du bas ; renvoie une fonction pour la fermer */
function sheet(title, ...kids) {
  const box = h('.sheet', { role: 'dialog', 'aria-label': title }, h('h2', {}, title), ...kids);
  const sh = h('.shade', { onclick: e => e.target === sh && sh.remove(), onkeydown: e => e.key === 'Escape' && sh.remove() }, box);
  layer.append(sh); box.tabIndex = -1; box.style.outline = 'none'; box.focus();
  return () => sh.remove();
}
const seg = (opts, val, on) => { const s = h('.seg', {}); opts.forEach(([v, l]) => s.append(h('button', { type: 'button', 'aria-pressed': v === val, onclick: e => { [...s.children].forEach(b => b.setAttribute('aria-pressed', b === e.currentTarget)); on(v); } }, l))); return s; };
function confirmBox(title, text, yes, fn) {
  const close = sheet(title, h('p.note', {}, text), h('.acts', {}, btn('alt', null, 'Annuler', () => close()), btn('alt.danger', null, yes, () => { close(); fn(); })));
}

/* ---------- Images ---------- */
const toBlob = (c, q = .88) => new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(Error('jpeg')), 'image/jpeg', q));
async function toCanvas(blob, long = 3200) {
  const u = URL.createObjectURL(blob), im = new Image();
  try { im.src = u; await im.decode().catch(() => im.complete && im.naturalWidth ? 0 : new Promise((y, n) => { im.onload = y; im.onerror = n; im.src = u; })); const k = Math.min(1, long / Math.max(im.naturalWidth, im.naturalHeight)), c = Scan.mk(im.naturalWidth * k, im.naturalHeight * k); const x = Scan.ctx2(c); if (!x) throw fail('Mémoire du téléphone saturée. Fermez puis rouvrez l’application.'); x.imageSmoothingQuality = 'high'; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height); return c; }
  catch (e) { if (e?.say) throw e; throw fail('Cette image ne peut pas être lue.'); }
  finally { URL.revokeObjectURL(u); }
}
function stroke(x, pts, W, H, w, c) {
  x.strokeStyle = x.fillStyle = c; x.lineWidth = w; x.lineCap = x.lineJoin = 'round'; x.beginPath();
  if (pts.length === 1) { x.arc(pts[0][0] * W, pts[0][1] * H, w / 2, 0, 7); x.fill(); return; }
  x.moveTo(pts[0][0] * W, pts[0][1] * H);
  for (let i = 1; i < pts.length - 1; i++) x.quadraticCurveTo(pts[i][0] * W, pts[i][1] * H, (pts[i][0] + pts[i + 1][0]) / 2 * W, (pts[i][1] + pts[i + 1][1]) / 2 * H);
  const l = pts[pts.length - 1]; x.lineTo(l[0] * W, l[1] * H); x.stroke();
}
const FONT = '-apple-system,Helvetica,Arial,sans-serif';
function extent(x, m, W, H) { // boîte d'un texte ou d'une signature, en pixels
  const u = Math.min(W, H);
  if (m.t === 'sign') { const w = m.s * u, hh = w * m.ar; return { x: m.x * W - w / 2, y: m.y * H - hh / 2, w, h: hh }; }
  x.font = `500 ${m.s * u}px ${FONT}`; const L = m.txt.split('\n'), w = Math.max(...L.map(l => x.measureText(l).width)), hh = L.length * m.s * u * 1.25;
  return { x: m.x * W - w / 2, y: m.y * H - hh / 2, w, h: hh };
}
function drawMarks(c, marks, sel) {
  const x = c.getContext('2d'), W = c.width, H = c.height, u = Math.min(W, H);
  for (const m of marks) {
    x.save();
    if (m.t === 'box') { x.fillStyle = m.c; x.fillRect(Math.floor(Math.min(m.x0, m.x1) * W), Math.floor(Math.min(m.y0, m.y1) * H), Math.ceil(Math.abs(m.x1 - m.x0) * W) + 1, Math.ceil(Math.abs(m.y1 - m.y0) * H) + 1); }
    if (m.t === 'pen') stroke(x, m.pts, W, H, m.w * u, m.c);
    if (m.t === 'hi') { x.globalCompositeOperation = 'multiply'; stroke(x, m.pts, W, H, m.w * u, m.c); }
    if (m.t === 'text' || m.t === 'sign') {
      const b = extent(x, m, W, H);
      if (m.t === 'sign') { x.translate(b.x, b.y); for (const s of m.strokes) stroke(x, s, b.w, b.h, Math.max(1, b.w * .014), m.c); x.translate(-b.x, -b.y); }
      else { x.fillStyle = m.c; x.textBaseline = 'middle'; m.txt.split('\n').forEach((l, i) => x.fillText(l, b.x, b.y + (i + .5) * m.s * u * 1.25)); }
      if (m === sel) { const p = u * .012; x.strokeStyle = '#2b62ff'; x.lineWidth = Math.max(2, u * .003); x.setLineDash([u * .012, u * .008]); x.strokeRect(b.x - p, b.y - p, b.w + 2 * p, b.h + 2 * p); }
    }
    x.restore();
  }
}
/* Les annotations suivent la feuille quand on la recadre ou la pivote */
const turn = ([x, y], n) => { n = ((n % 4) + 4) % 4; while (n--) [x, y] = [1 - y, x]; return [x, y]; };
function moveMarks(marks, map) {
  return marks.map(m => {
    if (m.pts) return { ...m, pts: m.pts.map(map) };
    if (m.t === 'box') { const P = [[m.x0, m.y0], [m.x1, m.y0], [m.x1, m.y1], [m.x0, m.y1]].map(map), X = P.map(p => p[0]), Y = P.map(p => p[1]); return { ...m, x0: Math.min(...X), x1: Math.max(...X), y0: Math.min(...Y), y1: Math.max(...Y) }; }
    const [x, y] = map([m.x, m.y]); return { ...m, x, y };
  });
}
const spin = (c, n) => { const o = Scan.rotate(c, n); if (o !== c) free(c); return o; };
const flat = (src, p, long) => spin(Scan.warp(src, p.quad, long), p.rot);
async function finish(p) { // calcule l'image finale de la page
  const s = await toCanvas(await pic(p, 'src')), base = flat(s, p, LONG); free(s);
  const c = Scan.filter(base, p.filter, p.light, p.contrast); free(base); drawMarks(c, p.marks);
  const out = await toBlob(c), sm = Scan.resize(c, 520), thumb = await toBlob(sm, .8);
  p.w = c.width; p.h = c.height; free(c, sm); delete p.todo;
  await savePage(p, { src: p.src, out, thumb }); delete p.src; delete p.out; p.thumb = thumb;
}
const detect = c => { try { return Scan.detect(c); } catch (e) { console.error(e); return { quad: Scan.full(), found: false }; } };
async function newPage(canvas) {
  const d = detect(canvas);
  return { id: uid(), src: await toBlob(canvas, .9), quad: d.quad, found: d.found, rot: 0, filter: pref('filter') || 'net', light: 0, contrast: 0, marks: [] };
}

/* ---------- Prise de vue ---------- */
let target = null; // document qui reçoit les pages, ou null pour un nouveau
function capture(doc) {
  target = doc;
  const go = id => () => { close(); $(id).value = ''; $(id).click(); };
  const opt = (i, b, s, id) => h('button.opt', { type: 'button', onclick: go(id) }, ic(i), h('span', {}, h('b', {}, b), h('small', {}, s)));
  const close = sheet(doc ? 'Ajouter des pages' : 'Nouveau scan',
    opt('cam', 'Prendre une photo', 'Le plus net, une page à la fois', 'inPhoto'),
    opt('vid', 'Filmer', 'Montrez chaque page une ou deux secondes', 'inVideo'),
    opt('img', 'Choisir dans mes photos', 'Une ou plusieurs photos, ou une vidéo', 'inFiles'),
    btn('cancel', null, 'Annuler', () => close()));
}
async function addPages(pages) {
  const now = Date.now(); let d = target;
  if (!d) {
    const base = 'Scan du ' + day(now), names = new Set((await all('docs')).map(x => x.name)); let name = base, i = 2; while (names.has(name)) name = `${base} (${i++})`;
    d = { id: uid(), name, created: now, pages: [] };
  }
  d.pages.push(...pages.map(p => p.id)); d.updated = now;
  await put('docs', d); target = d; navigator.storage?.persist?.().catch(() => {});
  return d;
}
async function importAll(list) { // photos ou images de vidéo ; une image illisible n'arrête pas les autres
  let bad = 0;
  const d = await busy('Préparation…', async say => {
    const out = []; let last;
    for (let i = 0; i < list.length; i++) {
      if (list.length > 1) say(`Page ${i + 1} sur ${list.length}…`);
      await new Promise(r => setTimeout(r, 20));
      try { const c = await toCanvas(list[i]), p = await newPage(c); free(c); await finish(p); out.push(p); }
      catch (e) { console.error(e); bad++; last = e; if (e?.name === 'QuotaExceededError') { bad = list.length - out.length; break; } }
    }
    if (!out.length) throw last;
    return keepPages(out);
  });
  if (!d) return;
  await docView(d.id); if (bad) toast(bad > 1 ? `${bad} images n’ont pas pu être ajoutées.` : 'Une image n’a pas pu être ajoutée.');
}
async function keepPages(pages) { try { return await addPages(pages); } catch (e) { for (const p of pages) await dropPage(p.id).catch(() => {}); throw e; } }
async function take(files, oneShot) {
  const isVid = f => f.type.startsWith('video/') || /\.(mov|mp4|m4v|webm)$/i.test(f.name), vids = files.filter(isVid), pics = files.filter(f => !isVid(f));
  if (oneShot && pics.length === 1) { // photo directe : on montre le cadrage
    const p = await busy('Recherche de la feuille…', async () => { const c = await toCanvas(pics[0]), n = await newPage(c); free(c); return n; });
    if (p) cropView(p, { fresh: true, back: () => target ? docView(target.id) : home(), done: async () => { const d = await busy('Nettoyage de la page…', async () => { const n = { ...p }; await finish(n); return keepPages([n]); }); if (!d) return false; docView(d.id); } });
    return;
  }
  let shots = [];
  if (vids.length) {
    const got = await busy('Lecture de la vidéo…', async say => { const r = []; for (const v of vids) r.push(...await Scan.videoFrames(v, k => say(`Lecture de la vidéo… ${Math.round(k * 100)} %`)).catch(() => { throw fail('Cette vidéo ne peut pas être lue. Essayez avec une photo.'); })); return r; });
    if (!got) return;
    shots = got;
  }
  if (!shots.length) { if (pics.length) importAll(pics); return; }
  const on = new Set(shots), label = () => `Ajouter ${plural(on.size)}`;
  const go = btn('go', null, label(), () => { close(); importAll([...pics, ...shots.filter(s => on.has(s)).map(s => s.blob)]); });
  const close = sheet(shots.length > 1 ? 'Pages trouvées dans la vidéo' : 'Page trouvée dans la vidéo', h('p.note', {}, 'Touchez une image pour la garder ou la retirer.'),
    h('.shots', {}, shots.map((s, i) => h('button', { type: 'button', 'aria-label': 'Image ' + (i + 1), 'aria-pressed': true, onclick: e => { const k = !on.has(s); k ? on.add(s) : on.delete(s); e.currentTarget.setAttribute('aria-pressed', k); go.textContent = label(); go.disabled = !on.size; } }, s.thumb))),
    h('.acts', {}, btn('alt', null, 'Annuler', () => close()), go));
}
for (const id of ['inPhoto', 'inVideo', 'inFiles']) $(id).addEventListener('change', e => { const f = [...e.target.files]; if (f.length) take(f, id === 'inPhoto'); });

/* ---------- Accueil ---------- */
const ART = `<svg viewBox="0 0 250 250" aria-hidden="true"><path d="M58 40l118-14 20 172-118 14z" fill="#d9ac00"/><path d="M48 32h96l34 34v142H48z" fill="#fff"/><path d="M144 32v34h34z" fill="#cfcab6"/><g stroke="#17150c" stroke-width="7" stroke-linecap="round"><path d="M68 62h48"/><path d="M68 88h88M68 108h88M68 128h62" stroke="#b9b39c" stroke-width="5"/></g><path d="M70 178c12-2 16-28 24-26s-8 26 2 25 10-14 16-12 2 11 16 8" fill="none" stroke="#2446d8" stroke-width="4.5" stroke-linecap="round"/><g fill="none" stroke="#17150c" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"><path d="M22 46V12h34M194 12h34v34M228 196v34h-34M56 230H22v-34"/></g></svg>`;
async function home() {
  const docs = (await all('docs')).sort((a, b) => b.updated - a.updated), thumbs = await Promise.all(docs.map(d => d.pages[0] ? loadPage(d.pages[0]) : null));
  const scan = h('.dock', {}, btn('go', 'cam', 'Scanner', () => capture(null)));
  if (!docs.length) { const e = h('.empty', {}); e.innerHTML = ART; e.append(h('h2', {}, 'Scannez votre premier papier'), h('p', {}, 'Une photo suffit. La feuille est recadrée, redressée et blanchie, puis devient un PDF.')); show(h('header.hero', {}, h('.wrap', {}, h('h1', {}, 'Scan papier'))), installTip(true) || '', e, scan); return; }
  const norm = s => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  const rows = docs.map((d, i) => btn('doc', null, null, () => docView(d.id)));
  rows.forEach((r, i) => { const d = docs[i], t = thumbs[i]?.thumb; r.append(t ? h('img', { src: urlOf(t), alt: '' }) : h('span.ph', {}), h('div', {}, h('b', {}, d.name), h('small', {}, `${day(d.updated)}, ${plural(d.pages.length)}`)), ic('right')); });
  const none = h('p.note', { hidden: true }, 'Aucun document ne porte ce nom.');
  const find = h('.find', {}, ic('find'), h('input', { id: 'find', type: 'search', placeholder: 'Rechercher', 'aria-label': 'Rechercher un document', oninput: e => { let n = 0; rows.forEach((r, i) => { r.hidden = !norm(docs[i].name).includes(norm(e.target.value)); n += !r.hidden; }); none.hidden = n > 0; } }));
  show(h('header.hero', {}, h('.wrap', {}, h('h1', {}, 'Scan papier'), find)), h('.body', {}, h('.wrap', {}, installTip() || '', rows, none, h('p.note', { style: 'text-align:center;margin:22px 0' }, 'Version ' + VERSION))), scan);
}
function installTip(wrap) {
  const alone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  if (framed || alone || pref('tip') || !/iPhone|iPad|Macintosh/.test(navigator.userAgent)) return null;
  const t = h('.tip', {}, h('p', {}, 'Pour avoir l’icône à côté de vos applications : dans Safari, touchez Partager, puis « Sur l’écran d’accueil ».'), iconBtn('x', 'Masquer ce conseil', () => { pref('tip', 1); t.remove(); }));
  return wrap ? h('.wrap', { style: 'width:100%' }, t) : t;
}

/* ---------- Un document ---------- */
async function docView(id) {
  const d = await get('docs', id); if (!d) return home(); target = d;
  const pages = (await Promise.all(d.pages.map(loadPage))).filter(Boolean), late = pages.filter(p => p.todo);
  if (late.length) await busy('Reprise de vos modifications…', async () => { for (const p of late) await finish(p); });
  let moving = false;
  const move = async (i, k) => { if (moving) return; moving = true; const ids = pages.map(p => p.id), [p] = ids.splice(i, 1); ids.splice(i + k, 0, p); d.pages = ids; d.updated = Date.now(); await put('docs', d); const y = app.querySelector('.body').scrollTop; await docView(id); app.querySelector('.body').scrollTop = y; };
  show(h('header.bar', {}, iconBtn('back', 'Mes documents', home), h('button.t', { type: 'button', onclick: () => rename(d) }, d.name), iconBtn('more', 'Autres actions', () => {
      const close = sheet(d.name, h('button.opt', { type: 'button', onclick: () => { close(); rename(d); } }, ic('name'), 'Renommer'),
        h('button.opt.danger', { type: 'button', onclick: () => { close(); confirmBox('Supprimer ce document ?', `« ${d.name} » et ses pages seront effacés de ce téléphone. Les PDF déjà partagés ne changent pas.`, 'Supprimer', async () => { await del('docs', d.id); for (const p of d.pages) await dropPage(p); home(); }); } }, ic('bin'), 'Supprimer le document'), btn('cancel', null, 'Annuler', () => close()));
    })),
    h('.body', {}, h('.wrap', {}, h('.pages', {}, pages.map((p, i) => h('.pg', {},
      h('button.im', { type: 'button', 'aria-label': `Modifier la page ${i + 1}`, onclick: () => editView(d, p) }, p.thumb ? h('img', { src: urlOf(p.thumb), alt: '' }) : 'Aperçu indisponible'),
      h('.row', {}, iconBtn('left', `Avancer la page ${i + 1}`, () => move(i, -1), { disabled: !i }), 'Page ' + (i + 1), iconBtn('right', `Reculer la page ${i + 1}`, () => move(i, 1), { disabled: i === pages.length - 1 })))),
      h('.pg', {}, btn('add', 'plus', 'Ajouter', () => capture(d)))))),
    h('.dock', {}, btn('alt', 'cam', 'Page suivante', () => { target = d; $('inPhoto').value = ''; $('inPhoto').click(); }), btn('go', 'share', 'Créer le PDF', () => shareSheet(d, pages), { disabled: !pages.length })));
}
function rename(d) {
  const i = h('input', { id: 'docName', type: 'text', value: d.name, maxLength: 80, enterKeyHint: 'done', onkeydown: e => e.key === 'Enter' && ok() });
  const ok = async () => { const n = i.value.trim(); if (n) { d.name = n; await put('docs', d); } close(); docView(d.id); };
  const close = sheet('Renommer', h('label', { htmlFor: 'docName' }, 'Nom du document et du PDF'), i, h('.acts', {}, btn('alt', null, 'Annuler', () => close()), btn('go', null, 'Enregistrer', ok)));
  i.focus(); i.select();
}

/* ---------- PDF et partage ---------- */
async function shareSheet(d, pages) {
  let q = 'net', size = pref('size') || 'a4', file, run = 0;
  const name = (d.name.replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/^\.+/, '').trim() || 'Scan') + '.pdf';
  const info = h('p.note', { role: 'status' }), go = btn('go', 'share', ios ? 'Envoyer ou enregistrer' : 'Partager', act, { disabled: true }), save = btn('alt', 'down', 'Enregistrer', keep, { disabled: true });
  const hint = h('p.note', { hidden: true }, 'Choisissez ensuite WhatsApp, Mail… ou « Enregistrer dans Fichiers » pour garder le PDF sur l’iPhone.');
  const canShare = () => !framed && navigator.canShare?.({ files: [file] });
  async function build() {
    const me = ++run; go.disabled = save.disabled = true; info.textContent = 'Création du PDF…';
    try {
      const list = [];
      for (const p of pages) {
        let b = await pic(p, 'out'), w = p.w, hh = p.h;
        if (q === 'leger') { const c = await toCanvas(b, 1500); b = await toBlob(c, .55); w = c.width; hh = c.height; free(c); }
        list.push({ jpeg: new Uint8Array(await b.arrayBuffer()), w, h: hh });
        if (me !== run) return;
      }
      file = new File([Scan.pdf(list, d.name, size)], name, { type: 'application/pdf' });
      const ko = file.size / 1024; info.textContent = `${name}, ${plural(pages.length)}, ${ko < 1000 ? Math.max(1, Math.round(ko)) + ' Ko' : (ko / 1024).toFixed(1).replace('.', ',') + ' Mo'}`;
      go.hidden = !canShare(); save.className = go.hidden ? 'go' : 'alt';
      // Sur iPhone, un téléchargement s'ouvre dans une mini-page dont le partage envoie un lien : seul le partage du fichier est proposé
      save.hidden = ios && !go.hidden; hint.hidden = !save.hidden; go.disabled = save.disabled = false;
    } catch (e) { console.error(e); info.textContent = 'Le PDF n’a pas pu être créé.'; }
  }
  let sharing = false;
  async function act() {
    if (sharing) return; sharing = true;
    try { await navigator.share({ files: [file] }); } catch (e) { if (e.name !== 'AbortError' && e.name !== 'InvalidStateError') { toast('Le partage n’a pas abouti. Réessayez.'); save.hidden = false; } }
    finally { sharing = false; }
  }
  async function keep() {
    if (framed) {
      const dl = await Promise.race([Promise.resolve(self.claude?.use?.('downloads')).catch(() => null), new Promise(r => setTimeout(r, 8000, null))]);
      if (!dl) return toast('L’enregistrement n’est pas disponible dans cet aperçu.');
      try { await dl.save({ filename: name, data: file }); } catch { toast('Le PDF n’a pas été enregistré.'); }
      return;
    }
    const u = URL.createObjectURL(file); const a = h('a', { href: u, download: name, hidden: true }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000);
  }
  sheet('Votre PDF', h('label', {}, 'Qualité'), seg([['net', 'Nette'], ['leger', 'Légère, pour e-mail']], q, v => { q = v; build(); }),
    h('label', {}, 'Format des pages'), seg([['a4', 'A4'], ['image', 'Taille du papier']], size, v => { size = v; pref('size', v); build(); }), info, hint, h('.acts', {}, save, go));
  build();
}

/* ---------- Zone d'image : placement et zoom à deux doigts ---------- */
function stageOf(canvas, on, pad = 18) {
  const z = h('.z', {}, canvas), st = h('.stage', {}, z), pts = new Map(); let k = 1, tx = 0, ty = 0, W = 1, H = 1, one = false, last;
  const put = () => z.style.transform = `translate(${tx}px,${ty}px) scale(${k})`;
  const fit = () => { const w = st.clientWidth - pad * 2, hh = st.clientHeight - pad * 2; if (w <= 0 || hh <= 0) return; const s = Math.min(w / canvas.width, hh / canvas.height); W = canvas.width * s; H = canvas.height * s; z.style.width = W + 'px'; z.style.height = H + 'px'; k = 1; tx = (st.clientWidth - W) / 2; ty = (st.clientHeight - H) / 2; put(); on.fit?.(W, H); };
  const at = e => { const r = st.getBoundingClientRect(); return [(e.clientX - r.left - tx) / k / W, (e.clientY - r.top - ty) / k / H]; };
  const two = () => { const [a, b] = [...pts.values()], r = st.getBoundingClientRect(); return { x: (a[0] + b[0]) / 2 - r.left, y: (a[1] + b[1]) / 2 - r.top, d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1 }; };
  st.addEventListener('pointerdown', e => { if (e.isPrimary) { if (pts.size) on.cancel?.(); pts.clear(); } try { st.setPointerCapture(e.pointerId); } catch {} pts.set(e.pointerId, [e.clientX, e.clientY]); if (pts.size === 1) { one = true; on.down(at(e), W * k); } else if (pts.size === 2) { if (one) on.cancel?.(); one = false; last = two(); } });
  st.addEventListener('pointermove', e => { if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, [e.clientX, e.clientY]); if (one) on.move(at(e)); else if (pts.size === 2) { const n = two(), nk = Scan.clamp(k * n.d / last.d, 1, 6), f = nk / k; tx = n.x - (last.x - tx) * f; ty = n.y - (last.y - ty) * f; k = nk; last = n; put(); } });
  const up = e => { if (!pts.delete(e.pointerId)) return; if (one && !pts.size) { one = false; e.type === 'pointerup' ? on.up(at(e)) : on.cancel?.(); } if (!pts.size && k < 1.03) fit(); };
  st.addEventListener('pointerup', up); st.addEventListener('pointercancel', up);
  const ro = new ResizeObserver(fit); ro.observe(st);
  return { st, z, fit };
}

/* ---------- Recadrage ---------- */
async function cropView(p, { fresh, back, done }) {
  const src = await busy('Ouverture…', async () => toCanvas(await pic(p, 'src'), 1600)); if (!src) return back();
  const old = p.quad.map(a => [...a]); let q = p.quad.map(a => [...a]), drag = null, W = 1, H = 1;
  const view = Scan.rotate(src, p.rot); // affiché dans le sens choisi
  let v = q.map(a => turn(a, p.rot));
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', 'q');
  const loupe = h('canvas.loupe', { width: 248, height: 248, hidden: true });
  const mids = () => v.map((a, i) => [(a[0] + v[(i + 1) % 4][0]) / 2, (a[1] + v[(i + 1) % 4][1]) / 2]);
  function draw() {
    const P = v.map(a => [a[0] * W, a[1] * H]), M = mids().map(a => [a[0] * W, a[1] * H]);
    svg.innerHTML = `<path fill="#0007" fill-rule="evenodd" d="M0 0H${W}V${H}H0ZM${P.map(a => a.join(' ')).join('L')}Z"/><path fill="none" stroke="#ffd91f" stroke-width="3" d="M${P.map(a => a.join(' ')).join('L')}Z"/>` +
      M.map(a => `<circle cx="${a[0]}" cy="${a[1]}" r="7" fill="#ffd91f" stroke="#17150c" stroke-width="2"/>`).join('') + P.map(a => `<circle cx="${a[0]}" cy="${a[1]}" r="13" fill="#fff" stroke="#17150c" stroke-width="3"/>`).join('');
  }
  function zoom(a) {
    loupe.hidden = !a; if (!a) return;
    const x = loupe.getContext('2d'), s = Math.max(view.width, view.height) * .11, X = a[0] * view.width, Y = a[1] * view.height;
    x.fillStyle = '#000'; x.fillRect(0, 0, 248, 248); x.drawImage(view, X - s / 2, Y - s / 2, s, s, 0, 0, 248, 248);
    x.strokeStyle = '#ffd91f'; x.lineWidth = 4; x.beginPath(); x.moveTo(124, 84); x.lineTo(124, 164); x.moveTo(84, 124); x.lineTo(164, 124); x.stroke();
    loupe.style.left = a[0] < .5 ? 'auto' : '12px'; loupe.style.right = a[0] < .5 ? '12px' : 'auto';
  }
  const lim = a => [Scan.clamp(a[0], 0, 1), Scan.clamp(a[1], 0, 1)];
  const S = stageOf(view, {
    fit: (w, hh) => { W = w; H = hh; draw(); },
    down: a => { const c = [...v.map((b, i) => ({ i, b, e: 0 })), ...mids().map((b, i) => ({ i, b, e: 1 }))].map(o => ({ ...o, d: Math.hypot((o.b[0] - a[0]) * W, (o.b[1] - a[1]) * H) + o.e * 6 })).sort((m, n) => m.d - n.d)[0]; if (c.d > 60) return; drag = { ...c, a, v: v.map(b => [...b]) }; if (!c.e) zoom(v[c.i]); },
    move: a => { if (!drag) return; const n = drag.v.map(b => [...b]), dx = a[0] - drag.a[0], dy = a[1] - drag.a[1]; for (const i of drag.e ? [drag.i, (drag.i + 1) % 4] : [drag.i]) n[i] = lim([n[i][0] + dx, n[i][1] + dy]); if (Scan.usable(n)) { v = n; draw(); if (!drag.e) zoom(v[drag.i]); } },
    up: () => { drag = null; zoom(null); }, cancel: () => { if (drag) v = drag.v; drag = null; zoom(null); draw(); },
  }, 26);
  S.z.append(svg); S.st.append(loupe);
  const set = n => { v = n.map(a => turn(a, p.rot)); draw(); };
  const ok = async () => {
    q = v.map(a => turn(a, -p.rot)); const was = [p.marks, p.quad];
    if (p.marks.length) { // les annotations restent sur le même endroit du papier
      const A = Scan.homography(old), B = Scan.invert(Scan.homography(q)), r = p.rot;
      p.marks = moveMarks(p.marks, a => turn(Scan.apply(B, ...Scan.apply(A, ...turn(a, -r))), r));
    }
    p.quad = q; if (await done() === false) [p.marks, p.quad] = was; // échec : on peut réessayer ou revenir
  };
  show(h('header.bar', {}, fresh ? iconBtn('x', 'Abandonner cette photo', back) : iconBtn('back', 'Retour', back), h('.t', {}, 'Cadrer la feuille'), btn('', 'ok', 'OK', ok)), S.st,
    h('.tools', {}, h('.sub', {}, h('p', {}, fresh && !p.found ? 'Feuille non repérée. Placez les coins vous-même.' : 'Faites glisser les coins si besoin.')),
      h('.strip', {}, fresh && btn('', 'cam', 'Reprendre', () => { $('inPhoto').value = ''; $('inPhoto').click(); }), btn('', 'auto', 'Automatique', () => { const d = detect(src); set(d.quad); if (!d.found) toast('Feuille non repérée. Placez les coins vous-même.'); }), btn('', 'full', 'Toute l’image', () => set(Scan.full())))));
  onLeave(() => free(src, view, loupe));
}

/* ---------- Corriger une page ---------- */
async function editView(d, p0) {
  const p = { ...p0, marks: p0.marks.map(m => ({ ...m })) };
  let base = await busy('Ouverture…', async () => { const s = await toCanvas(await pic(p, 'src'), 2000), f = flat(s, p, PREVIEW); free(s); return f; }); if (!base) return docView(d.id);
  let clean = Scan.filter(base, p.filter, p.light, p.contrast), tool = 'fil', sel = null, live = null, grab = null, dirty = false, color = '#17150c', past = [];
  const cv = Scan.mk(clean.width, clean.height), snap = () => { past.push(JSON.stringify([p.marks, p.rot, p.filter, p.light, p.contrast])); if (past.length > 60) past.shift(); dirty = true; bUndo.disabled = false; };
  const paint = () => { if (cv.width !== clean.width || cv.height !== clean.height) { cv.width = clean.width; cv.height = clean.height; S.fit(); } cv.getContext('2d').drawImage(clean, 0, 0); drawMarks(cv, live ? [...p.marks, live] : p.marks, sel); };
  let raf; const refilter = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { free(clean); clean = Scan.filter(base, p.filter, p.light, p.contrast); paint(); }); };
  const near = a => { const x = cv.getContext('2d'), X = a[0] * cv.width, Y = a[1] * cv.height, g = Math.min(cv.width, cv.height) * .03; return [...p.marks].reverse().find(m => { if (m.t !== 'text' && m.t !== 'sign') return; const b = extent(x, m, cv.width, cv.height); return X > b.x - g && Y > b.y - g && X < b.x + b.w + g && Y < b.y + b.h + g; }); };
  const paper = a => { const s = 5, X = Scan.clamp(a[0] * clean.width - 2, 0, clean.width - s), Y = Scan.clamp(a[1] * clean.height - 2, 0, clean.height - s), D = Scan.ctx2(clean).getImageData(X, Y, s, s).data; let b = [255, 255, 255], l = -1; for (let i = 0; i < D.length; i += 4) { const v = D[i] + D[i + 1] + D[i + 2]; if (v > l) { l = v; b = [D[i], D[i + 1], D[i + 2]]; } } return `rgb(${b})`; };
  const S = stageOf(cv, {
    down: (a, px) => {
      const m = near(a);
      if (m && !['pen', 'hi', 'hide'].includes(tool)) { sel = m; tool = m.t === 'text' ? 'txt' : 'sign'; grab = { a, x: m.x, y: m.y, moved: false }; tools(); paint(); return; }
      if (tool === 'txt' && !sel) return textBox(a);
      if (sel) { sel = null; tools(); paint(); return; }
      if (tool === 'pen') live = { t: 'pen', pts: [a], c: color, w: .0045 };
      if (tool === 'hi') live = { t: 'hi', pts: [a], c: '#ffee58', w: .03 };
      if (tool === 'hide') live = { t: 'box', x0: a[0], y0: a[1], x1: a[0], y1: a[1], c: paper(a) };
    },
    move: a => {
      if (grab) { if (!grab.moved) { snap(); grab.moved = true; } sel.x = Scan.clamp(grab.x + a[0] - grab.a[0], 0, 1); sel.y = Scan.clamp(grab.y + a[1] - grab.a[1], 0, 1); paint(); }
      else if (live) { live.pts ? live.pts.push(a) : (live.x1 = a[0], live.y1 = a[1]); paint(); }
    },
    up: () => { grab = null; if (live && (live.pts || (Math.abs(live.x1 - live.x0) > .004 && Math.abs(live.y1 - live.y0) > .002))) { snap(); p.marks.push(live); } live = null; paint(); },
    cancel: () => { if (grab?.moved) { sel.x = grab.x; sel.y = grab.y; } grab = live = null; paint(); },
  });
  function settle(m) { // coupe les lignes trop longues et garde le texte dans la page
    const x = cv.getContext('2d'), W = cv.width, H = cv.height, max = W * .92; x.font = `500 ${m.s * Math.min(W, H)}px ${FONT}`;
    m.txt = m.txt.split('\n').flatMap(l => { const o = ['']; for (const w of l.split(' ')) { const t = o[o.length - 1] ? o[o.length - 1] + ' ' + w : w; if (o[o.length - 1] && x.measureText(t).width > max) o.push(w); else o[o.length - 1] = t; } return o; }).join('\n');
    const b = extent(x, m, W, H), g = W * .02, put = (c, s, T) => s + 2 * g >= T ? .5 : Scan.clamp(c, (s / 2 + g) / T, 1 - (s / 2 + g) / T);
    m.x = put(m.x, b.w, W); m.y = put(m.y, b.h, H);
  }
  function textBox(a, m) {
    const i = h('textarea', { id: 'markText', rows: 2, value: m?.txt || '' });
    const close = sheet(m ? 'Modifier le texte' : 'Ajouter du texte', h('label', { htmlFor: 'markText' }, 'Texte à écrire sur la page'), i, h('.acts', {}, btn('alt', null, 'Annuler', () => close()), btn('go', null, 'Valider', () => { const t = i.value.trim(); close(); if (!t) return; snap(); if (m) m.txt = t; else p.marks.push(sel = { t: 'text', txt: t, x: a[0], y: a[1], s: .032, c: color }); settle(m || sel); tools(); paint(); })));
    i.focus();
  }
  function signBox() {
    const c = h('canvas.pad', { 'aria-label': 'Zone de signature' }), strokes = []; let cur, r;
    const re = () => { const x = c.getContext('2d'); x.clearRect(0, 0, c.width, c.height); strokes.forEach(s => stroke(x, s, 1, 1, 6, '#17150c')); use.disabled = !strokes.length; };
    const at = e => { r = c.getBoundingClientRect(); return [(e.clientX - r.left) * 2, (e.clientY - r.top) * 2]; };
    c.onpointerdown = e => { try { c.setPointerCapture(e.pointerId); } catch {} strokes.push(cur = [at(e)]); re(); }; c.onpointermove = e => { if (cur) { cur.push(at(e)); re(); } }; c.onpointerup = c.onpointercancel = () => cur = null;
    const place = s => { close(); snap(); sel = { t: 'sign', ...s, x: .68, y: .84, s: .3, c: '#1c3fae' }; p.marks.push(sel); tools(); paint(); };
    const use = btn('go', null, 'Placer', () => { const P = strokes.flat(), X = P.map(a => a[0]), Y = P.map(a => a[1]), y = Math.min(...Y), dx = Math.max(...X) - Math.min(...X), hh = Math.max(...Y) - y || 1, w = Math.max(dx, hh * .8, 60), x = Math.min(...X) - (w - dx) / 2; const s = { ar: hh / w, strokes: strokes.map(l => l.map(a => [(a[0] - x) / w, (a[1] - y) / hh])) }; pref('sign', s); place(s); }, { disabled: true });
    const kept = pref('sign');
    const close = sheet('Signature', h('p.note', {}, 'Signez avec le doigt. La signature reste sur ce téléphone.'), c, h('.acts', {}, btn('alt', null, 'Effacer', () => { strokes.length = 0; re(); }), kept && btn('alt', null, 'La dernière', () => place(kept)), use));
    c.width = c.clientWidth * 2; c.height = c.clientHeight * 2;
  }
  const colors = () => [['#17150c', 'Noir'], ['#1c3fae', 'Bleu'], ['#c8281c', 'Rouge']].map(([c, n]) => h('button.dot', { type: 'button', 'aria-label': n, style: '--c:' + c, 'aria-pressed': (sel ? sel.c : color) === c, onclick: () => { color = c; if (sel) { snap(); sel.c = c; paint(); } tools(); } }));
  const slider = (k, l) => [h('label', { htmlFor: 's-' + k }, l), h('input', { id: 's-' + k, type: 'range', min: -50, max: 50, value: p[k], onpointerdown: snap, onkeydown: e => e.key.startsWith('Arrow') && snap(), oninput: e => { p[k] = +e.target.value; dirty = true; refilter(); } })];
  const bUndo = iconBtn('undo', 'Annuler la dernière action', async () => {
    const s = past.pop(); if (!s) return; const r = p.rot; [p.marks, p.rot, p.filter, p.light, p.contrast] = JSON.parse(s); sel = null; bUndo.disabled = !past.length;
    if (r !== p.rot) base = spin(base, p.rot - r); free(clean); clean = Scan.filter(base, p.filter, p.light, p.contrast); tools(); paint();
  }, { disabled: true });
  const box = h('.tools', {});
  function tools() {
    const pick = (t, i, l, fn) => btn('', i, l, () => { sel = null; tool = t; fn?.(); tools(); paint(); }, { 'aria-pressed': tool === t });
    let sub;
    if (sel) { const sz = f => () => { snap(); sel.s = Scan.clamp(sel.s * f, .01, 1); paint(); }; sub = h('.sub', {}, btn('sz', null, 'A−', sz(1 / 1.15), { 'aria-label': 'Plus petit' }), btn('sz', null, 'A+', sz(1.15), { 'aria-label': 'Plus grand' }), colors(), h('p', {}), sel.t === 'text' && iconBtn('name', 'Modifier le texte', () => textBox(null, sel)), iconBtn('bin', 'Retirer', () => { snap(); p.marks = p.marks.filter(m => m !== sel); sel = null; tools(); paint(); })); }
    else if (tool === 'fil') sub = h('.sub.f', {}, [['net', 'Couleur'], ['gris', 'Gris'], ['nb', 'Noir/blanc'], ['original', 'Photo']].map(([k, l]) => btn('', null, l, () => { snap(); p.filter = k; pref('filter', k); refilter(); tools(); }, { 'aria-pressed': p.filter === k })));
    else if (tool === 'sun') sub = h('.sub', {}, h('.sld', {}, slider('light', 'Lumière'), slider('contrast', 'Contraste')));
    else if (tool === 'pen') sub = h('.sub', {}, h('p', {}, 'Dessinez avec un doigt, zoomez avec deux.'), colors());
    else sub = h('.sub', {}, h('p', {}, { hide: 'Tracez un cadre sur ce qui doit disparaître.', hi: 'Passez le doigt sur le texte à surligner.', txt: 'Touchez l’endroit où écrire.', sign: 'Touchez Signer pour ajouter une signature.' }[tool]));
    box.replaceChildren(h('div', {}, sub, h('.strip', {},
      btn('', 'crop', 'Cadrer', () => leave(() => cropView(p, { back: () => editView(d, p), done: async () => { if (!await busy('Nettoyage de la page…', async () => { await finish(p); return true; })) return false; editView(d, p); } }))),
      btn('', 'rot', 'Pivoter', () => { snap(); p.rot = (p.rot + 1) % 4; p.marks = moveMarks(p.marks, a => turn(a, 1)); base = spin(base, 1); clean = spin(clean, 1); sel = null; tools(); paint(); }),
      pick('fil', 'fil', 'Filtre'), pick('sun', 'sun', 'Réglages')), h('.strip', {}, pick('txt', 'txt', 'Texte'), pick('pen', 'pen', 'Stylo'), pick('hi', 'hi', 'Surligner'), pick('hide', 'hide', 'Effacer'), pick('sign', 'sign', 'Signer', signBox))));
  }
  const leave = async next => { if (dirty) { const ok = await busy('Enregistrement…', async () => { await finish(p); d.updated = Date.now(); await put('docs', d); return true; }); if (!ok) return confirmBox('Modifications non enregistrées', 'Vous pouvez réessayer, ou quitter la page sans garder les derniers changements.', 'Quitter sans garder', async () => { dirty = false; await savePage(p0).catch(() => {}); docView(d.id); }); } next(); };
  tools();
  show(h('header.bar', {}, iconBtn('back', 'Retour au document', () => leave(() => docView(d.id))), h('.t', {}, 'Page ' + (d.pages.indexOf(p.id) + 1)), bUndo,
    iconBtn('bin', 'Supprimer la page', () => confirmBox('Supprimer cette page ?', 'La page sera effacée de ce document.', 'Supprimer', async () => { dirty = false; d.pages = d.pages.filter(x => x !== p.id); d.updated = Date.now(); await put('docs', d); await dropPage(p.id); docView(d.id); })),
    btn('', 'ok', 'OK', () => leave(() => docView(d.id)))), S.st, box);
  // Si iOS ferme l'application en arrière-plan, les retouches en cours sont reprises à l'ouverture du document
  const draft = () => { if (document.hidden && dirty && $('busy').hidden) savePage({ ...p, todo: true }).catch(() => {}); };
  document.addEventListener('visibilitychange', draft);
  onLeave(() => { document.removeEventListener('visibilitychange', draft); cancelAnimationFrame(raf); free(base, clean, cv); });
  paint();
}

if (!framed && 'serviceWorker' in navigator) {
  const had = navigator.serviceWorker.controller; let used = false; // on ne recharge jamais une application en cours d'utilisation
  addEventListener('pointerdown', () => { used = true; }, { once: true, capture: true });
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!had) return; used ? toast('Mise à jour prête. Elle s’appliquera à la prochaine ouverture.') : location.reload(); });
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
/* Dernier filet : aucune erreur ne reste muette */
addEventListener('unhandledrejection', e => { console.error(e.reason); toast(e.reason?.say || 'Un problème est survenu. Réessayez.'); });
/* Le clavier de l'iPhone ne doit pas couvrir la feuille du bas */
const vv = self.visualViewport, kb = () => vv.scale > 1.01 || document.documentElement.style.setProperty('--kb', Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop)) + 'px');
if (vv) for (const e of ['resize', 'scroll']) vv.addEventListener(e, kb);
addEventListener('focusout', () => setTimeout(() => { if (!/INPUT|TEXTAREA/.test(document.activeElement?.tagName)) scrollTo(0, 0); }, 60));
home().catch(e => {
  console.error(e);
  show(h('header.hero', {}, h('.wrap', {}, h('h1', {}, 'Scan papier'))), h('.empty', {}, h('h2', {}, 'Vos documents n’ont pas pu être lus'), h('p', {}, 'Ils n’ont pas été supprimés. Réessayez, ou fermez puis rouvrez l’application.')), h('.dock', {}, btn('go', null, 'Réessayer', () => location.reload())));
});
}
