{
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
};
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
const hashNum = s => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0) / 4294967295; };
const when = t => { const d = new Date(t); return isNaN(d) ? '' : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); };
const heartSvg = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 21s-8-5.3-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 5.7-8 11-8 11z"/></svg>';

/* ---------- identity (no sign-in: a name and a private token kept on this device) ---------- */
let token = store.get('cove-token', null); if (!token) { token = uuid(); store.set('cove-token', token); }
const mine = new Set(store.get('cove-mine', []));
const hearted = new Set(store.get('cove-hearted', []));
const saveMine = () => store.set('cove-mine', [...mine]);
const saveHearted = () => store.set('cove-hearted', [...hearted]);
let adminKey = store.get('cove-admin', '');
const canDel = id => mine.has(id) || !!adminKey;
const reacted = new Set(store.get('cove-reacted', []));
const REACTS = [['tree', '🎄', 'Christmas spirit'], ['laugh', '😂', 'Made me laugh'], ['moved', '🥹', 'Touched my heart']];
const reactBar = (kind, x) => '<span class="reacts">' + REACTS.map(([k, e, l]) => { const n = (x.reactions || {})[k] || 0, on = reacted.has(x.id + ':' + k);
  return `<button class="rx${n ? '' : ' zero'}" data-rk="${kind}" data-rid="${esc(x.id)}" data-re="${k}" aria-pressed="${on}" aria-label="${l}${n ? ', ' + n : ''}" title="${l}">${e}${n ? `<small>${n}</small>` : ''}</button>`; }).join('') + '</span>';
async function onReact(b, rows, render) {
  const id = b.dataset.rid, k = b.dataset.re, key = id + ':' + k, row = rows.find(x => x.id === id); if (!row) return;
  const delta = reacted.has(key) ? -1 : 1; b.disabled = true;
  try { await db.react(b.dataset.rk, id, k, delta); delta > 0 ? reacted.add(key) : reacted.delete(key); store.set('cove-reacted', [...reacted]);
    row.reactions = Object.assign({}, row.reactions); row.reactions[k] = Math.max(0, (row.reactions[k] || 0) + delta); render(); }
  catch (err) { b.disabled = false; }
}
const nameFields = ['gname', 'mname', 'sname', 'vname', 'wname', 'cfrom', 'lname'];
const savedName = store.get('cove-name', '');
nameFields.forEach(i => { $(i).value = savedName; $(i).addEventListener('change', () => { const v = $(i).value.trim(); store.set('cove-name', v); nameFields.forEach(j => { if (j !== i) $(j).value = v; }); }); });

/* ---------- data: Supabase when configured, otherwise this device only ---------- */
const cfg = window.COVE_CONFIG || {};
const sb = cfg.supabaseUrl && cfg.supabaseAnonKey && window.supabase ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey) : null;
const DEMO = !sb;
const local = {
  list(t) { return store.get('cove-demo-' + t, []); },
  add(t, row) { const rows = local.list(t); row = Object.assign({ id: uuid(), created_at: new Date().toISOString(), hearts: 0 }, row); rows.unshift(row); store.set('cove-demo-' + t, rows); return row; },
  patch(t, id, f) { const rows = local.list(t); const r = rows.find(x => x.id === id); if (r) f(r); store.set('cove-demo-' + t, rows); },
  del(t, id) { store.set('cove-demo-' + t, local.list(t).filter(x => x.id !== id)); }
};
/* ---------- which parts of the Cove this visitor has used (kept on this device, for Pip) ---------- */
const used = store.get('cove-used', {});
const use = k => { if (used[k]) return; used[k] = Date.now(); store.set('cove-used', used); dispatchEvent(new CustomEvent('cove:used', { detail: k })); };
const usedBy = t => { const k = { posts: 'note', memories: 'memories', visits: 'guestbook', wishes: 'wishes', lanterns: 'lantern', scores: 'games', songs: 'music' }[t]; if (k) use(k); };
const db = {
  async list(t, cols, order) {
    if (DEMO) return order === 'score' ? local.list(t).sort((a, b) => b.score - a.score) : local.list(t);
    let { data, error } = await sb.from(t).select(cols).order(order, { ascending: false }).limit(300);
    if (error && /,(reactions|game|votes)/.test(cols)) ({ data, error } = await sb.from(t).select(cols.replace(/,(reactions|game|votes)/g, '')).order(order, { ascending: false }).limit(300));
    if (error) throw error; return data;
  },
  async add(t, row) {
    guard(t, row);
    if (DEMO) { usedBy(t); return local.add(t, row); }
    // Wishes stay sealed until New Year's Eve, so the database won't hand the new row back: just insert it.
    const { data, error } = t === 'wishes' ? await sb.from(t).insert(row).then(r => ({ data: { id: null }, error: r.error })) : await sb.from(t).insert(row).select('id').single();
    if (error) { const m = String(error.message || ''); if (/keep it kind/.test(m)) toast(KIND); else if (/slow down/.test(m)) toast(SLOW); throw error; }
    recent.push([t, Date.now()]); usedBy(t); return data;
  },
  async heart(t, id, delta) {
    if (DEMO) return local.patch(t, id, r => { r.hearts = Math.max(0, (r.hearts || 0) + delta); });
    const { error } = await sb.rpc(t === 'posts' ? 'heart_post' : 'heart_memory', { p: id, delta }); if (error) throw error;
  },
  async remove(t, id) {
    if (DEMO) return local.del(t, id);
    if (adminKey && !mine.has(id)) { const { data, error } = await sb.rpc('admin_remove', { kind: t, p: id, k: adminKey }); if (error || !data) throw error || new Error('denied'); return; }
    const fn = { posts: 'remove_post', songs: 'remove_song', memories: 'remove_memory', visits: 'remove_visit', wishes: 'remove_wish', lanterns: 'remove_lantern' }[t];
    const { error } = await sb.rpc(fn, { p: id, token }); if (error) throw error;
  },
  async react(t, id, emoji, delta) {
    if (DEMO) return local.patch(t, id, r => { r.reactions = r.reactions || {}; r.reactions[emoji] = Math.max(0, (r.reactions[emoji] || 0) + delta); });
    const { error } = await sb.rpc('react', { kind: t, p: id, emoji, delta }); if (error) throw error;
  },
  async upload(blob) {
    const type = blob.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
    const path = 'm/' + uuid() + (type === 'image/webp' ? '.webp' : '.jpg');
    if (DEMO) return { path, url: URL.createObjectURL(blob) };
    const { error } = await sb.storage.from('memories').upload(path, blob, { contentType: type, upsert: false, cacheControl: '31536000' });
    if (error) throw error; return { path };
  },
  photoUrl(row) { return DEMO ? row.url : sb.storage.from('memories').getPublicUrl(row.path).data.publicUrl; }
};
/* ---------- spam protection (the database enforces the same rules) ---------- */
const BAD = /(^|[^a-z])(f+u+c+k+\w*|sh[i1]+t+(s|ty|ter|head|hole|e)?|b[i1]+t+c+h+\w*|c+u+n+t+\w*|p+u+s+s+y+|a+s+s+h+o+l+e+\w*|wh[o0]+r+e+s?|sl+u+t+s?|n+[i1]+g+g+\w*|f+a+g+\w*|r+e+t+a+r+d+\w*|b+a+s+t+a+r+d+\w*|m+o+t+h+e+r+f+\w*|k+[i1]+l+l+ y+o+u+r+s+e+l+f+)([^a-z]|$)/i;
const KIND = 'Let\'s keep the Cove kind. Please reword that and try again.', SLOW = 'You\'re posting very fast. Take a breath and try again in a minute.';
const recent = [];
function toast(msg) {
  let t = document.getElementById('toast'); if (!t) { t = document.createElement('div'); t.id = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.textContent = msg; t.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), 4500);
}
function guard(t, row) {
  const txt = ['name', 'text', 'caption', 'title', 'artist', 'message', 'wish', 'city'].map(k => row[k] || '').join(' ');
  if (BAD.test(txt)) { toast(KIND); throw new Error('kind'); }
  const lim = t === 'memories' ? 4 : 6, now = Date.now();
  if (recent.filter(([tt, at]) => tt === t && now - at < 60000).length >= lim) { toast(SLOW); throw new Error('slow'); }
  if (DEMO) recent.push([t, now]);
}
const demoNote = 'Preview mode: saved on this device only until the shared database is connected.';

