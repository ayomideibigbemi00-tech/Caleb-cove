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
const nameFields = ['gname', 'mname', 'sname', 'vname'];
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
const db = {
  async list(t, cols, order) {
    if (DEMO) return order === 'score' ? local.list(t).sort((a, b) => b.score - a.score) : local.list(t);
    const { data, error } = await sb.from(t).select(cols).order(order, { ascending: false }).limit(300);
    if (error) throw error; return data;
  },
  async add(t, row) {
    if (DEMO) return local.add(t, row);
    const { data, error } = await sb.from(t).insert(row).select('id').single();
    if (error) throw error; return data;
  },
  async heart(t, id, delta) {
    if (DEMO) return local.patch(t, id, r => { r.hearts = Math.max(0, (r.hearts || 0) + delta); });
    const { error } = await sb.rpc(t === 'posts' ? 'heart_post' : 'heart_memory', { p: id, delta }); if (error) throw error;
  },
  async remove(t, id) {
    if (DEMO) return local.del(t, id);
    if (adminKey && !mine.has(id)) { const { data, error } = await sb.rpc('admin_remove', { kind: t, p: id, k: adminKey }); if (error || !data) throw error || new Error('denied'); return; }
    const fn = { posts: 'remove_post', songs: 'remove_song', memories: 'remove_memory', visits: 'remove_visit' }[t];
    const { error } = await sb.rpc(fn, { p: id, token }); if (error) throw error;
  },
  async upload(blob) {
    const path = 'm/' + uuid() + '.jpg';
    if (DEMO) return { path, url: URL.createObjectURL(blob) };
    const { error } = await sb.storage.from('memories').upload(path, blob, { contentType: 'image/jpeg', upsert: false });
    if (error) throw error; return { path };
  },
  photoUrl(row) { return DEMO ? row.url : sb.storage.from('memories').getPublicUrl(row.path).data.publicUrl; }
};
const demoNote = 'Preview mode: saved on this device only until the shared database is connected.';

/* ---------- router ---------- */
const PAGES = ['home', 'wall', 'memories', 'guestbook', 'games', 'music', 'admin'];
let current = null;
function route() {
  const r = (location.hash.replace(/^#\/?/, '') || 'home').split(/[/?]/)[0];
  const page = PAGES.includes(r) ? r : 'home';
  if (page === current) return;
  current = page;
  PAGES.forEach(p => { $('page-' + p).hidden = p !== page; });
  document.querySelectorAll('[data-r]').forEach(a => a.classList.toggle('on', a.dataset.r === page));
  window.scrollTo(0, 0);
  navState();
  const sc = window.coveScene; if (sc) page === 'home' ? sc.resume() : sc.pause();
  if (page === 'wall') loadWall();
  if (page === 'memories') loadMemories();
  if (page === 'games') { loadScores(); requestAnimationFrame(sizeGame); }
  if (page === 'music') loadSongs();
  if (page === 'guestbook') loadVisits();
  if (page === 'admin') adminPage();
  document.title = page === 'home' ? "Caleb's Cove" : ({ wall: 'Gratitude wall', memories: 'Memories', guestbook: 'Guestbook', games: 'Games', music: 'Music', admin: 'Moderation' }[page] + " · Caleb's Cove");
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
  try { posts = await db.list('posts', 'id,name,cat,text,hearts,created_at', 'created_at'); renderWall(); }
  catch (e) { if (!posts.length) $('wall').innerHTML = '<div class="empty">Couldn\'t reach the board right now. It will try again shortly.</div>'; }
  if (current === 'wall' && !DEMO) wallTimer = setTimeout(loadWall, 20000);
}
function renderWall() {
  $('ncount').textContent = posts.length;
  const list = posts.filter(p => filt === 'all' || p.cat === filt);
  if (!list.length) { $('wall').innerHTML = `<div class="empty">${posts.length ? 'No notes in this one yet.' : 'The board is empty. Be the first to pin a note.'}</div>`; return; }
  $('wall').innerHTML = list.map(p => {
    const c = catOf(p.cat), r = (hashNum(p.id) * 6 - 3).toFixed(2), on = hearted.has(p.id);
    return `<article class="pn" style="background:${c[2]};--r:${r}deg;--pin:${c[3]}"><div class="k">${c[1]}</div><p>${esc(p.text)}</p>
      <footer><span><b class="by">— ${esc(p.name)}</b> · ${when(p.created_at)}</span>
      <button class="heart" data-h="${esc(p.id)}" aria-pressed="${on}" aria-label="Heart this note">${heartSvg}${p.hearts || ''}</button>
      ${canDel(p.id) ? `<button class="del" data-d="${esc(p.id)}">Remove</button>` : ''}</footer></article>`;
  }).join('');
}
$('wall').onclick = async e => {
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
  try { memories = await db.list('memories', 'id,name,caption,path,hearts,created_at', 'created_at'); renderMemories(); }
  catch (e) { if (!memories.length) $('gallery').innerHTML = '<div class="empty">Couldn\'t reach the album right now.</div>'; }
}
function renderMemories() {
  $('mcount').textContent = memories.length;
  if (!memories.length) { $('gallery').innerHTML = '<div class="empty">No memories yet. Share the first one.</div>'; return; }
  $('gallery').innerHTML = memories.map(m => {
    const r = (hashNum(m.id) * 4 - 2).toFixed(2), on = hearted.has(m.id), url = db.photoUrl(m);
    return `<figure class="pol" style="--r:${r}deg;margin:0 0 26px"><img src="${esc(url)}" alt="${esc(m.caption || 'A memory from ' + m.name)}" loading="lazy">
      ${m.caption ? `<p>${esc(m.caption)}</p>` : ''}
      <footer><span><b class="by">${esc(m.name)}</b> · ${when(m.created_at)}</span>
      <button class="heart" data-mh="${esc(m.id)}" aria-pressed="${on}" aria-label="Heart this memory">${heartSvg}${m.hearts || ''}</button>
      ${canDel(m.id) ? `<button class="del" data-md="${esc(m.id)}">Remove</button>` : ''}</footer></figure>`;
  }).join('');
}
$('gallery').onclick = async e => {
  const h = e.target.closest('[data-mh]'), d = e.target.closest('[data-md]');
  if (h) { const id = h.dataset.mh, m = memories.find(x => x.id === id); if (!m) return; const delta = hearted.has(id) ? -1 : 1; h.disabled = true;
    try { await db.heart('memories', id, delta); delta > 0 ? hearted.add(id) : hearted.delete(id); saveHearted(); m.hearts = Math.max(0, (m.hearts || 0) + delta); renderMemories(); } catch (err) { h.disabled = false; } }
  if (d) { if (!d.dataset.sure) { d.dataset.sure = 1; d.textContent = 'Remove for good?'; return; }
    try { await db.remove('memories', d.dataset.md); mine.delete(d.dataset.md); saveMine(); memories = memories.filter(m => m.id !== d.dataset.md); renderMemories(); } catch (err) {} }
};
async function shrink(file) {
  const bmp = await createImageBitmap(file).catch(() => null);
  let img = bmp;
  if (!img) { img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); }); }
  const w = img.width, h = img.height, k = Math.min(1, 1600 / Math.max(w, h));
  const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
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
      onStateChange: e => { if (e.data === YT.PlayerState.ENDED) next(); else if (e.data === YT.PlayerState.PLAYING) setPlaying(true); else if (e.data === YT.PlayerState.PAUSED) setPlaying(false); },
      onError: () => { $('dSub').textContent = 'That video can\'t play here, skipping…'; setTimeout(next, 900); }
    }
  });
};
{ const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; document.head.appendChild(s); }

