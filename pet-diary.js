// Customer Pet Diary page: one pet's published diary, newest first (Europe/London times).
// Everything comes from the authenticated API; photos are fetched with the session cookie.
(function () {
  const R = window.PetDiaryRender, { esc, I, F, possessive } = R;
  const API = ['localhost', '127.0.0.1'].includes(location.hostname) ? 'http://127.0.0.1:8787' : 'https://api.palmerspetcare.co.uk';
  const $ = (s, r) => (r || document).querySelector(s);
  document.querySelectorAll('[data-icon]').forEach((n) => { n.innerHTML = I[n.dataset.icon] || ''; });
  async function api(path) {
    const res = await fetch(API + path, { credentials: 'include' });
    let body = null; try { body = await res.json(); } catch (e) { /* none */ }
    if (!res.ok) { const err = new Error((body && body.error) || 'Something went wrong.'); err.status = res.status; throw err; }
    return body;
  }
  const feedEl = $('[data-feed]'), moreEl = $('[data-more]'), endEl = $('[data-end]');
  const petId = new URLSearchParams(location.search).get('pet');
  const state = { pet: null, entries: [], cursor: null, loading: false, totals: null, view: 'gallery' };
  try { const v = localStorage.getItem('ppc-diary-view'); if (v === 'timeline' || v === 'gallery') state.view = v; } catch (e) { /* storage blocked */ }

  const toLogin = () => { location.href = 'login.html?next=' + encodeURIComponent('pet-diary.html' + (petId ? '?pet=' + petId : '')); };
  function fail(msg) { feedEl.setAttribute('aria-busy', 'false'); feedEl.innerHTML = `<p class="pd-status" role="alert">${esc(msg)}</p>`; moreEl.hidden = true; }

  function setView(v) {
    state.view = v;
    document.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === v)));
    try { localStorage.setItem('ppc-diary-view', v); } catch (e) { /* ignore */ }
    render();
  }
  function render() {
    feedEl.setAttribute('aria-busy', 'false');
    if (!state.entries.length) { feedEl.innerHTML = R.empty(state.pet ? state.pet.name : ''); moreEl.hidden = true; endEl.hidden = true; return; }
    feedEl.innerHTML = state.view === 'timeline' ? R.timeline(state.entries, { api: API }) : R.gallery(state.entries, { api: API });
    moreEl.hidden = !state.cursor; endEl.hidden = !!state.cursor || state.entries.length < 4;
  }
  function hero() {
    const p = state.pet, name = p.name || 'Your pet';
    $('[data-pet-title]').textContent = possessive(name) + ' Pet Diary';
    document.title = possessive(name) + ' Pet Diary | Palmer’s Pet Care';
    $('[data-back]').href = 'account.html?pet=' + encodeURIComponent(p.id);
    const photos = state.entries.flatMap((e) => e.photos);
    const heroUrl = photos[0] ? API + photos[0].url : p.profilePhotoUrl ? API + p.profilePhotoUrl : null;
    if (heroUrl) { const h = $('[data-hero-photo]'); h.style.backgroundImage = `url("${heroUrl}")`; h.hidden = false; $('[data-hero-art]').hidden = true; }
    const pol = photos.slice(1, 3);
    $('[data-polaroids]').innerHTML = pol.map((ph, i) => `<figure class="pd-polaroid"><span class="pd-pin">${I.pin}</span><img src="${esc(API + ph.thumbUrl)}" alt="" loading="eager" decoding="async">${i === pol.length - 1 ? `<span class="pd-tiny-heart">${I.heart}</span>` : ''}</figure>`).join('');
  }
  async function loadMore() {
    if (state.loading || (!state.cursor && state.entries.length)) return;
    state.loading = true; moreEl.querySelector('button').disabled = true;
    try {
      const r = await api(`/pets/${encodeURIComponent(petId)}/diary-feed?limit=12${state.cursor ? '&cursor=' + encodeURIComponent(state.cursor) : ''}`);
      const first = !state.pet; state.pet = r.pet; state.totals = r.totals;
      const seen = new Set(state.entries.map((e) => e.id));
      state.entries.push(...r.entries.filter((e) => !seen.has(e.id)));
      state.cursor = r.nextCursor;
      if (first) hero();
      render();
    } catch (err) {
      if (err.status === 401) return toLogin();
      if (!state.entries.length) fail(err.status === 404 ? 'We couldn’t find that Pet Diary on your account.' : 'The diary could not load just now. Please refresh to try again.');
    } finally { state.loading = false; moreEl.querySelector('button').disabled = false; }
  }

  // ---------- photo viewer ----------
  const dlg = $('[data-viewer]'), img = $('[data-v-img]');
  let list = [], at = 0, opener = null;
  const flatten = () => state.entries.flatMap((e) => e.photos.map((p, i) => ({ ...p, entry: e, index: i })));
  function show(i) {
    list = flatten(); at = Math.max(0, Math.min(i, list.length - 1));
    const p = list[at], e = p.entry, total = Math.max(state.totals ? state.totals.photos : 0, list.length);
    img.src = API + p.url;
    img.alt = `Photo ${p.index + 1} of ${e.photos.length}${e.title ? ' from “' + e.title + '”' : ''}`;
    $('[data-v-count]').textContent = `${at + 1} of ${total}`;
    $('[data-v-title]').textContent = e.title || ''; $('[data-v-title]').hidden = !e.title;
    $('[data-v-text]').textContent = e.text || ''; $('[data-v-text]').hidden = !e.text;
    const t = $('[data-v-time]'); t.dateTime = new Date(e.eventAt).toISOString(); t.textContent = F.stamp.format(new Date(e.eventAt));
    $('[data-v-save]').href = API + p.downloadUrl;
    $('[data-v-prev]').disabled = at === 0;
    $('[data-v-next]').disabled = at === list.length - 1 && !state.cursor;
  }
  async function step(d) {
    if (d > 0 && at === list.length - 1 && state.cursor) { await loadMore(); list = flatten(); }
    if (at + d >= 0 && at + d < list.length) show(at + d);
  }
  function open(photoId, entryId, from) {
    list = flatten(); const i = list.findIndex((p) => p.id === photoId && p.entry.id === entryId); if (i < 0) return;
    opener = from; show(i); dlg.showModal(); $('[data-v-close]').focus();
  }
  dlg.addEventListener('close', () => { img.removeAttribute('src'); if (opener && opener.isConnected) opener.focus(); });
  $('[data-v-close]').addEventListener('click', () => dlg.close());
  $('[data-v-prev]').addEventListener('click', () => step(-1));
  $('[data-v-next]').addEventListener('click', () => step(1));
  dlg.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); } if (e.key === 'ArrowRight') { e.preventDefault(); step(1); } });
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  let sx = null, sy = null;
  const stage = $('[data-v-stage]');
  stage.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse') { sx = e.clientX; sy = e.clientY; } });
  stage.addEventListener('pointerup', (e) => { if (sx == null) return; const dx = e.clientX - sx, dy = e.clientY - sy; sx = null; if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.4) step(dx < 0 ? 1 : -1); });
  stage.addEventListener('pointercancel', () => { sx = null; });
  // Save: iPhone/Android share sheet ("Save Image") when available, otherwise a download.
  $('[data-v-save]').addEventListener('click', async (e) => {
    const p = list[at]; if (!p || !navigator.canShare) return;
    e.preventDefault();
    try {
      const blob = await (await fetch(API + p.url, { credentials: 'include' })).blob();
      const file = new File([blob], `${(state.pet.name || 'pet').replace(/[^A-Za-z0-9]+/g, '-')}-${R.dayKey(p.entry.eventAt).replace(/\//g, '-')}.jpg`, { type: 'image/jpeg' });
      if (navigator.canShare({ files: [file] })) { await navigator.share({ files: [file] }); return; }
    } catch (err) { if (err && err.name === 'AbortError') return; }
    location.href = API + p.downloadUrl;
  });

  feedEl.addEventListener('click', (e) => { const b = e.target.closest('[data-photo]'); if (b) open(b.dataset.photo, b.dataset.entry, b); });
  document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => { if (b.dataset.view !== state.view) setView(b.dataset.view); }));
  $('[data-load-more]').addEventListener('click', loadMore);
  if ('IntersectionObserver' in window) new IntersectionObserver((xs) => { if (xs.some((x) => x.isIntersecting) && state.cursor) loadMore(); }, { rootMargin: '600px 0px' }).observe(moreEl);

  (async () => {
    document.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === state.view)));
    if (!petId) {
      try { const s = await api('/me/diary-summary'); if (s.pets.length) { location.replace('pet-diary.html?pet=' + encodeURIComponent(s.pets[0].pet.id)); return; } fail('Add a pet to your account to start their Pet Diary.'); }
      catch (err) { if (err.status === 401) return toLogin(); fail('The diary could not load just now. Please refresh to try again.'); }
      return;
    }
    await loadMore();
  })();
})();