/* ---------- router ---------- */
const PAGES = ['home', 'letter', 'wall', 'memories', 'wishes', 'guestbook', 'games', 'card', 'music', 'admin'];
let current = null;
function route() {
  const r = (location.hash.replace(/^#\/?/, '') || 'home').split(/[/?]/)[0];
  const page = PAGES.includes(r) ? r : 'home';
  if (page === current) return;
  current = page;
  document.body.dataset.page = page;
  PAGES.forEach(p => { $('page-' + p).hidden = p !== page; });
  document.querySelectorAll('[data-r]').forEach(a => a.classList.toggle('on', a.dataset.r === page));
  window.scrollTo(0, 0);
  navState();
  const sc = window.coveScene; if (sc) page === 'home' ? sc.resume() : sc.pause();
  if (page === 'letter') use('letter');
  if (page === 'wall') loadWall();
  if (page === 'memories') loadMemories();
  if (page === 'games') { loadScores(); requestAnimationFrame(sizeGame); }
  if (page === 'music') loadSongs();
  if (page === 'guestbook') loadVisits();
  if (page === 'wishes') loadWishes();
  if (page === 'card') drawCard();
  if (page === 'admin') adminPage();
  document.title = page === 'home' ? "Caleb's Cove" : ({ wall: 'Gratitude wall', memories: 'Memories', letter: 'A letter from Caleb', guestbook: 'Guestbook', wishes: 'Wishes for 2027', card: 'Send a card', games: 'Games', music: 'Music', admin: 'Host corner' }[page] + " · Caleb's Cove");
}
const nav = $('nav');
const navState = () => nav.classList.toggle('solid', current !== 'home' || scrollY > 60);
addEventListener('scroll', navState, { passive: true });
addEventListener('hashchange', route);
addEventListener('cove:scene', () => { if (current !== 'home') window.coveScene.pause(); });

/* ---------- countdown ---------- */
{
  const now = new Date(), y = now.getFullYear(), today = new Date(y, now.getMonth(), now.getDate());
  const days = Math.round((new Date(y, 11, 25) - today) / 864e5), c = $('count');
  if (days > 1) c.innerHTML = `<b>${days}</b><span>days until Christmas</span>`;
  else if (days === 1) c.innerHTML = '<b>1</b><span>more sleep until Christmas</span>';
  else if (days === 0) c.innerHTML = '<b>Merry Christmas</b>';
  else c.innerHTML = '<b>Happy holidays</b>';
}

/* ---------- snow across the whole site ---------- */
{
  const c = $('snow'), x = c.getContext('2d'), reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let W, H, flakes = [];
  const size = () => { const d = Math.min(devicePixelRatio || 1, 2); W = innerWidth; H = innerHeight; c.width = W * d; c.height = H * d; x.setTransform(d, 0, 0, d, 0, 0);
    const n = Math.round(Math.min(160, W * H / 9000)); while (flakes.length < n) flakes.push(mk(true)); flakes.length = n; };
  const mk = any => ({ x: Math.random() * W, y: any ? Math.random() * H : -10, r: Math.random() * 2.2 + 0.6, v: Math.random() * 30 + 18, s: Math.random() * 6.28, a: Math.random() * 0.5 + 0.35 });
  addEventListener('resize', size); size();
  let last = performance.now();
  const draw = t => {
    const dt = Math.min(0.05, (t - last) / 1000); last = t;
    x.clearRect(0, 0, W, H);
    for (const f of flakes) {
      if (!reduced) { f.y += f.v * dt * (0.6 + f.r / 3); f.x += Math.sin(t / 1600 + f.s) * 12 * dt; if (f.y > H + 6) Object.assign(f, mk(false)); }
      x.globalAlpha = f.a; x.fillStyle = '#fff'; x.beginPath(); x.arc(f.x, f.y, f.r, 0, 6.283); x.fill();
    }
    if (!reduced) requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
}

/* ---------- gratitude wall ---------- */
const CATS = [['people', 'People', '#fff3a8', '#d33'], ['growth', 'Growth', '#c9f0d2', '#2e7d4f'], ['moments', 'Moments', '#ffd6e0', '#c2384b'], ['little', 'Little things', '#cfe3ff', '#3b6fd8']];
const catOf = k => CATS.find(c => c[0] === k) || CATS[0];
let cat = 'people', filt = 'all', posts = [], wallTimer = null;
$('gcats').innerHTML = CATS.map(c => `<button type="button" class="chip" data-c="${c[0]}" aria-pressed="${c[0] === cat}">${c[1]}</button>`).join('');
$('gfilter').innerHTML = [['all', 'All notes']].concat(CATS).map(c => `<button type="button" class="chip" data-f="${c[0]}" aria-pressed="${c[0] === filt}">${c[1]}</button>`).join('');
$('gcats').onclick = e => { const b = e.target.closest('[data-c]'); if (!b) return; cat = b.dataset.c; $('gcats').querySelectorAll('.chip').forEach(x => x.setAttribute('aria-pressed', x === b)); };
$('gfilter').onclick = e => { const b = e.target.closest('[data-f]'); if (!b) return; filt = b.dataset.f; $('gfilter').querySelectorAll('.chip').forEach(x => x.setAttribute('aria-pressed', x === b)); renderWall(); };
if (DEMO) $('gstatus').textContent = demoNote;

async function loadWall() {
  clearTimeout(wallTimer);
  try { posts = await db.list('posts', 'id,name,cat,text,hearts,created_at,reactions', 'created_at'); renderWall(); }
  catch (e) { if (!posts.length) $('wall').innerHTML = '<div class="empty">Couldn\'t reach the board right now. It will try again shortly.</div>'; }
  if (current === 'wall' && !DEMO) wallTimer = setTimeout(loadWall, 20000);
}
function renderWall() {
  $('ncount').textContent = posts.length;
  const list = posts.filter(p => filt === 'all' || p.cat === filt);
  if (!list.length) { $('wall').innerHTML = `<div class="empty">${posts.length ? 'No notes in this one yet.' : 'The board is empty. Be the first to pin a note.'}</div>`; return; }
  $('wall').innerHTML = list.map(p => {
    const c = catOf(p.cat), r = (hashNum(p.id) * 6 - 3).toFixed(2), on = hearted.has(p.id);
    return `<article class="pn" style="background:${c[2]};--r:${r}deg;--pin:${c[3]}"><div class="k">${c[1]}</div><p>${esc(p.text)}</p>${reactBar('posts', p)}
      <footer><span><b class="by">— ${esc(p.name)}</b> · ${when(p.created_at)}</span>
      <button class="heart" data-h="${esc(p.id)}" aria-pressed="${on}" aria-label="Heart this note">${heartSvg}${p.hearts || ''}</button>
      ${canDel(p.id) ? `<button class="del" data-d="${esc(p.id)}">Remove</button>` : ''}</footer></article>`;
  }).join('');
}
$('wall').onclick = async e => {
  const rx = e.target.closest('[data-re]'); if (rx) return onReact(rx, posts, renderWall);
  const h = e.target.closest('[data-h]'), d = e.target.closest('[data-d]');
  if (h) {
    const id = h.dataset.h, p = posts.find(x => x.id === id); if (!p) return;
    const delta = hearted.has(id) ? -1 : 1; h.disabled = true;
    try { await db.heart('posts', id, delta); delta > 0 ? hearted.add(id) : hearted.delete(id); saveHearted(); p.hearts = Math.max(0, (p.hearts || 0) + delta); renderWall(); } catch (err) { h.disabled = false; }
  }
  if (d) {
    if (!d.dataset.sure) { d.dataset.sure = 1; d.textContent = 'Remove for good?'; return; }
    try { await db.remove('posts', d.dataset.d); mine.delete(d.dataset.d); saveMine(); posts = posts.filter(p => p.id !== d.dataset.d); renderWall(); } catch (err) {}
  }
};
$('gform').onsubmit = async e => {
  e.preventDefault();
  const name = $('gname').value.trim(), text = $('gtext').value.trim();
  if (!name) { $('gstatus').textContent = 'Add your name so people know who pinned it.'; $('gname').focus(); return; }
  if (!text) { $('gtext').focus(); return; }
  store.set('cove-name', name);
  $('gsend').disabled = true; $('gstatus').textContent = 'Pinning your note…';
  try {
    const row = await db.add('posts', { name, cat, text, owner_token: token });
    mine.add(row.id); saveMine(); $('gtext').value = '';
    $('gstatus').textContent = DEMO ? demoNote : 'Pinned. Thank you for sharing.';
    await loadWall();
  } catch (err) { $('gstatus').textContent = 'That didn\'t save. Try again in a moment.'; }
  $('gsend').disabled = false;
};

/* ---------- memories ---------- */
let memories = [], photo = null;
if (DEMO) $('mstatus').textContent = demoNote;
async function loadMemories() {
  try { memories = await db.list('memories', 'id,name,caption,path,hearts,created_at,reactions', 'created_at'); renderMemories(); }
  catch (e) { if (!memories.length) $('gallery').innerHTML = '<div class="empty">Couldn\'t reach the album right now.</div>'; }
}
function renderMemories() {
  $('mcount').textContent = memories.length;
  if (!memories.length) { $('gallery').innerHTML = '<div class="empty">No memories yet. Share the first one.</div>'; return; }
  $('gallery').innerHTML = memories.map(m => {
    const r = (hashNum(m.id) * 4 - 2).toFixed(2), on = hearted.has(m.id), url = db.photoUrl(m);
    return `<figure class="pol" style="--r:${r}deg;margin:0 0 26px"><img src="${esc(url)}" alt="${esc(m.caption || 'A memory from ' + m.name)}" loading="lazy">
      ${m.caption ? `<p>${esc(m.caption)}</p>` : ''}${reactBar('memories', m)}
      <footer><span><b class="by">${esc(m.name)}</b> · ${when(m.created_at)}</span>
      <button class="heart" data-mh="${esc(m.id)}" aria-pressed="${on}" aria-label="Heart this memory">${heartSvg}${m.hearts || ''}</button>
      ${canDel(m.id) ? `<button class="del" data-md="${esc(m.id)}">Remove</button>` : ''}</footer></figure>`;
  }).join('');
}
$('gallery').onclick = async e => {
  const rx = e.target.closest('[data-re]'); if (rx) return onReact(rx, memories, renderMemories);
  const h = e.target.closest('[data-mh]'), d = e.target.closest('[data-md]');
  if (h) { const id = h.dataset.mh, m = memories.find(x => x.id === id); if (!m) return; const delta = hearted.has(id) ? -1 : 1; h.disabled = true;
    try { await db.heart('memories', id, delta); delta > 0 ? hearted.add(id) : hearted.delete(id); saveHearted(); m.hearts = Math.max(0, (m.hearts || 0) + delta); renderMemories(); } catch (err) { h.disabled = false; } }
  if (d) { if (!d.dataset.sure) { d.dataset.sure = 1; d.textContent = 'Remove for good?'; return; }
    try { await db.remove('memories', d.dataset.md); mine.delete(d.dataset.md); saveMine(); memories = memories.filter(m => m.id !== d.dataset.md); renderMemories(); } catch (err) {} }
};
// Make photos lighter without cropping: keep the whole picture and its shape, cap the long edge at 2000px,
// and save as WebP (or JPEG where WebP isn't supported) at high quality. Small photos are kept as they are.
async function shrink(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => createImageBitmap(file).catch(() => null));
  let img = bmp;
  if (!img) { img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); }); }
  const w = img.width, h = img.height, k = Math.min(1, 2000 / Math.max(w, h));
  if (k === 1 && /^image\/(jpeg|webp)$/.test(file.type) && file.size < 900 * 1024) return file;
  const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
  const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, c.width, c.height);
  const enc = (type, q) => new Promise(r => c.toBlob(r, type, q));
  let out = await enc('image/webp', 0.86);
  if (!out || out.type !== 'image/webp') out = await enc('image/jpeg', 0.88);
  if (out.size > 4.8 * 1024 * 1024) out = await enc('image/jpeg', 0.8);
  return out;
}
async function pick(file) {
  if (!file) return;
  $('mstatus').textContent = 'Preparing your photo…';
  try { photo = await shrink(file); $('mprev').src = URL.createObjectURL(photo); $('mprev').hidden = false; $('dropText').hidden = true; $('mstatus').textContent = 'Looks good. Add a caption and share it.'; }
  catch (e) { photo = null; $('mstatus').textContent = 'That file couldn\'t be opened as a photo. Try a JPG or PNG.'; }
}
$('mfile').onchange = () => pick($('mfile').files[0]);
const drop = $('drop');
['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', e => pick(e.dataTransfer.files[0]));
$('mform').onsubmit = async e => {
  e.preventDefault();
  const name = $('mname').value.trim(), caption = $('mcap').value.trim();
  if (!photo) { $('mstatus').textContent = 'Choose a photo first.'; return; }
  if (!name) { $('mstatus').textContent = 'Add your name so people know whose memory it is.'; $('mname').focus(); return; }
  store.set('cove-name', name);
  $('msend').disabled = true; $('mstatus').textContent = 'Uploading…';
  try {
    const up = await db.upload(photo);
    const row = await db.add('memories', Object.assign({ name, caption, path: up.path, owner_token: token }, DEMO ? { url: up.url } : {}));
    mine.add(row.id); saveMine();
    photo = null; $('mfile').value = ''; $('mcap').value = ''; $('mprev').hidden = true; $('dropText').hidden = false;
    $('mstatus').textContent = DEMO ? demoNote : 'Shared. Thank you!';
    await loadMemories();
  } catch (err) { $('mstatus').textContent = 'The upload didn\'t go through. Try again, or try a smaller photo.'; }
  $('msend').disabled = false;
};

/* ---------- music: one queue for YouTube songs and the recorded carols ---------- */
const HITS = [
  ['All I Want for Christmas Is You', 'Mariah Carey', 'yXQViqx6GMY'],
  ['Santa Tell Me', 'Ariana Grande', 'jnXxxKZ57Tw'],
  ['Snowman', 'Sia', 'gset79KMmt0'],
  ['Carol of the Bells', 'Pentatonix', 'WSUFzC6_fp8'],
  ['Little Drummer Boy', 'Pentatonix', 'qJ_MGWio-vc'],
  ['Last Christmas', 'Wham!', 'E8gmARGvPlI'],
  ['Underneath the Tree', 'Kelly Clarkson', 'EM2Fnp_qnE8'],
  ['Mistletoe', 'Justin Bieber', 'LUjn3RpkcKY'],
  ['Christmas Tree Farm', 'Taylor Swift', 'mN3rDTAdM2o'],
  ["It's Beginning to Look a Lot Like Christmas", 'Michael Bublé', '0bhsXykXxfg'],
  ["Rockin' Around the Christmas Tree", 'Brenda Lee', 'TFsZy9t-qDc'],
  ['Jingle Bell Rock', 'Bobby Helms', 'ZnDmmiiFSUU'],
  ['Santa Baby', 'Eartha Kitt', 'HTCFi4l3nkY'],
  ['Feliz Navidad', 'José Feliciano', 'N8NcQzMQN_U'],
  ['Let It Snow! Let It Snow! Let It Snow!', 'Dean Martin', 'Rnil5LyK_B0'],
  ['A Holly Jolly Christmas', 'Burl Ives', 'e_AMTbO50vU'],
  ['Sleigh Ride', 'The Ronettes', 'DkXIJe8CaIc'],
  ['Hallelujah', 'Pentatonix', 'LRP8d7hhpoQ'],
  ['Mary, Did You Know?', 'Pentatonix', 'ifCWN5pJGIE'],
  ['Merry Christmas', 'Ed Sheeran & Elton John', 'Q_yuO8UNGmY']
].map(([t, a, yt]) => ({ t, a, yt }));
const CAROLS = [['jingle-bells', 'Jingle Bells'], ['deck-the-halls', 'Deck the Halls'], ['we-wish-you', 'We Wish You a Merry Christmas'], ['silent-night', 'Silent Night'], ['joy-to-the-world', 'Joy to the World']]
  .map(([f, t]) => ({ t, a: 'Fireside carols', mp3: 'audio/' + f + '.mp3' }));
const PLAY = '<path d="M7 4l13 8-13 8z"/>', PAUSE = '<rect x="6" y="5" width="4" height="14"/><rect x="14" y="5" width="4" height="14"/>';
const fmt = s => isFinite(s) && s > 0 ? Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0') : '0:00';
const songRow = (s, i, list) => `<li><button class="hit" data-list="${list}" data-i="${i}"><span class="n">${i + 1}</span>${s.yt ? `<img src="https://i.ytimg.com/vi/${s.yt}/mqdefault.jpg" alt="" loading="lazy">` : `<span class="cv" style="background:linear-gradient(145deg,#ff7a2f,#3a1c10)">${esc(s.t[0])}</span>`}<span><b>${esc(s.t)}</b><small>${esc(s.a)}</small></span><span class="pl">${'<svg viewBox="0 0 24 24">' + PLAY + '</svg>'}</span></button></li>`;
$('hits').innerHTML = HITS.map((s, i) => songRow(s, i, 'hits')).join('');
$('carols').innerHTML = CAROLS.map((s, i) => songRow(s, i, 'carols')).join('');

const audio = $('audio');
let queue = HITS, qi = -1, ytPlayer = null, ytReady = false, pendingYt = null, playing = false, ticker = null, extraSongs = [];
window.onYouTubeIframeAPIReady = () => {
  ytPlayer = new YT.Player('yt', {
    width: '100%', height: '100%', playerVars: { playsinline: 1, rel: 0, modestbranding: 1 },
    events: {
      onReady: () => { ytReady = true; ytPlayer.setVolume(+$('dVol').value); if (pendingYt) { ytPlayer.loadVideoById(pendingYt); pendingYt = null; } },
      onStateChange: e => { if (e.data === YT.PlayerState.ENDED) ended(); else if (e.data === YT.PlayerState.PLAYING) setPlaying(true); else if (e.data === YT.PlayerState.PAUSED) setPlaying(false); },
      onError: () => { $('dSub').textContent = 'That video can\'t play here, skipping…'; setTimeout(next, 900); }
    }
  });
};
{ const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; document.head.appendChild(s); }