function setPlaying(v) {
  playing = v; $('dIcon').innerHTML = v ? PAUSE : PLAY; $('dPlay').setAttribute('aria-label', v ? 'Pause' : 'Play');
  document.querySelectorAll('.hit').forEach(b => { const on = b.dataset.list === queue.name && +b.dataset.i === qi; b.classList.toggle('on', on); b.querySelector('.pl').innerHTML = '<svg viewBox="0 0 24 24">' + (on && v ? PAUSE : PLAY) + '</svg>'; });
}
HITS.name = 'hits'; CAROLS.name = 'carols';
function playAt(list, i) {
  queue = list; qi = (i + list.length) % list.length; const s = list[qi];
  $('dTitle').textContent = s.t; $('dSub').textContent = s.a;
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
function next() { if (qi < 0) return playAt(HITS, 0); playAt(queue, qi + 1); }
function prev() { if (qi < 0) return playAt(HITS, 0); const t = cur().yt ? (ytReady ? ytPlayer.getCurrentTime() : 0) : audio.currentTime; if (t > 4) { cur().yt ? ytPlayer.seekTo(0, true) : (audio.currentTime = 0); } else playAt(queue, qi - 1); }
audio.onplay = () => setPlaying(true); audio.onpause = () => { if (!cur()?.yt) setPlaying(false); }; audio.onended = next;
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
async function loadSongs() {
  try { songs = await db.list('songs', 'id,name,title,artist,link,created_at', 'created_at'); renderSongs(); }
  catch (e) { if (!songs.length) $('plist').innerHTML = '<li><div>Couldn\'t reach the playlist right now.</div></li>'; }
}
function renderSongs() {
  extraSongs = songs.filter(s => ytId(s.link)).map(s => ({ t: s.title, a: s.artist || s.name, yt: ytId(s.link) })); extraSongs.name = 'extra';
  if (!songs.length) { $('plist').innerHTML = '<li><div>No songs yet. What\'s the one you play every December?</div></li>'; return; }
  let k = 0;
  $('plist').innerHTML = songs.map(s => {
    const id = ytId(s.link), link = /^https:\/\//i.test(s.link || '') ? s.link : '';
    const btn = id ? `<button class="btn ghost" data-xi="${k++}">Play</button>` : link ? `<a href="${esc(link)}" target="_blank" rel="noopener">Listen</a>` : '';
    return `<li><div><b>${esc(s.title)}</b><small>${esc(s.artist || '')}${s.artist ? ' · ' : ''}added by ${esc(s.name)}</small></div>${btn}${canDel(s.id) ? `<button class="del" data-pd="${esc(s.id)}">Remove</button>` : ''}</li>`;
  }).join('');
}
$('plist').onclick = async e => {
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
let scores = [];
async function loadScores() {
  try { const rows = await db.list('scores', 'id,name,score,created_at', 'score'); const seen = new Set(); scores = rows.filter(r => { const k = r.name.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }); renderBoard(); } catch (e) {}
}
function renderBoard() {
  const top = scores.slice(0, 5);
  $('board').innerHTML = top.length ? top.map((s, i) => `<li><span>${i + 1}. ${esc(s.name)}</span><span>${Number(s.score) || 0}${adminKey && s.id ? ` <button class="del" data-sd="${esc(s.id)}">Remove</button>` : ''}</span></li>`).join('') : '<li><span>No scores yet. Set the first one.</span><span></span></li>';
}
async function saveScore(v) {
  const name = store.get('cove-name', ''); if (!name || v <= 0) return;
  try { await db.add('scores', { name, score: v }); await loadScores(); } catch (e) {}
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

route();
}