function setPlaying(v) {
  if (v) use('music');
  playing = v; $('dIcon').innerHTML = v ? PAUSE : PLAY; $('dPlay').setAttribute('aria-label', v ? 'Pause' : 'Play');
  document.querySelectorAll('.hit').forEach(b => { const on = b.dataset.list === queue.name && +b.dataset.i === qi; b.classList.toggle('on', on); b.querySelector('.pl').innerHTML = '<svg viewBox="0 0 24 24">' + (on && v ? PAUSE : PLAY) + '</svg>'; });
}
HITS.name = 'hits'; CAROLS.name = 'carols';
const played = new Set();
function setCover(s) {
  const c = $('dCover');
  if (s.yt) { c.style.backgroundImage = `url(https://i.ytimg.com/vi/${s.yt}/hqdefault.jpg)`; c.textContent = ''; c.className = 'cover'; }
  else { c.style.backgroundImage = ''; c.textContent = (s.t || '♪')[0]; c.className = 'cover carol'; }
  c.hidden = false;
}
function playAt(list, i) {
  queue = list; qi = (i + list.length) % list.length; const s = list[qi];
  $('dTitle').textContent = s.t; $('dSub').textContent = s.a; setCover(s); if (s.yt) played.add(s.yt);
  if (s.yt) {
    audio.pause(); $('vidWrap').style.visibility = 'visible';
    if (ytReady) ytPlayer.loadVideoById(s.yt); else pendingYt = s.yt;
  } else {
    if (ytReady) ytPlayer.pauseVideo();
    audio.src = s.mp3; audio.volume = +$('dVol').value / 100; audio.play().catch(() => {});
  }
  setPlaying(true);
  if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: s.t, artist: s.a, artwork: s.yt ? [{ src: `https://i.ytimg.com/vi/${s.yt}/hqdefault.jpg`, sizes: '480x360', type: 'image/jpeg' }] : [] });
}
const cur = () => queue[qi];
function toggle() {
  if (qi < 0) return playAt(HITS, 0);
  const s = cur();
  if (s.yt) { if (!ytReady) return; playing ? ytPlayer.pauseVideo() : ytPlayer.playVideo(); }
  else { playing ? audio.pause() : audio.play().catch(() => {}); }
}
let resumeAt = null;
// When a song finishes on its own, the playlist's top-voted song that hasn't played yet goes next, then the queue carries on.
function ended() {
  if (resumeAt && queue === extraSongs) { const r = resumeAt; resumeAt = null; return playAt(r.list, r.i + 1); }
  const k = extraSongs.findIndex(x => x.votes > 0 && !played.has(x.yt));
  if (k >= 0 && queue !== extraSongs) { resumeAt = { list: queue, i: qi }; return playAt(extraSongs, k); }
  next();
}
function next() { if (qi < 0) return playAt(HITS, 0); playAt(queue, qi + 1); }
function prev() { if (qi < 0) return playAt(HITS, 0); const t = cur().yt ? (ytReady ? ytPlayer.getCurrentTime() : 0) : audio.currentTime; if (t > 4) { cur().yt ? ytPlayer.seekTo(0, true) : (audio.currentTime = 0); } else playAt(queue, qi - 1); }
audio.onplay = () => setPlaying(true); audio.onpause = () => { if (!cur()?.yt) setPlaying(false); }; audio.onended = ended;
$('dPlay').onclick = toggle; $('dNext').onclick = next; $('dPrev').onclick = prev;
$('heroPlay').onclick = () => { if (qi < 0) playAt(HITS, 0); else if (!playing) toggle(); };
$('playAll').onclick = () => playAt(HITS, 0);
$('shuffleAll').onclick = () => { const sh = HITS.slice().sort(() => Math.random() - 0.5); sh.name = 'shuffle'; playAt(sh, 0); };
document.addEventListener('click', e => {
  const b = e.target.closest('.hit'); if (!b) return;
  const list = b.dataset.list === 'hits' ? HITS : b.dataset.list === 'carols' ? CAROLS : extraSongs; const i = +b.dataset.i;
  if (queue === list && qi === i) toggle(); else playAt(list, i);
});
if ('mediaSession' in navigator) { try { navigator.mediaSession.setActionHandler('nexttrack', next); navigator.mediaSession.setActionHandler('previoustrack', prev); navigator.mediaSession.setActionHandler('play', toggle); navigator.mediaSession.setActionHandler('pause', toggle); } catch (e) {} }
$('dVol').oninput = () => { const v = +$('dVol').value; if (ytReady) ytPlayer.setVolume(v); audio.volume = v / 100; if (fireG) fireG.gain.value = v / 100 * 0.55; };
$('dVideo').onclick = () => $('dock').classList.toggle('big');
let seeking = false;
$('dSeek').addEventListener('input', () => { seeking = true; });
$('dSeek').addEventListener('change', () => { const s = cur(); if (!s) return; const f = $('dSeek').value / 1000;
  if (s.yt && ytReady) ytPlayer.seekTo(f * ytPlayer.getDuration(), true); else if (audio.duration) audio.currentTime = f * audio.duration; seeking = false; });
setInterval(() => {
  const s = cur(); if (!s) return; let t = 0, d = 0;
  if (s.yt && ytReady && ytPlayer.getDuration) { t = ytPlayer.getCurrentTime(); d = ytPlayer.getDuration(); } else { t = audio.currentTime; d = audio.duration; }
  $('dCur').textContent = fmt(t); $('dDur').textContent = fmt(d); if (!seeking && d) $('dSeek').value = t / d * 1000;
}, 500);

/* crackling fire */
let ac = null, fireSrc = null, fireG = null;
$('fire').onchange = () => {
  try {
    if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume();
    if ($('fire').checked) {
      const len = ac.sampleRate * 6, buf = ac.createBuffer(2, len, ac.sampleRate);
      for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c); let l = 0;
        for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; l = (l + .02 * w) / 1.02; d[i] = l * 3.0;
          if (Math.random() < .00018) { const L = 60 + Math.random() * 400, a = .2 + Math.random() * .6; for (let k = 0; k < L && i + k < len; k++) d[i + k] += (Math.random() * 2 - 1) * Math.exp(-k / (L / 4)) * a; } } }
      fireSrc = ac.createBufferSource(); fireSrc.buffer = buf; fireSrc.loop = true; const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2200;
      fireG = ac.createGain(); fireG.gain.value = +$('dVol').value / 100 * 0.55; fireSrc.connect(lp); lp.connect(fireG); fireG.connect(ac.destination); fireSrc.start();
    } else if (fireSrc) { fireSrc.stop(); fireSrc = null; }
  } catch (e) {}
};

/* ---------- shared playlist ---------- */
let songs = [];
const ytId = u => { const m = String(u || '').match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{11})/); return m ? m[1] : null; };
if (DEMO) $('pstatus').textContent = demoNote;
const voted = new Set(store.get('cove-voted', []));
async function loadSongs() {
  try { songs = await db.list('songs', 'id,name,title,artist,link,created_at,votes', 'created_at'); songs.sort((a, b) => (b.votes || 0) - (a.votes || 0)); renderSongs(); }
  catch (e) { if (!songs.length) $('plist').innerHTML = '<li><div>Couldn\'t reach the playlist right now.</div></li>'; }
}
function renderSongs() {
  extraSongs = songs.filter(s => ytId(s.link)).map(s => ({ t: s.title, a: s.artist || s.name, yt: ytId(s.link), votes: s.votes || 0 })); extraSongs.name = 'extra';
  if (!songs.length) { $('plist').innerHTML = '<li><div>No songs yet. What\'s the one you play every December?</div></li>'; return; }
  let k = 0;
  $('plist').innerHTML = songs.map(s => {
    const id = ytId(s.link), link = /^https:\/\//i.test(s.link || '') ? s.link : '';
    const btn = id ? `<button class="btn ghost" data-xi="${k++}">Play</button>` : link ? `<a href="${esc(link)}" target="_blank" rel="noopener">Listen</a>` : '';
    const on = voted.has(s.id);
    return `<li><button class="vote" data-vote="${esc(s.id)}" aria-pressed="${on}" aria-label="Vote for ${esc(s.title)}${s.votes ? ', ' + s.votes + ' votes' : ''}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5l7 9H5z"/></svg><b>${s.votes || 0}</b></button><div><b>${esc(s.title)}</b><small>${esc(s.artist || '')}${s.artist ? ' · ' : ''}added by ${esc(s.name)}</small></div>${btn}${canDel(s.id) ? `<button class="del" data-pd="${esc(s.id)}">Remove</button>` : ''}</li>`;
  }).join('');
}
$('plist').onclick = async e => {
  const v = e.target.closest('[data-vote]');
  if (v) { const id = v.dataset.vote, s = songs.find(x => x.id === id); if (!s) return; const delta = voted.has(id) ? -1 : 1; v.disabled = true;
    try { if (DEMO) local.patch('songs', id, r => { r.votes = Math.max(0, (r.votes || 0) + delta); }); else { const { error } = await sb.rpc('vote_song', { p: id, delta }); if (error) throw error; }
      delta > 0 ? voted.add(id) : voted.delete(id); store.set('cove-voted', [...voted]); s.votes = Math.max(0, (s.votes || 0) + delta); songs.sort((a, b) => (b.votes || 0) - (a.votes || 0)); renderSongs(); } catch (err) { v.disabled = false; }
    return; }
  const p = e.target.closest('[data-xi]'); if (p) return playAt(extraSongs, +p.dataset.xi);
  const d = e.target.closest('[data-pd]'); if (!d) return;
  if (!d.dataset.sure) { d.dataset.sure = 1; d.textContent = 'Sure?'; return; }
  try { await db.remove('songs', d.dataset.pd); mine.delete(d.dataset.pd); saveMine(); songs = songs.filter(s => s.id !== d.dataset.pd); renderSongs(); } catch (err) {}
};
$('pform').onsubmit = async e => {
  e.preventDefault();
  const title = $('ptitle').value.trim(), artist = $('partist').value.trim(), link = $('plink').value.trim();
  const name = store.get('cove-name', '') || 'A friend';
  if (!title) { $('pstatus').textContent = 'Add a song name first.'; return; }
  if (link && !/^https:\/\//i.test(link)) { $('pstatus').textContent = 'Links need to start with https://'; return; }
  $('psend').disabled = true;
  try { const row = await db.add('songs', { name, title, artist, link, owner_token: token }); mine.add(row.id); saveMine(); ['ptitle', 'partist', 'plink'].forEach(i => $(i).value = ''); $('pstatus').textContent = DEMO ? demoNote : 'Added.'; await loadSongs(); }
  catch (err) { $('pstatus').textContent = 'That didn\'t save. Try again.'; }
  $('psend').disabled = false;
};

/* ---------- games ---------- */
let scores = [], allScores = [], lbGame = 'snow';
async function loadScores() {
  try { allScores = await db.list('scores', 'id,name,score,created_at,game', 'score'); renderBoard(); } catch (e) {}
}
$('lbtabs').onclick = e => { const b = e.target.closest('[data-g]'); if (!b) return; showBoard(b.dataset.g); };
function showBoard(g) { lbGame = g; $('lbtabs').querySelectorAll('.chip').forEach(x => x.setAttribute('aria-pressed', x.dataset.g === g)); renderBoard(); }
function renderBoard() {
  const seen = new Set(); scores = allScores.filter(r => (r.game || 'snow') === lbGame).sort((a, b) => b.score - a.score).filter(r => { const k = r.name.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
  const top = scores.slice(0, 5);
  $('board').innerHTML = top.length ? top.map((s, i) => `<li><span>${i + 1}. ${esc(s.name)}</span><span>${Number(s.score) || 0}${adminKey && s.id ? ` <button class="del" data-sd="${esc(s.id)}">Remove</button>` : ''}</span></li>`).join('') : '<li><span>No scores yet. Set the first one.</span><span></span></li>';
}
async function saveScore(v, game = 'snow') {
  const name = store.get('cove-name', ''); if (!name || v <= 0) return false;
  try { await db.add('scores', game === 'snow' ? { name, score: v } : { name, score: Math.min(2000, v), game }); await loadScores(); showBoard(game); return true; } catch (e) { return false; }
}
$('board').onclick = async e => { const d = e.target.closest('[data-sd]'); if (!d) return;
  if (!d.dataset.sure) { d.dataset.sure = 1; d.textContent = 'Sure?'; return; }
  try { await db.remove('scores', d.dataset.sd); await loadScores(); } catch (err) {} };
let sizeGame = () => {};
/* ---------- snowflake catch ---------- */
const cv=$('cv'),cx=cv.getContext('2d');
let W=0,H=0,px=0,items=[],sc=0,left=30,run=false,last=0,spawn=0,keys={};
function size(){const r=cv.getBoundingClientRect(),d=devicePixelRatio||1;W=r.width;H=r.height;cv.width=W*d;cv.height=H*d;cx.setTransform(d,0,0,d,0,0);if(!px)px=W/2;if(!run)draw()}
const cro=new ResizeObserver(size);cro.observe(cv);sizeGame=size;
function flake(x,y,r){cx.strokeStyle='#fff';cx.lineWidth=2;cx.beginPath();for(let i=0;i<3;i++){const a=i*Math.PI/3;cx.moveTo(x-Math.cos(a)*r,y-Math.sin(a)*r);cx.lineTo(x+Math.cos(a)*r,y+Math.sin(a)*r)}cx.stroke()}
function star(x,y,r){cx.fillStyle='#ffc46b';cx.beginPath();for(let i=0;i<10;i++){const a=-Math.PI/2+i*Math.PI/5,q=i%2?r*.45:r;cx.lineTo(x+Math.cos(a)*q,y+Math.sin(a)*q)}cx.fill()}
function coal(x,y,r){cx.fillStyle='#2a2a2a';cx.beginPath();cx.arc(x,y,r,0,7);cx.fill();cx.fillStyle='#555';cx.beginPath();cx.arc(x-r*.3,y-r*.3,r*.3,0,7);cx.fill()}
function draw(){
  const sg=cx.createLinearGradient(0,0,0,H);sg.addColorStop(0,'#060c18');sg.addColorStop(1,'#16243d');cx.fillStyle=sg;cx.fillRect(0,0,W,H);
  cx.fillStyle='#e9f1f6';cx.beginPath();cx.moveTo(0,H-20);cx.quadraticCurveTo(W/3,H-40,W/2,H-24);cx.quadraticCurveTo(W*.8,H-10,W,H-30);cx.lineTo(W,H);cx.lineTo(0,H);cx.fill();
  for(const it of items){if(it.k==='f')flake(it.x,it.y,it.r);else if(it.k==='s')star(it.x,it.y,it.r);else coal(it.x,it.y,it.r)}
  const bw=76,by=H-52;cx.fillStyle='#ff7a2f';cx.beginPath();cx.roundRect(px-bw/2,by,bw,30,[4,4,14,14]);cx.fill();
  cx.fillStyle='#f6f1e7';cx.fillRect(px-bw/2-4,by-6,bw+8,10);
  cx.strokeStyle='#ff7a2f';cx.lineWidth=6;cx.beginPath();cx.arc(px+bw/2+4,by+14,10,-1.4,1.4);cx.stroke();
}
function tick(t){
  if(!run)return;const dt=Math.min(.05,(t-last)/1000);last=t;left-=dt;
  if(keys.ArrowLeft)px-=420*dt;if(keys.ArrowRight)px+=420*dt;px=Math.max(38,Math.min(W-38,px));
  spawn-=dt;const pace=1+(30-left)/18;
  if(spawn<=0){spawn=.45/pace;const r=Math.random(),k=r<.12?'s':r<.3?'c':'f';items.push({k,x:20+Math.random()*(W-40),y:-12,r:k==='s'?13:k==='c'?11:10,v:(110+Math.random()*90)*pace})}
  const by=H-52;
  items=items.filter(it=>{it.y+=it.v*dt;if(it.y>by-4&&it.y<by+26&&Math.abs(it.x-px)<46){sc+=it.k==='s'?5:it.k==='c'?-3:1;if(sc<0)sc=0;return false}return it.y<H+20});
  $('score').textContent='Score '+sc;$('time').textContent=Math.max(0,Math.ceil(left))+'s';draw();
  if(left<=0){run=false;$('otitle').textContent=sc+' points!';
    const best=store.get('cove-snow-best',0);if(sc>best)store.set('cove-snow-best',sc);$('otext').textContent=best>=sc?'Your best is '+best+'. Go again?':'That\'s a new personal best.';
    $('play').textContent='Play again';$('over').hidden=false;saveScore(sc);return}
  requestAnimationFrame(tick);
}
$('play').onclick=()=>{const nm=$('sname').value.trim();if(nm)store.set('cove-name',nm);items=[];sc=0;left=30;spawn=0;run=true;$('over').hidden=true;cv.focus();last=performance.now();requestAnimationFrame(tick)};
const mv=e=>{const r=cv.getBoundingClientRect();px=e.clientX-r.left};
cv.addEventListener('pointermove',mv);cv.addEventListener('pointerdown',mv);
cv.addEventListener('keydown',e=>{if(e.key.startsWith('Arrow')){keys[e.key]=true;e.preventDefault()}});
cv.addEventListener('keyup',e=>{keys[e.key]=false});

/* ---------- ornament match ---------- */
const ICONS=[
 '<path d="M32 6 52 44H12Z" fill="#2f8f6b"/><rect x="28" y="44" width="8" height="10" fill="#6b3a22"/>',
 '<path d="M32 6l7 16 17 1-13 11 4 17-15-9-15 9 4-17L8 23l17-1z" fill="#f4c35a"/>',
 '<path d="M18 44c0-18 6-30 14-30s14 12 14 30z" fill="#f4c35a"/><rect x="14" y="42" width="36" height="6" rx="3" fill="#c98a12"/><circle cx="32" cy="52" r="5" fill="#c98a12"/>',
 '<path d="M38 58V22a8 8 0 0 0-16 0" fill="none" stroke="#e23d52" stroke-width="8" stroke-linecap="round"/><path d="M38 58V22a8 8 0 0 0-16 0" fill="none" stroke="#fff" stroke-width="8" stroke-dasharray="4 6"/>',
 '<rect x="10" y="26" width="44" height="30" rx="3" fill="#e23d52"/><rect x="8" y="20" width="48" height="10" rx="3" fill="#c22a3e"/><rect x="28" y="20" width="8" height="36" fill="#f4c35a"/><path d="M32 20c-8-12-16-4-8 0M32 20c8-12 16-4 8 0" fill="none" stroke="#f4c35a" stroke-width="4"/>',
 '<g stroke="#4a6fd0" stroke-width="5" stroke-linecap="round"><path d="M32 6v52M9 19l46 26M9 45l46-26"/></g>',
 '<path d="M18 30V16a8 8 0 0 1 16 0v14l8-6a5 5 0 0 1 6 8L38 44v12H18z" fill="#2f8f6b"/><rect x="16" y="48" width="24" height="10" rx="3" fill="#f6f1e7"/>',
 '<circle cx="32" cy="36" r="20" fill="#e23d52"/><rect x="27" y="10" width="10" height="8" rx="2" fill="#c98a12"/><path d="M14 34h36" stroke="#f4c35a" stroke-width="4"/>'
];
let deck=[],open=[],mvs=0,lock=false,mbest=null;
try{mbest=+localStorage.getItem('cove-mem-best')||null}catch(e){}
function deal(){
  deck=[...ICONS.keys(),...ICONS.keys()].sort(()=>Math.random()-.5).map(v=>({v,up:false,done:false}));open=[];mvs=0;lock=false;
  $('mem').innerHTML=deck.map((c,i)=>`<button data-i="${i}" aria-label="Card ${i+1}"><svg viewBox="0 0 64 64">${ICONS[c.v]}</svg></button>`).join('');
  $('moves').textContent='0 moves';$('mbest').textContent=mbest?'Best: '+mbest+' moves':'';
}
$('mem').onclick=e=>{
  const b=e.target.closest('[data-i]');if(!b||lock)return;const c=deck[b.dataset.i];if(c.up||c.done)return;
  c.up=true;b.classList.add('up');open.push(+b.dataset.i);
  if(open.length===2){mvs++;$('moves').textContent=mvs+(mvs===1?' move':' moves');const[a,z]=open.map(i=>deck[i]);
    if(a.v===z.v){a.done=z.done=true;open.forEach(i=>$('mem').children[i].classList.add('done'));open=[];
      if(deck.every(d=>d.done)){$('moves').textContent='All pairs in '+mvs+' moves!';if(!mbest||mvs<mbest){mbest=mvs;try{localStorage.setItem('cove-mem-best',mvs)}catch(e){}}$('mbest').textContent='Best: '+mbest+' moves'}}
    else{lock=true;setTimeout(()=>{open.forEach(i=>{deck[i].up=false;$('mem').children[i].classList.remove('up')});open=[];lock=false},800)}}
};
$('mreset').onclick=deal;deal();



/* ---------- guestbook map ---------- */
let visits = [], worldReady = null, gbFocus = null;
const loadWorld = () => worldReady || (worldReady = new Promise((res, rej) => { if (window.COVE_WORLD) return res(); const sc = document.createElement('script'); sc.src = 'lib/world.js?v=1'; sc.onload = res; sc.onerror = rej; document.head.appendChild(sc); }));
const COUNTRY_FIX = { 'United States of America': 'United States', 'Dem. Rep. Congo': 'DR Congo', 'Central African Rep.': 'Central African Republic', 'Bosnia and Herz.': 'Bosnia and Herzegovina', 'Dominican Rep.': 'Dominican Republic', 'Eq. Guinea': 'Equatorial Guinea', 'S. Sudan': 'South Sudan', 'Solomon Is.': 'Solomon Islands', 'Falkland Is.': 'Falkland Islands', 'Fr. S. Antarctic Lands': 'French Southern Lands', 'N. Cyprus': 'Northern Cyprus', 'W. Sahara': 'Western Sahara', 'eSwatini': 'Eswatini', "Côte d'Ivoire": "Côte d'Ivoire" };
const cName = n => COUNTRY_FIX[n] || n;
let countryXY = {};
async function loadVisits() {
  try {
    await loadWorld();
    if ($('gcountry').options.length < 2) {
      const W = window.COVE_WORLD; countryXY = {};
      W.countries.forEach(c => { countryXY[cName(c[0])] = [c[1], c[2]]; });
      const names = Object.keys(countryXY).sort((a, b) => a.localeCompare(b));
      $('gcountry').innerHTML = '<option value="">Where are you visiting from?</option>' + names.map(n => `<option>${esc(n)}</option>`).join('');
      const saved = store.get('cove-country', ''); if (saved) $('gcountry').value = saved;
      $('gmap').innerHTML = `<svg viewBox="0 0 ${W.w} ${W.h}" role="img" aria-label="World map of where friends are visiting from"><path class="land" d="${W.d}"/><g id="gdots"></g></svg>`;
    }
  } catch (e) { $('gmap').innerHTML = '<div class="empty">The map couldn\'t load.</div>'; }
  try { visits = await db.list('visits', 'id,name,country,city,message,created_at', 'created_at'); renderVisits(); }
  catch (e) { $('glist').innerHTML = '<li class="empty">Couldn\'t reach the guestbook right now.</li>'; }
}
function renderVisits() {
  $('vcount').textContent = visits.length;
  const by = {}; visits.forEach(v => { (by[v.country] = by[v.country] || []).push(v); });
  $('ccount').textContent = Object.keys(by).length;
  const dots = $('gdots');
  if (dots) dots.innerHTML = Object.entries(by).filter(([c]) => countryXY[c]).map(([c, list]) => {
    const [x, y] = countryXY[c], r = Math.min(16, 5 + Math.sqrt(list.length) * 3);
    return `<g class="pin${gbFocus === c ? ' on' : ''}" data-c="${esc(c)}" tabindex="0" role="button" aria-label="${esc(c)}: ${list.length} ${list.length > 1 ? 'friends' : 'friend'}"><circle class="halo" cx="${x}" cy="${y}" r="${r + 7}"/><circle cx="${x}" cy="${y}" r="${r}"/>${list.length > 1 ? `<text x="${x}" y="${y + 4}">${list.length}</text>` : ''}<title>${esc(c)}: ${list.map(v => v.name).join(', ')}</title></g>`;
  }).join('');
  const shown = gbFocus ? visits.filter(v => v.country === gbFocus) : visits;
  $('gfocus').innerHTML = gbFocus ? `Showing friends from <b>${esc(gbFocus)}</b> <button class="chip" id="gall">Show everyone</button>` : '';
  $('glist').innerHTML = shown.length ? shown.map(v => `<li><b>${esc(v.name)}</b><span>${v.city ? esc(v.city) + ', ' : ''}${esc(v.country)} · ${when(v.created_at)}</span>${v.message ? `<p>${esc(v.message)}</p>` : ''}${canDel(v.id) ? `<button class="del" data-vd="${esc(v.id)}">Remove</button>` : ''}</li>`).join('') : '<li class="empty">No one has signed the guestbook yet. Be the first.</li>';
}
$('gmap').addEventListener('click', e => { const g = e.target.closest('.pin'); if (!g) return; gbFocus = gbFocus === g.dataset.c ? null : g.dataset.c; renderVisits(); });
$('gmap').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { const g = e.target.closest('.pin'); if (g) { e.preventDefault(); g.click(); } } });
$('gfocus').addEventListener('click', e => { if (e.target.id === 'gall') { gbFocus = null; renderVisits(); } });
$('glist').onclick = async e => { const d = e.target.closest('[data-vd]'); if (!d) return;
  if (!d.dataset.sure) { d.dataset.sure = 1; d.textContent = 'Remove for good?'; return; }
  try { await db.remove('visits', d.dataset.vd); mine.delete(d.dataset.vd); saveMine(); visits = visits.filter(v => v.id !== d.dataset.vd); renderVisits(); } catch (err) {} };
$('vform').onsubmit = async e => {
  e.preventDefault();
  const name = $('vname').value.trim(), country = $('gcountry').value, city = $('vcity').value.trim(), message = $('vmsg').value.trim();
  if (!name) { $('vstatus').textContent = 'Add your name first.'; $('vname').focus(); return; }
  if (!country) { $('vstatus').textContent = 'Pick your country.'; $('gcountry').focus(); return; }
  store.set('cove-name', name); store.set('cove-country', country);
  $('vsend').disabled = true; $('vstatus').textContent = 'Signing…';
  try { const row = await db.add('visits', { name, country, city, message, owner_token: token }); mine.add(row.id); saveMine(); $('vmsg').value = ''; $('vstatus').textContent = DEMO ? demoNote : 'Signed. Welcome to the Cove!'; gbFocus = null; await loadVisits(); }
  catch (err) { $('vstatus').textContent = 'That didn\'t save. Try again in a moment.'; }
  $('vsend').disabled = false;
};

/* ---------- moderation (only for whoever has the admin key) ---------- */
function adminPage() {
  $('astate').textContent = adminKey ? 'Moderation is on for this device. A Remove button now shows on every note, photo, song, score and guestbook entry.' : 'Moderation is off on this device.';
  $('aoff').hidden = !adminKey;
  loadStats();
}
$('aform').onsubmit = async e => {
  e.preventDefault(); const k = $('akey').value.trim(); if (!k) return;
  $('astatus').textContent = 'Checking…';
  try { const { data, error } = await sb.rpc('admin_check', { k }); if (error) throw error;
    if (!data) { $('astatus').textContent = 'That key isn\'t right.'; return; }
    adminKey = k; store.set('cove-admin', k); $('akey').value = ''; $('astatus').textContent = 'You\'re in.'; adminPage();
  } catch (err) { $('astatus').textContent = 'Couldn\'t check the key. Has the upgrade been run in Supabase?'; }
};
$('aoff').onclick = () => { adminKey = ''; store.set('cove-admin', ''); $('astatus').textContent = 'Signed out of moderation.'; adminPage(); };

/* ---------- year in review slideshow ---------- */
{
  let si = 0, sTimer = null, list = [];
  const show = $('show');
  const paint = () => {
    const m = list[si]; if (!m) return;
    const img = new Image(); img.src = db.photoUrl(m); img.alt = m.caption || 'A memory from ' + m.name;
    img.className = 'kb' + (si % 2 ? ' alt' : '');
    const stage = $('showStage'); const old = stage.querySelector('img');
    img.onload = () => { stage.appendChild(img); requestAnimationFrame(() => img.classList.add('in')); if (old) { old.classList.remove('in'); setTimeout(() => old.remove(), 1200); } };
    $('showCap').innerHTML = `${m.caption ? `<p>${esc(m.caption)}</p>` : ''}<span>${esc(m.name)} · ${when(m.created_at)}</span>`;
    $('showN').textContent = `${si + 1} / ${list.length}`;
  };
  const go = d => { si = (si + d + list.length) % list.length; paint(); clearInterval(sTimer); sTimer = setInterval(() => go(1), 6500); };
  const close = () => { show.hidden = true; clearInterval(sTimer); document.body.style.overflow = ''; $('showStage').innerHTML = ''; removeEventListener('keydown', keys); };
  const keys = e => { if (e.key === 'Escape') close(); if (e.key === 'ArrowRight') go(1); if (e.key === 'ArrowLeft') go(-1); };
  $('slideshow').onclick = () => {
    list = memories.slice().reverse(); if (!list.length) { $('mstatus').textContent = 'Share a memory first, then play the slideshow.'; return; }
    si = 0; show.hidden = false; document.body.style.overflow = 'hidden'; paint();
    sTimer = setInterval(() => go(1), 6500); addEventListener('keydown', keys); $('showClose').focus();
    if (!playing) { const i = HITS.findIndex(h => /Merry Christmas/.test(h.t)); playAt(HITS, i < 0 ? 0 : i); }
  };
  $('showClose').onclick = close; $('showNext').onclick = () => go(1); $('showPrev').onclick = () => go(-1);
}

/* ---------- Christmas Day celebration ---------- */
{
  const isXmas = () => { const d = new Date(); return (d.getMonth() === 11 && d.getDate() === 25) || /[?&]xmas\b/.test(location.search); };
  const fw = $('fw'), fx = fw.getContext('2d');
  let parts = [], fwOn = false, fwEnd = 0, lastT = 0;
  const sizeFw = () => { const d = Math.min(devicePixelRatio || 1, 2); fw.width = fw.clientWidth * d; fw.height = fw.clientHeight * d; fx.setTransform(d, 0, 0, d, 0, 0); };
  const COLORS = ['#ffd56b', '#ff6b6b', '#7dffa8', '#fff4e0', '#ff9a3c'];
  const burst = () => { const W = fw.clientWidth, H = fw.clientHeight, x = W * (0.15 + Math.random() * 0.7), y = H * (0.12 + Math.random() * 0.3), c = COLORS[Math.random() * COLORS.length | 0];
    for (let i = 0; i < 70; i++) { const a = Math.random() * 6.283, v = 60 + Math.random() * 160; parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: 0, max: 1.2 + Math.random() * 0.8, c }); } };
  const tick = t => {
    const dt = Math.min(0.05, (t - lastT) / 1000 || 0.016); lastT = t;
    fx.clearRect(0, 0, fw.clientWidth, fw.clientHeight);
    if (fwOn && t < fwEnd && Math.random() < dt * 2.2) burst();
    parts = parts.filter(p => (p.t += dt) < p.max);
    for (const p of parts) { p.vy += 70 * dt; p.vx *= 0.985; p.vy *= 0.985; p.x += p.vx * dt; p.y += p.vy * dt; fx.globalAlpha = Math.max(0, 1 - p.t / p.max); fx.fillStyle = p.c; fx.beginPath(); fx.arc(p.x, p.y, 2.1, 0, 6.283); fx.fill(); }
    if (parts.length || (fwOn && t < fwEnd)) requestAnimationFrame(tick); else fwOn = false;
  };
  const celebrate = () => {
    document.body.classList.add('xmas'); sizeFw();
    if (window.coveScene) window.coveScene.celebrate(true); else addEventListener('cove:scene', () => window.coveScene.celebrate(true), { once: true });
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    fwEnd = performance.now() + 14000; if (!fwOn) { fwOn = true; lastT = performance.now(); requestAnimationFrame(tick); }
  };
  $('xmasGo').onclick = () => { celebrate(); if (!playing) playAt(HITS, 0); };
  addEventListener('resize', () => { if (document.body.classList.contains('xmas')) sizeFw(); });
  if (isXmas()) celebrate();
  else { const now = new Date(), mid = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1) - now; if (mid < 2147483647) setTimeout(() => { if (isXmas()) { celebrate(); const c = $('count'); c.innerHTML = '<b>Merry Christmas</b>'; } }, mid + 500); }
}

/* ---------- daily hello for the visitor count ---------- */
if (sb) { const today = new Date().toISOString().slice(0, 10); if (store.get('cove-ping', '') !== today) sb.rpc('ping', { token }).then(({ error }) => { if (!error) store.set('cove-ping', today); }); }

/* ---------- who's here: live presence with glowing avatars on the logs ---------- */
{
  let people = [], room = null;
  const me = () => (store.get('cove-name', '') || '').trim();
  const initials = n => (n || '★').split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
  const hue = s => Math.round(hashNum(s) * 360);
  const renderHere = () => {
    const n = people.length;
    $('here').hidden = n < 1;
    $('hereText').textContent = n === 1 ? 'Just you by the fire right now' : `${n} people by the fire right now`;
    $('seats').innerHTML = people.slice(0, 9).map((p, i) => `<div class="av${p.self ? ' me' : ''}" data-i="${i}" style="--h:${hue(p.key)}"><b>${esc(initials(p.name))}</b><span>${esc(p.self ? (p.name ? p.name + ' (you)' : 'You') : (p.name || 'A friend'))}</span></div>`).join('');
  };
  const placeSeats = () => {
    requestAnimationFrame(placeSeats);
    if (current !== 'home' || !window.coveScene || !window.coveScene.seats) return;
    const pts = window.coveScene.seats(), els = $('seats').children;
    for (let i = 0; i < els.length; i++) { const p = pts[i]; if (!p) continue; els[i].style.transform = `translate(${p.x}px,${p.y}px)`; els[i].style.opacity = p.ok ? 1 : 0; }
  };
  requestAnimationFrame(placeSeats);
  if (sb && sb.channel) {
    room = sb.channel('cove-fire', { config: { presence: { key: token } } });
    room.on('presence', { event: 'sync' }, () => {
      const st = room.presenceState();
      people = Object.entries(st).map(([key, metas]) => ({ key, name: (metas[0] && metas[0].name) || '', self: key === token }));
      people.sort((a, b) => (b.self - a.self) || a.key.localeCompare(b.key));
      renderHere();
    }).subscribe(status => { if (status === 'SUBSCRIBED') room.track({ name: me() }); });
    const retrack = () => room && room.track({ name: me() });
    // Leave the fire when the tab has been in the background for a minute, come back when it's open again.
    let away = null;
    document.addEventListener('visibilitychange', () => {
      clearTimeout(away);
      if (document.hidden) away = setTimeout(() => room.untrack(), 60000); else retrack();
    });
    addEventListener('pagehide', () => room.untrack());
    nameFields.forEach(i => $(i).addEventListener('change', retrack));
  } else { people = [{ key: token, name: me(), self: true }]; renderHere(); }
}

/* ---------- wishes jar ---------- */
const OPEN_AT = new Date('2026-12-31T18:00:00Z');
const myWishes = () => store.get('cove-wishes', []);
let wishTimer = null;
async function loadWishes() {
  const open = Date.now() >= OPEN_AT;
  let n = 0;
  try { if (DEMO) n = local.list('wishes').length; else { const { data, error } = await sb.rpc('wish_count'); if (error) throw error; n = data || 0; } } catch (e) { n = myWishes().length; }
  $('wcount').textContent = n;
  $('jarStars').innerHTML = Array.from({ length: Math.min(n, 60) }, (_, i) => {
    const r1 = hashNum('w' + i), r2 = hashNum('y' + i), x = 52 + r1 * 116, y = 236 - Math.floor(i / 7) * 13 - r2 * 8, c = ['#ffc46b', '#ffd6e0', '#c9f0d2', '#cfe3ff', '#fff3a8'][i % 5];
    return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="16" height="11" rx="2" fill="${c}" transform="rotate(${(r2 * 70 - 35).toFixed(0)} ${(x + 8).toFixed(1)} ${(y + 5).toFixed(1)})" opacity=".92"/>`;
  }).join('');
  const tick = () => {
    const ms = OPEN_AT - Date.now();
    if (ms <= 0) { $('opens').innerHTML = '<b>The jar is open.</b> Read everyone\'s wishes below.'; return; }
    const d = Math.floor(ms / 864e5), h = Math.floor(ms / 36e5) % 24, m = Math.floor(ms / 6e4) % 60;
    $('opens').innerHTML = `Opens on New Year's Eve<br><b>${d ? d + 'd ' : ''}${h}h ${m}m</b> to go`;
    clearTimeout(wishTimer); if (current === 'wishes') wishTimer = setTimeout(tick, 30000);
  };
  tick();
  const mineW = myWishes();
  $('wmineHead').hidden = !mineW.length;
  $('wmine').innerHTML = mineW.map(w => `<li><b>Sealed</b><span>${when(w.at)}</span><p>${esc(w.text)}</p>${w.id ? `<button class="del" data-wd="${esc(w.id)}">Take it back</button>` : ''}</li>`).join('');
  $('wopen').hidden = !open;
  if (open) {
    try { const rows = await db.list('wishes', 'id,name,text,created_at', 'created_at');
      $('wall2').innerHTML = rows.length ? rows.map(w => { const r = (hashNum(w.id) * 6 - 3).toFixed(2), c = ['#fff3a8', '#c9f0d2', '#ffd6e0', '#cfe3ff'][Math.floor(hashNum(w.name) * 4)];
        return `<article class="pn" style="background:${c};--r:${r}deg;--pin:#c2384b"><div class="k">Wish for 2027</div><p>${esc(w.text)}</p><footer><span><b class="by">— ${esc(w.name)}</b></span>${canDel(w.id) ? `<button class="del" data-wd2="${esc(w.id)}">Remove</button>` : ''}</footer></article>`; }).join('') : '<div class="empty">No wishes were left in the jar.</div>';
    } catch (e) { $('wall2').innerHTML = '<div class="empty">Couldn\'t open the jar right now.</div>'; }
  }
}
$('wform').onsubmit = async e => {
  e.preventDefault();
  const name = $('wname').value.trim(), text = $('wtext').value.trim();
  if (!name) { $('wstatus').textContent = 'Add your name so we know whose wish it is.'; $('wname').focus(); return; }
  if (!text) { $('wtext').focus(); return; }
  store.set('cove-name', name);
  $('wsend').disabled = true; $('wstatus').textContent = 'Folding it up…';
  try { const row = await db.add('wishes', { name, text, owner_token: token }); if (row.id) { mine.add(row.id); saveMine(); }
    store.set('cove-wishes', [{ id: row.id || '', text, at: new Date().toISOString() }].concat(myWishes()));
    $('wtext').value = ''; $('wstatus').textContent = DEMO ? demoNote : 'In the jar. See you on New Year\'s Eve!';
    const jar = document.querySelector('.jar'); jar.classList.remove('shake'); void jar.getBoundingClientRect(); jar.classList.add('shake');
    await loadWishes();
  } catch (err) { const m = String((err && err.message) || ''); if (!/kind|slow/.test(m)) $('wstatus').textContent = 'That didn\'t save' + (m && !DEMO ? ' (' + m.slice(0, 80) + ')' : '') + '. Try again in a moment.'; }
  $('wsend').disabled = false;
};
document.getElementById('page-wishes').addEventListener('click', async e => {
  const d = e.target.closest('[data-wd],[data-wd2]'); if (!d) return;
  if (!d.dataset.sure) { d.dataset.sure = 1; d.textContent = 'Remove for good?'; return; }
  const id = d.dataset.wd || d.dataset.wd2;
  try { await db.remove('wishes', id); mine.delete(id); saveMine(); store.set('cove-wishes', myWishes().filter(w => w.id !== id)); await loadWishes(); } catch (err) {}
});

/* ---------- Christmas trivia ---------- */
const nmInput = () => `<input class="nm" maxlength="40" value="${esc(store.get('cove-name', ''))}" placeholder="Your name for the leaderboard" aria-label="Your name for the leaderboard">`;
const takeName = box => { const i = box.querySelector('input.nm'); const v = i && i.value.trim(); if (v) { store.set('cove-name', v); nameFields.forEach(f => { $(f).value = v; }); } };
document.querySelectorAll('.qstart input.nm').forEach(i => { i.value = savedName; });
{
  const Q = [
    ['In "The Twelve Days of Christmas", what is given on the fifth day?', 'Five gold rings', 'Five calling birds', 'Five French hens', 'Five swans a-swimming'],
    ['Which reindeer has a red nose?', 'Rudolph', 'Comet', 'Blitzen', 'Dasher'],
    ['In what year was Mariah Carey\'s "All I Want for Christmas Is You" first released?', '1994', '1999', '1989', '2004'],
    ['Where are the McCallisters flying when they leave Kevin behind in "Home Alone"?', 'Paris', 'London', 'Rome', 'Miami'],
    ['Who composed the music for the ballet "The Nutcracker"?', 'Tchaikovsky', 'Mozart', 'Beethoven', 'Bach'],
    ['How many reindeer pull Santa\'s sleigh in "A Visit from St. Nicholas", not counting Rudolph?', 'Eight', 'Six', 'Nine', 'Twelve'],
    ['What is Scrooge\'s first name in "A Christmas Carol"?', 'Ebenezer', 'Jacob', 'Bob', 'Fezziwig'],
    ['Pentatonix\'s "Carol of the Bells" comes from a folk chant from which country?', 'Ukraine', 'Germany', 'Ireland', 'Sweden'],
    ['Which country gives London a Christmas tree for Trafalgar Square every year?', 'Norway', 'Canada', 'Finland', 'Denmark'],
    ['How many sizes did the Grinch\'s heart grow?', 'Three', 'Two', 'Five', 'Ten'],
    ['What is the name of the snowman in "Frozen"?', 'Olaf', 'Frosty', 'Sven', 'Kristoff'],
    ['Which plant with bright red leaves is a Christmas favourite?', 'Poinsettia', 'Holly', 'Ivy', 'Amaryllis'],
    ['In "Elf", what does Buddy pour on his spaghetti?', 'Maple syrup', 'Hot chocolate', 'Ketchup', 'Eggnog'],
    ['On which date is Boxing Day?', 'December 26', 'December 24', 'December 31', 'January 6'],
    ['What three gifts did the Wise Men bring?', 'Gold, frankincense and myrrh', 'Gold, silver and bronze', 'Myrrh, oil and bread', 'Gold, wine and spices'],
    ['How do you say "Christmas" in Spanish?', 'Navidad', 'Noël', 'Natale', 'Weihnachten'],
    ['Which song begins "Dashing through the snow"?', 'Jingle Bells', 'Sleigh Ride', 'Let It Snow!', 'Winter Wonderland'],
    ['Which rice dish cooked in a tomato and pepper sauce is a Nigerian Christmas favourite?', 'Jollof rice', 'Paella', 'Biryani', 'Risotto'],
    ['Which film has the line "Keep the change, ya filthy animal"?', 'Home Alone', 'Elf', 'The Grinch', 'Love Actually'],
    ['According to the Bible, in which town was Jesus born?', 'Bethlehem', 'Nazareth', 'Jerusalem', 'Galilee'],
    ['Which saint is Santa Claus based on?', 'Saint Nicholas', 'Saint Patrick', 'Saint Christopher', 'Saint Stephen'],
    ['According to Guinness World Records, which is the best-selling single of all time?', '"White Christmas" by Bing Crosby', '"Last Christmas" by Wham!', '"Jingle Bell Rock" by Bobby Helms', '"Feliz Navidad" by José Feliciano'],
    ['In Wham!\'s "Last Christmas", what did the singer give away?', 'My heart', 'A ring', 'A gift', 'My love letter'],
    ['On which album is Sia\'s "Snowman"?', 'Everyday Is Christmas', 'This Is Acting', 'Music', '1000 Forms of Fear'],
    ['What colour are mistletoe berries?', 'White', 'Red', 'Purple', 'Black'],
    ['Who sings "Santa Tell Me"?', 'Ariana Grande', 'Kelly Clarkson', 'Sabrina Carpenter', 'Dua Lipa'],
    ['In "Frosty the Snowman", what are Frosty\'s eyes made of?', 'Coal', 'Buttons', 'Stones', 'Raisins'],
    ['Which country started the tradition of decorated Christmas trees in homes?', 'Germany', 'England', 'Italy', 'Russia'],
    ['Which character tries to steal Christmas from Whoville?', 'The Grinch', 'Scrooge', 'Jack Frost', 'Krampus'],
    ['What do people traditionally do when they meet under the mistletoe?', 'Kiss', 'Sing', 'Swap gifts', 'Make a wish']
  ];
  let qs = [], qi = 0, qsc = 0, qt = 0, qTimer = null, qLock = false;
  const box = $('quiz');
  const show = () => {
    const q = qs[qi]; qLock = false; qt = 15;
    const opts = q.slice(1).map((t, i) => ({ t, ok: i === 0 })).sort(() => Math.random() - 0.5);
    box.innerHTML = `<div class="qbar"><i style="animation-duration:15s"></i></div><div class="qn">Question ${qi + 1} of ${qs.length}</div><h4>${esc(q[0])}</h4><div class="opts">${opts.map(o => `<button type="button" data-ok="${o.ok ? 1 : 0}">${esc(o.t)}</button>`).join('')}</div>`;
    clearInterval(qTimer); qTimer = setInterval(() => { qt--; $('qinfo').textContent = qt + 's'; if (qt <= 0) answer(null); }, 1000); $('qinfo').textContent = '15s';
  };
  const answer = b => {
    if (qLock) return; qLock = true; clearInterval(qTimer);
    box.querySelectorAll('.opts button').forEach(x => { x.disabled = true; if (x.dataset.ok === '1') x.classList.add('right'); });
    const qb = box.querySelector('.qbar i'); if (qb) qb.style.animationPlayState = 'paused';
    if (b && b.dataset.ok === '1') { qsc += 10 + Math.max(0, qt) * 2; } else if (b) b.classList.add('wrong');
    $('qscore').textContent = 'Score ' + qsc;
    setTimeout(() => { qi++; qi < qs.length ? show() : done(); }, 1300);
  };
  const done = async () => {
    $('qinfo').textContent = '';
    const best = store.get('cove-trivia-best', 0); if (qsc > best) store.set('cove-trivia-best', qsc);
    box.innerHTML = `<div class="qstart"><h4>${qsc} points</h4><p>${qsc > best ? 'A new personal best!' : 'Your best is ' + best + '.'}</p>${nmInput()}<button class="btn" id="qgo">Play again</button></div>`;
    saveScore(qsc, 'trivia');
  };
  box.addEventListener('click', e => { if (e.target.id === 'qgo') { takeName(box); qs = Q.slice().sort(() => Math.random() - 0.5).slice(0, 10); qi = 0; qsc = 0; $('qscore').textContent = 'Score 0'; show(); return; } const b = e.target.closest('.opts button'); if (b) answer(b); });
}

/* ---------- unscramble ---------- */
{
  const WORDS = ['SNOWMAN', 'REINDEER', 'MISTLETOE', 'CHIMNEY', 'STOCKING', 'ORNAMENT', 'TINSEL', 'SLEIGH', 'CANDLE', 'GINGERBREAD', 'CAROL', 'PRESENT', 'FROSTY', 'WREATH', 'NUTCRACKER', 'ANGEL', 'BELLS', 'COCOA', 'HOLLY', 'JINGLE', 'ELVES', 'CHESTNUT', 'SNOWFLAKE', 'EGGNOG', 'MANGER', 'BETHLEHEM', 'FIREPLACE', 'LANTERN', 'BLIZZARD', 'TURKEY', 'COOKIES', 'SANTA', 'GIFTS', 'TREE', 'STAR', 'JOLLOF', 'CANDY', 'WINTER', 'MITTENS', 'SCARF'];
  let pool = [], word = '', wsc = 0, left = 0, wTimer = null, wrun = false;
  const box = $('words');
  const jumble = w => { let j; do { j = w.split('').sort(() => Math.random() - 0.5).join(''); } while (j === w && w.length > 1); return j; };
  const nextWord = () => {
    word = pool.pop() || WORDS[Math.random() * WORDS.length | 0];
    box.innerHTML = `<div class="tiles2">${jumble(word).split('').map(c => `<span>${c}</span>`).join('')}</div><form id="wf" class="wrow"><label class="sr" for="wguess">Your answer</label><input id="wguess" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Type the word"><button class="btn" type="submit">Go</button><button class="btn ghost" type="button" id="wskip">Skip</button></form><div class="note" id="wfb"></div>`;
    $('wguess').focus();
  };
  const end = () => {
    wrun = false; clearInterval(wTimer); $('wtime').textContent = '';
    const best = store.get('cove-words-best', 0); if (wsc > best) store.set('cove-words-best', wsc);
    box.innerHTML = `<div class="qstart"><h4>${wsc} points</h4><p>The last word was <b>${word}</b>. ${wsc > best ? 'A new personal best!' : 'Your best is ' + best + '.'}</p>${nmInput()}<button class="btn" id="wgo">Play again</button></div>`;
    saveScore(wsc, 'words');
  };
  box.addEventListener('click', e => {
    if (e.target.id === 'wgo') { takeName(box); pool = WORDS.slice().sort(() => Math.random() - 0.5); wsc = 0; left = 60; wrun = true; $('wscore').textContent = 'Score 0'; $('wtime').textContent = '60s'; nextWord();
      clearInterval(wTimer); wTimer = setInterval(() => { left--; $('wtime').textContent = left + 's'; if (left <= 0) end(); }, 1000); }
    if (e.target.id === 'wskip' && wrun) { $('wfb').textContent = 'It was ' + word + '.'; setTimeout(() => wrun && nextWord(), 700); }
  });
  box.addEventListener('submit', e => {
    e.preventDefault(); if (!wrun) return;
    const g = $('wguess').value.trim().toUpperCase().replace(/[^A-Z]/g, '');
    if (g === word) { wsc += word.length * 10; $('wscore').textContent = 'Score ' + wsc; box.querySelector('.tiles2').classList.add('ok'); setTimeout(() => wrun && nextWord(), 450); }
    else { $('wfb').textContent = 'Not quite. Try again or skip.'; $('wguess').select(); }
  });
}

/* ---------- send a card ---------- */
let drawCard = () => {};
{
  const cv = $('cardcv'), x = cv.getContext('2d'), W = 1080, H = 1350;
  let style = 'fire', bg = null;
  const og = new Image(); og.src = 'card-bg.jpg'; og.onload = () => { bg = og; drawCard(); };
  // People often type "To Tolu" or "Dear Tolu"; the card already says "Dear", so drop their own lead-in word.
  const cardTo = () => $('cto').value.trim().replace(/^(dear|to)\b[\s,:]*/i, '').replace(/[\s,]+$/, '');
  const cardFrom = () => $('cfrom').value.trim().replace(/^(from|love)\b[\s,:]*/i, '');
  $('cto').value = ''; $('cfrom').value = savedName;
  const wrap = (t, maxW) => { const words = t.split(/\s+/), lines = []; let l = ''; for (const w of words) { const tt = l ? l + ' ' + w : w; if (x.measureText(tt).width > maxW && l) { lines.push(l); l = w; } else l = tt; } if (l) lines.push(l); return lines; };
  const rng = seed => { let t = hashNum(seed) * 4294967295 >>> 0; return () => { t = t + 0x6D2B79F5 >>> 0; let r = Math.imul(t ^ t >>> 15, 1 | t); r = r + Math.imul(r ^ r >>> 7, 61 | r) ^ r; return ((r ^ r >>> 14) >>> 0) / 4294967296; }; };
  const snow = (n, seed) => { const R = rng(seed); x.fillStyle = '#fff'; for (let i = 0; i < n; i++) { const a = R(), b = R(), r = 1.5 + R() * 4; x.globalAlpha = 0.35 + a * 0.5; x.beginPath(); x.arc(a * W, b * H, r, 0, 6.283); x.fill(); } x.globalAlpha = 1; };
  drawCard = async () => {
    try { await Promise.all([document.fonts.load('80px "DM Serif Display"'), document.fonts.load('60px Caveat'), document.fonts.load('40px Inter')]); } catch (e) {}
    const to = cardTo(), msg = $('cmsg').value.trim(), from = cardFrom();
    let ink = '#fff', accent = '#ffc46b';
    if (style === 'fire') {
      x.fillStyle = '#0a1220'; x.fillRect(0, 0, W, H);
      if (bg) { const k = Math.max(W / bg.width, H * 0.66 / bg.height), w = bg.width * k; x.drawImage(bg, (W - w) / 2, 0, w, bg.height * k); }
      const g = x.createLinearGradient(0, H * 0.35, 0, H * 0.66); g.addColorStop(0, 'rgba(10,18,32,0)'); g.addColorStop(1, '#0a1220'); x.fillStyle = g; x.fillRect(0, 0, W, H);
      snow(120, 'f');
    } else if (style === 'snow') {
      const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#0d1b38'); g.addColorStop(1, '#3a5a8c'); x.fillStyle = g; x.fillRect(0, 0, W, H);
      x.fillStyle = '#eef4fb'; x.beginPath(); x.moveTo(0, H * 0.86); x.quadraticCurveTo(W * 0.3, H * 0.8, W * 0.55, H * 0.85); x.quadraticCurveTo(W * 0.8, H * 0.9, W, H * 0.83); x.lineTo(W, H); x.lineTo(0, H); x.fill();
      x.fillStyle = '#16305a'; [[150, 0.86, 170], [930, 0.84, 210], [800, 0.86, 120]].forEach(([tx, ty, th]) => { for (let k = 0; k < 3; k++) { const yy = H * ty - th * (0.3 + k * 0.32); x.beginPath(); x.moveTo(tx, yy - th * 0.45); x.lineTo(tx - th * (0.5 - k * 0.1), yy + th * 0.15); x.lineTo(tx + th * (0.5 - k * 0.1), yy + th * 0.15); x.fill(); } });
      x.fillStyle = '#fff8dc'; x.beginPath(); x.arc(860, 200, 70, 0, 6.283); x.fill();
      snow(260, 's'); accent = '#ffe7a3';
    } else {
      const g = x.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#0f3d2e'); g.addColorStop(1, '#06241a'); x.fillStyle = g; x.fillRect(0, 0, W, H);
      x.strokeStyle = '#d9b25f'; x.lineWidth = 6; x.strokeRect(40, 40, W - 80, H - 80); x.lineWidth = 2; x.strokeRect(58, 58, W - 116, H - 116);
      x.fillStyle = '#d9b25f'; const R = rng('gold'); for (let i = 0; i < 26; i++) { const a = R(), b = R(); x.globalAlpha = 0.25 + a * 0.4; x.beginPath(); x.arc(90 + a * (W - 180), 90 + b * 420, 2 + a * 5, 0, 6.283); x.fill(); } x.globalAlpha = 1;
      x.save(); x.translate(W / 2, 250); x.fillStyle = '#d9b25f'; x.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 30 : 74; x.lineTo(Math.cos(a) * r, Math.sin(a) * r); } x.fill(); x.restore();
      accent = '#e8c77a';
    }
    x.textAlign = 'center';
    x.fillStyle = accent; x.font = '600 34px Inter, sans-serif'; x.fillText(to ? 'DEAR ' + to.toUpperCase() : 'SEASON\'S GREETINGS', W / 2, H * 0.58);
    x.fillStyle = ink; x.font = '124px "DM Serif Display", Georgia, serif'; x.fillText('Merry Christmas', W / 2, H * 0.58 + 140);
    x.font = '46px Caveat, cursive'; x.fillStyle = 'rgba(255,255,255,.92)';
    const lines = wrap(msg, W - 220).slice(0, 5); lines.forEach((l, i) => x.fillText(l, W / 2, H * 0.58 + 230 + i * 56));
    if (from) { x.fillStyle = accent; x.font = '700 54px Caveat, cursive'; x.fillText('— ' + from, W / 2, H * 0.58 + 250 + lines.length * 56 + 30); }
    x.fillStyle = 'rgba(255,255,255,.45)'; x.font = '500 24px Inter, sans-serif'; x.fillText("Made in Caleb's Cove", W / 2, H - 70);
  };
  ['cto', 'cmsg', 'cfrom'].forEach(i => $(i).addEventListener('input', () => drawCard()));
  $('cstyle').onclick = e => { const b = e.target.closest('[data-s]'); if (!b) return; style = b.dataset.s; $('cstyle').querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', c === b)); drawCard(); };
  const blob = () => new Promise(r => cv.toBlob(r, 'image/png'));
  const site = location.origin + location.pathname;
  const fname = () => 'christmas-card' + (cardTo() ? '-for-' + cardTo().toLowerCase().replace(/[^a-z0-9]+/g, '-') : '') + '.png';
  $('csave').onclick = async () => { await drawCard(); const b = await blob(); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = fname(); a.click(); $('cstatus').textContent = 'Saved. You can send the picture from your photos or downloads.'; };
  $('cshare').onclick = async () => {
    await drawCard(); const b = await blob(), file = new File([b], fname(), { type: 'image/png' });
    const to = cardTo(), from = cardFrom();
    const text = `${to ? 'For ' + to + ': ' : ''}a Christmas card from ${from || 'me'} 🎄 Come sit by the fire:`;
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], text: text + ' ' + site }); $('cstatus').textContent = 'Shared!'; return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    // No share sheet here (most computers): save the picture and offer the usual places to send it.
    const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = fname(); a.click();
    const t = encodeURIComponent(text), u = encodeURIComponent(site), tu = encodeURIComponent(text + ' ' + site);
    $('sWa').href = 'https://wa.me/?text=' + tu; $('sX').href = 'https://x.com/intent/post?text=' + t + '&url=' + u;
    $('sSc').href = 'https://www.snapchat.com/scan?attachmentUrl=' + u; $('sFb').href = 'https://www.facebook.com/sharer/sharer.php?u=' + u; $('sTg').href = 'https://t.me/share/url?url=' + u + '&text=' + t;
    $('sMail').href = 'mailto:?subject=' + encodeURIComponent('A Christmas card for you') + '&body=' + tu;
    $('shareopts').hidden = false; $('cstatus').textContent = '';
  };
  $('sCopy').onclick = async () => { try { await navigator.clipboard.writeText(site); $('sCopy').textContent = 'Link copied'; } catch (e) { $('sCopy').textContent = site; } setTimeout(() => { $('sCopy').textContent = 'Copy link'; }, 2500); };

}

/* ---------- host stats ---------- */
async function loadStats() {
  $('astats').hidden = !adminKey; if (!adminKey || DEMO) return;
  try { const { data, error } = await sb.rpc('cove_stats', { k: adminKey }); if (error || !data) throw error;
    const t = [['visitors', 'people have visited'], ['today', 'visited today'], ['week', 'this week'], ['notes', 'notes pinned'], ['memories', 'photos shared'], ['guests', 'guestbook signatures'], ['countries', 'countries'], ['wishes', 'wishes in the jar'], ['games', 'games played'], ['songs', 'songs added'], ['hearts', 'hearts given']];
    $('atiles').innerHTML = t.map(([k, l]) => `<div class="tile"><b>${Number(data[k]) || 0}</b><span>${l}</span></div>`).join('');
    const days = []; for (let i = 13; i >= 0; i--) { const d = new Date(Date.now() - i * 864e5); days.push(d.toISOString().slice(0, 10)); }
    const map = {}; (data.daily || []).forEach(r => { map[String(r.day).slice(0, 10)] = r.n; });
    const mx = Math.max(1, ...days.map(d => map[d] || 0));
    $('abars').innerHTML = days.map(d => { const n = map[d] || 0; return `<div class="bar" title="${d}: ${n}"><i style="height:${Math.round(n / mx * 100)}%"></i><b>${n || ''}</b><span>${new Date(d + 'T12:00:00').toLocaleDateString(undefined, { day: 'numeric' })}</span></div>`; }).join('');
  } catch (e) { $('atiles').innerHTML = '<div class="note">Stats need the latest Supabase upgrade.</div>'; }
}

/* ---------- daily gratitude prompt ---------- */
{
  const PROMPTS = [
    ['Who made you laugh the hardest this year?', 'people'], ['What\'s something you can do now that you couldn\'t a year ago?', 'growth'],
    ['Which moment from this year would you replay if you could?', 'moments'], ['What small thing made your day better this year?', 'little'],
    ['Who showed up for you when it mattered?', 'people'], ['What fear did you face this year?', 'growth'], ['What was the best meal you had this year?', 'little'],
    ['Where were you happiest this year?', 'moments'], ['Who taught you something important this year?', 'people'], ['What habit are you proud of building?', 'growth'],
    ['What song carried you through this year?', 'little'], ['What\'s a win you never told anyone about?', 'moments'], ['Who deserves a thank-you they haven\'t heard yet?', 'people'],
    ['What did you let go of this year?', 'growth'], ['What made you feel at home this year?', 'little'], ['What\'s a surprise that turned out well?', 'moments'],
    ['Which friend do you want to celebrate right now?', 'people'], ['What did a hard day teach you?', 'growth'], ['What\'s a simple pleasure you rediscovered?', 'little'],
    ['What was the most peaceful moment of your year?', 'moments'], ['Who made this year lighter for you?', 'people'], ['How are you kinder to yourself now?', 'growth'],
    ['What made you smile this morning?', 'little'], ['What adventure are you glad you said yes to?', 'moments'], ['Which family member are you grateful for and why?', 'people'],
    ['What risk paid off this year?', 'growth'], ['What\'s a cosy thing you\'re thankful for?', 'little'], ['What moment made you proud of someone else?', 'moments'],
    ['Who believed in you this year?', 'people'], ['What are you better at saying no to?', 'growth'], ['What\'s the best gift you got this year, big or small?', 'little']
  ];
  const now = new Date(), doy = Math.floor((now - new Date(now.getFullYear(), 0, 0)) / 864e5);
  const [q, c] = PROMPTS[doy % PROMPTS.length];
  $('promptText').textContent = q;
  $('promptUse').onclick = () => {
    const b = $('gcats').querySelector(`[data-c="${c}"]`); if (b) b.click();
    const t = $('gtext'); if (!t.value.trim()) t.value = q.replace(/\?$/, '') + ': ';
    t.focus(); t.setSelectionRange(t.value.length, t.value.length);
  };
}

/* ---------- pop-up panels ---------- */
const openPop = id => { const p = $(id); p.hidden = false; document.body.classList.add('popped'); const f = p.querySelector('input,button:not([data-close])'); if (f) f.focus(); };
const closePop = p => { p.hidden = true; if (!document.querySelector('.pop:not([hidden])')) document.body.classList.remove('popped'); };
document.querySelectorAll('.pop').forEach(p => { p.addEventListener('click', e => { if (e.target === p || e.target.closest('[data-close]')) closePop(p); }); });
addEventListener('keydown', e => { if (e.key === 'Escape') document.querySelectorAll('.pop:not([hidden])').forEach(closePop); });

/* ---------- lanterns ---------- */
{
  const LC = { amber: ['#ffcf73', '#ff8a2a'], rose: ['#ffc2cf', '#ff5f7e'], mint: ['#c9ffe4', '#3fd08f'], sky: ['#d6e8ff', '#5d9cff'] };
  let lcolor = 'amber', lanterns = [], shown = new Set();
  const layer = $('lanterns');
  $('lname').value = savedName;
  $('lcolor').onclick = e => { const b = e.target.closest('[data-c]'); if (!b) return; lcolor = b.dataset.c; $('lcolor').querySelectorAll('.chip').forEach(x => x.setAttribute('aria-pressed', x === b)); };
  $('lanternOpen').onclick = () => { $('lname').value = store.get('cove-name', '') || $('lname').value; $('lstatus').textContent = ''; openPop('lanternPop'); };
  const firePt = () => { const sc = window.coveScene; return sc && sc.project ? sc.project(0, 1.6, 0) : { x: layer.clientWidth * 0.7, y: layer.clientHeight * 0.5 }; };
  // Lanterns fly in fixed "slots": evenly spaced lanes across the sky, and in each lane a few lanterns spaced
  // evenly in time, so they never bunch up or cover each other. Neighbouring lanes are offset in height too.
  const ROWS = 3, DUR = 66000, slots = [];
  let lanes = 0;
  const laneCount = () => Math.max(3, Math.min(10, Math.floor(layer.clientWidth / 120)));
  const order = () => { // fill slots spread out: first one per lane in a scattered lane order, then the next row, etc.
    const L = lanes, perm = [...Array(L).keys()].sort((p, q) => ((p * 0.618034) % 1) - ((q * 0.618034) % 1)), out = [];
    for (let r = 0; r < ROWS; r++) perm.forEach(l => out.push(r * L + l));
    return out;
  };
  let fillOrder = [];
  const relayout = () => {
    const L = laneCount(); if (L === lanes) return;
    const live = slots.filter(Boolean); lanes = L; slots.length = 0; slots.length = L * ROWS; fillOrder = order();
    live.slice(-L * ROWS).forEach((o, i) => { o.slot = fillOrder[i]; slots[o.slot] = o; });
    live.slice(0, Math.max(0, live.length - L * ROWS)).forEach(o => o.el.remove());
  };
  const slotPos = (slot, now, w, h) => {
    const lane = slot % lanes, row = Math.floor(slot / lanes);
    const phase = (row + ((lane * 0.618034) % 1)) / ROWS, k = ((now / DUR) + phase) % 1;
    const lw = w * 0.88 / lanes, x = w * 0.06 + lw * (lane + 0.5) + Math.sin(now / 3200 + slot) * Math.min(18, lw * 0.18);
    return { k, x, y: h * 0.97 - (h * 0.97 + 90) * Math.pow(k, 0.85) };
  };
  const add = (l, fresh) => {
    if (shown.has(l.id)) return; shown.add(l.id);
    if (!lanes) relayout();
    const el = document.createElement('div'), [a, b] = LC[l.color] || LC.amber;
    el.className = 'lan'; el.style.setProperty('--a', a); el.style.setProperty('--b', b);
    el.innerHTML = `<i></i><span>${esc(l.name)}${l.wish ? `<em>${esc(l.wish)}</em>` : ''}</span>`;
    layer.appendChild(el);
    // take a free slot in spread-out order; if the sky is full, the oldest lantern gives up its slot
    let slot = fillOrder.find(s => !slots[s]);
    if (slot === undefined) { const old = slots.filter(Boolean).sort((p, q) => p.at - q.at)[0]; slot = old.slot; old.el.remove(); }
    const me = { el, slot, at: performance.now() }; slots[slot] = me;
    let first = fresh ? { t0: performance.now(), from: firePt() } : null, waiting = false;
    const step = now => {
      if (!el.isConnected) { if (slots[me.slot] === me) slots[me.slot] = null; return; }
      requestAnimationFrame(step);
      if (current !== 'home' || document.hidden) return;
      const w = layer.clientWidth, h = layer.clientHeight, p = slotPos(me.slot, now, w, h);
      let x, y, k;
      if (first) { // a new lantern rises from the fire, drifting towards its own lane
        k = (now - first.t0) / DUR;
        if (k >= 1) { first = null; waiting = true; el.style.opacity = 0; return; }
        x = first.from.x + (p.x - first.from.x) * Math.min(1, k * 2.2); y = first.from.y - (first.from.y + 90) * Math.pow(k, 0.85);
      } else {
        if (waiting) { if (p.k > 0.03) { el.style.opacity = 0; return; } waiting = false; }
        ({ x, y, k } = p);
      }
      const sc = 1 - k * 0.5, op = Math.min(1, k * 10) * (k > 0.82 ? (1 - k) / 0.18 : 1);
      el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) scale(${sc.toFixed(3)})`; el.style.opacity = op.toFixed(3);
    };
    requestAnimationFrame(step);
  };
  addEventListener('resize', () => { if (lanes) relayout(); });
  const load = async () => {
    try { lanterns = await db.list('lanterns', 'id,name,wish,color,created_at', 'created_at'); lanterns.slice(0, 30).reverse().forEach(l => add(l, false)); } catch (e) {}
  };
  load();
  if (sb && sb.channel) sb.channel('cove-lanterns').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'lanterns' }, p => add(p.new, true)).subscribe();
  $('lform').onsubmit = async e => {
    e.preventDefault();
    const name = $('lname').value.trim(), wish = $('lwish').value.trim();
    if (!name) { $('lstatus').textContent = 'Add your name first.'; $('lname').focus(); return; }
    store.set('cove-name', name); nameFields.forEach(f => { $(f).value = name; });
    $('lsend').disabled = true; $('lstatus').textContent = 'Lighting…';
    try {
      const row = await db.add('lanterns', { name, wish, color: lcolor, owner_token: token }); mine.add(row.id); saveMine();
      add({ id: row.id, name, wish, color: lcolor }, true);
      dispatchEvent(new CustomEvent('cove:lantern', { detail: { name } }));
      $('lwish').value = ''; closePop($('lanternPop'));
      if (location.hash.replace(/^#\/?/, '') !== '') location.hash = '#/';
    } catch (err) { $('lstatus').textContent = 'The lantern didn\'t take. Try again in a moment.'; }
    $('lsend').disabled = false;
  };
}

/* ---------- roast a marshmallow ---------- */
{
  const cv = $('mcv'), x = cv.getContext('2d'), W = cv.width, H = cv.height;
  let toast = 0, side = 0, holding = false, fireOn = false, done = false, pos = 0, last = 0, running = false, flame = 0;
  const reset = () => { toast = 0; side = 0; holding = false; fireOn = false; done = false; pos = 0; flame = 0; $('mtext').textContent = 'Golden brown is perfect.'; $('meat').textContent = 'Eat it'; };
  const col = t => { // white → golden → brown → black
    const stops = [[0, [250, 246, 238]], [0.45, [242, 205, 128]], [0.65, [214, 150, 66]], [0.82, [140, 82, 36]], [1, [36, 24, 18]]];
    for (let i = 1; i < stops.length; i++) if (t <= stops[i][0]) { const [a, ca] = stops[i - 1], [b, cb] = stops[i], k = (t - a) / (b - a); return `rgb(${ca.map((v, j) => Math.round(v + (cb[j] - v) * k)).join(',')})`; }
    return 'rgb(36,24,18)';
  };
  const draw = now => {
    const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#0a1220'); g.addColorStop(1, '#1d1420'); x.fillStyle = g; x.fillRect(0, 0, W, H);
    // fire
    const fx = W * 0.5, fy = H - 20;
    const rg = x.createRadialGradient(fx, fy - 40, 10, fx, fy - 40, 220); rg.addColorStop(0, 'rgba(255,140,50,.45)'); rg.addColorStop(1, 'rgba(255,90,20,0)'); x.fillStyle = rg; x.fillRect(0, 0, W, H);
    for (let i = 0; i < 7; i++) { const t = now / 180 + i * 1.7, h = 110 + Math.sin(t) * 22 + i % 3 * 18, w = 30 + (i % 3) * 8, ox = (i - 3) * 22 + Math.sin(t * 1.3) * 6;
      const fg = x.createLinearGradient(0, fy, 0, fy - h); fg.addColorStop(0, 'rgba(255,220,120,.95)'); fg.addColorStop(0.4, 'rgba(255,130,40,.8)'); fg.addColorStop(1, 'rgba(255,60,10,0)');
      x.fillStyle = fg; x.beginPath(); x.moveTo(fx + ox - w, fy); x.quadraticCurveTo(fx + ox - w * 0.6, fy - h * 0.6, fx + ox + Math.sin(t) * 8, fy - h); x.quadraticCurveTo(fx + ox + w * 0.6, fy - h * 0.6, fx + ox + w, fy); x.fill(); }
    x.fillStyle = '#2a1a12'; x.fillRect(fx - 120, fy - 6, 240, 14);
    // stick + marshmallow
    const my = 120 + pos * 110, mx = W * 0.5;
    x.strokeStyle = '#8a5a32'; x.lineWidth = 7; x.lineCap = 'round'; x.beginPath(); x.moveTo(W + 10, my - 90); x.lineTo(mx + 20, my); x.stroke();
    const tTop = Math.min(1, toast * (1 + side * 0.08)), tBot = Math.min(1, toast * (1.2 - side * 0.08));
    const mg = x.createLinearGradient(0, my - 34, 0, my + 34); mg.addColorStop(0, col(tTop)); mg.addColorStop(1, col(tBot));
    x.fillStyle = mg; x.beginPath(); x.roundRect(mx - 34, my - 34, 68, 68, 18); x.fill();
    x.fillStyle = 'rgba(255,255,255,.25)'; x.beginPath(); x.ellipse(mx - 12, my - 18, 12, 6, -0.4, 0, 6.283); x.fill();
    if (fireOn) { flame = Math.min(1, flame + 0.05); for (let i = 0; i < 4; i++) { const t = now / 120 + i; const h = 50 + Math.sin(t) * 12; x.fillStyle = `rgba(255,${120 + i * 30},40,${0.7 * flame})`; x.beginPath(); x.ellipse(mx + (i - 1.5) * 14, my - 40 - h / 3, 10, h / 2, 0, 0, 6.283); x.fill(); } }
    // meter
    x.fillStyle = 'rgba(255,255,255,.12)'; x.fillRect(24, 24, 18, H - 48);
    const zoneT = 24 + (H - 48) * (1 - 0.72), zoneB = 24 + (H - 48) * (1 - 0.56); x.fillStyle = 'rgba(255,196,107,.35)'; x.fillRect(24, zoneT, 18, zoneB - zoneT);
    x.fillStyle = col(toast); const mh = (H - 48) * Math.min(1, toast); x.fillRect(24, H - 24 - mh, 18, mh);
  };
  const loop = now => {
    if (!running) return; requestAnimationFrame(loop);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    pos += ((holding && !done ? 1 : 0) - pos) * Math.min(1, dt * 6);
    if (!done) { toast += dt * (0.02 + pos * pos * 0.28); side = Math.sin(now / 900);
      if (toast > 0.93 && pos > 0.6) fireOn = true;
      if (fireOn) toast = Math.min(1, toast + dt * 0.5);
      if (fireOn && !done) $('mtext').textContent = 'It\'s on fire! Let go and blow it out, or eat it anyway.'; }
    draw(now);
  };
  const verdict = () => {
    done = true; holding = false; use('mallow');
    const t = toast, score = fireOn ? 5 : Math.max(0, Math.round(100 - Math.abs(t - 0.64) * 260));
    const best = store.get('cove-mallow-best', 0); if (score > best) store.set('cove-mallow-best', score);
    const msg = fireOn ? 'Charcoal. Crunchy, at least.' : t < 0.25 ? 'Barely warm. Basically raw!' : t < 0.5 ? 'Lightly toasted. Not bad.' : t <= 0.75 ? 'Golden brown. Perfection.' : 'A bit burnt, but still gooey inside.';
    $('mtext').textContent = `${msg} ${score} points${score > best ? '. A new best!' : best ? ' (best ' + best + ').' : '.'}`;
    $('meat').textContent = 'Roast another';
  };
  $('mallowOpen').onclick = () => { reset(); openPop('mallowPop'); running = true; last = performance.now(); requestAnimationFrame(loop); };
  $('mallowPop').addEventListener('click', e => { if (e.target === $('mallowPop') || e.target.closest('[data-close]')) running = false; });
  const down = e => { if (e) e.preventDefault(); if (!done) holding = true; }, up = () => { holding = false; if (fireOn && !done) { fireOn = false; flame = 0; $('mtext').textContent = 'Phew, blown out. It\'s pretty dark now.'; toast = Math.max(toast, 0.9); } };
  [$('mhold'), cv].forEach(el => { el.addEventListener('pointerdown', down); el.addEventListener('pointerup', up); el.addEventListener('pointerleave', up); el.addEventListener('pointercancel', up); });
  addEventListener('keydown', e => { if ($('mallowPop').hidden) return; if (e.code === 'Space' && !e.repeat) { down(e); } });
  addEventListener('keyup', e => { if ($('mallowPop').hidden) return; if (e.code === 'Space') up(); });
  $('meat').onclick = () => { if (done) { reset(); } else verdict(); };
}

/* ---------- support ---------- */
$('supportOpen').onclick = () => openPop('supportPop');
$('acctCopy').onclick = async () => {
  const n = $('acctNo').textContent.trim();
  try { await navigator.clipboard.writeText(n); $('acctCopy').textContent = 'Copied'; }
  catch (e) { const r = document.createRange(); r.selectNodeContents($('acctNo')); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); $('acctCopy').textContent = 'Selected'; }
  setTimeout(() => { $('acctCopy').textContent = 'Copy'; }, 2000);
};
$('ldate').textContent = new Date().toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
$('letterLantern').onclick = () => { location.hash = '#/'; setTimeout(() => $('lanternOpen').click(), 300); };
/* ---------- pick up new versions of the site without a manual refresh ---------- */
{
  const BUILD = '20';
  const check = async () => {
    try { const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' }); const { v } = await r.json();
      if (v && v !== BUILD && !playing && sessionStorage.getItem('cove-reloaded') !== v) { sessionStorage.setItem('cove-reloaded', v); location.reload(); } } catch (e) {}
  };
  check(); document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
}
/* ---------- your name by the fire ---------- */
{
  const show = () => { const n = store.get('cove-name', ''); $('meName').textContent = n ? n : 'Add your name'; $('meBtn').setAttribute('aria-label', n ? 'Change your name, currently ' + n : 'Add your name'); };
  const ask = () => { $('nname').value = store.get('cove-name', ''); $('nstatus').textContent = ''; $('nameH').textContent = store.get('cove-name', '') ? 'Change your name' : 'Welcome to the Cove 🔥'; openPop('namePop'); };
  window.coveName = v => { store.set('cove-name', v); nameFields.forEach(f => { $(f).value = v; }); $('gname').dispatchEvent(new Event('change')); show(); };
  $('meBtn').onclick = ask;
  $('nform').onsubmit = e => {
    e.preventDefault(); const v = $('nname').value.trim();
    if (!v) { $('nstatus').textContent = 'Type a name first.'; return; }
    if (BAD.test(v)) { $('nstatus').textContent = KIND; return; }
    store.set('cove-name', v); nameFields.forEach(f => { $(f).value = v; });
    $('gname').dispatchEvent(new Event('change'));   // updates your seat by the fire for everyone
    closePop($('namePop')); show(); toast('Welcome, ' + v + '! Your seat by the fire is ready.');
  };
  nameFields.forEach(f => $(f).addEventListener('change', show));
  show();
  if (!store.get('cove-name', '') && !store.get('cove-asked', false)) { setTimeout(() => { if (!window.pipHere && !store.get('cove-name', '') && document.querySelector('.pop:not([hidden])') === null) { store.set('cove-asked', true); ask(); } }, 6000); }   // Pip asks for a name in person; this is the fallback
}
$('areset').onclick = async () => {
  const b = $('areset'); if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Reset to zero? Tap again'; return; }
  delete b.dataset.sure; b.textContent = 'Reset visitor count';
  try { const { data, error } = await sb.rpc('admin_reset_visitors', { k: adminKey }); if (error || !data) throw error; store.set('cove-ping', ''); $('aresetNote').textContent = 'Visitor count reset.'; loadStats(); }
  catch (e) { $('aresetNote').textContent = 'Couldn\'t reset. Run the latest Supabase file first.'; }
};
$('page-games').addEventListener('click', e => { if (e.target.closest('button,canvas') && !e.target.closest('#lbtabs')) use('games'); });
$('page-card').addEventListener('click', e => { if (e.target.closest('#cshare,#csave,#sWa,#sIg,#sSc,#sX,#sFb,#sTg,#sMail')) use('card'); });
// Once per device: recognise what someone already did before Pip arrived.
if (!store.get('cove-used-seeded', false)) (async () => {
  if (myWishes().length) use('wishes'); if (store.get('cove-mallow-best', 0)) use('mallow'); if (store.get('cove-mem-best', 0)) use('games'); if (voted.size) use('music');
  const ids = [...mine].filter(Boolean).slice(-100);
  if (!DEMO && ids.length) for (const t of ['posts', 'memories', 'visits', 'lanterns']) { const { data, error } = await sb.from(t).select('id').in('id', ids).limit(1); if (error) return; if (data.length) usedBy(t); }
  store.set('cove-used-seeded', true);
})().catch(() => {});
/* ---------- what Pip may do on the site ---------- */
window.cove = {
  store, BAD, KIND, DEMO, used, setName: v => window.coveName(v),
  page: () => current, go: p => { location.hash = p === 'home' ? '#/' : '#/' + p; },
  notes: async () => { posts = await db.list('posts', 'id,name,cat,text,hearts,created_at,reactions', 'created_at'); return posts; },
  isMine: id => mine.has(id),
  pin: async (name, text, c) => { const row = await db.add('posts', { name, cat: c, text, owner_token: token }); mine.add(row.id); saveMine(); loadWall(); return row; },
  carol: () => { const i = Math.floor(Math.random() * CAROLS.length); playAt(CAROLS, i); return CAROLS[i].t; },
  playing: () => playing
};
loadSongs();
route();
}
