// Pet Diary — staff pages: today's care, a phone-first composer, drafts and published entries.
// Photos are resized and re-encoded on the phone (removes EXIF/GPS, fixes orientation, ~1600px + ~720px
// thumbnail), then uploaded one by one to a server-side DRAFT; the entry is only published (made visible
// to the customer) once every photo is safely stored. Every request carries a stable key, so retries
// after a dropped connection never create duplicates.
(function () {
  const R = window.PetDiaryRender, { esc, I, F, possessive } = R;
  const API = ['localhost', '127.0.0.1'].includes(location.hostname) ? 'http://127.0.0.1:8787' : 'https://api.palmerspetcare.co.uk';
  const $ = (s, r) => (r || document).querySelector(s), $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const fillIcons = (root) => $$('[data-icon]', root).forEach((n) => { if (!n.firstChild) n.innerHTML = I[n.dataset.icon] || ''; });
  fillIcons(document);
  async function api(path, o = {}) {
    let res;
    try { res = await fetch(API + path, { method: o.method || 'GET', credentials: 'include', headers: o.body ? { 'Content-Type': 'application/json' } : {}, body: o.body ? JSON.stringify(o.body) : undefined }); }
    catch (e) { const err = new Error(navigator.onLine === false ? 'No signal right now. Your entry is kept on this phone — try again when you’re connected.' : 'Could not reach the server. Check your connection and try again.'); err.offline = true; throw err; }
    let body = null; try { body = await res.json(); } catch (e) { /* none */ }
    if (!res.ok) { const err = new Error((body && body.error) || 'Something went wrong. Please try again.'); err.status = res.status; err.field = body && body.field; throw err; }
    return body;
  }
  const key = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 12) + Math.random().toString(36).slice(2, 12));

  // ---------- Europe/London time ----------
  const LP = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
  function londonParts(ms) { const o = Object.fromEntries(LP.formatToParts(new Date(ms)).map((p) => [p.type, p.value])); return { date: `${o.year}-${o.month}-${o.day}`, time: `${o.hour === '24' ? '00' : o.hour}:${o.minute}` }; }
  function londonInstant(date, time) {
    const [y, mo, d] = date.split('-').map(Number), [h, mi] = time.split(':').map(Number), guess = Date.UTC(y, mo - 1, d, h, mi);
    const asL = (ms) => { const p = londonParts(ms), [yy, mm, dd] = p.date.split('-').map(Number), [hh, nn] = p.time.split(':').map(Number); return Date.UTC(yy, mm - 1, dd, hh, nn); };
    let t = guess - (asL(guess) - guess); return guess - (asL(t) - t);
  }
  const shortWhen = (ms) => F.stamp.format(new Date(ms));
  const SHORT = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
  const timeOnly = (ms) => F.time.format(new Date(ms));

  // ---------- local draft (IndexedDB) ----------
  const store = (() => {
    let dbp = null;
    const open = () => dbp || (dbp = new Promise((res, rej) => { if (!('indexedDB' in window)) return rej(new Error('no idb')); const r = indexedDB.open('ppc-diary', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
    const tx = async (mode, fn) => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction('kv', mode), req = fn(t.objectStore('kv')); t.oncomplete = () => res(req && req.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); }); };
    return { get: (k) => tx('readonly', (s) => s.get(k)).catch(() => null), set: (k, v) => tx('readwrite', (s) => s.put(v, k)), del: (k) => tx('readwrite', (s) => s.delete(k)).catch(() => null) };
  })();
  const DRAFT = 'composer', DRAFT_TTL = 3 * 86400000;
  let localOk = true;

  // ---------- state ----------
  let me = null, pickerPets = null;
  const blank = () => ({ mode: 'new', entryId: null, status: 'draft', clientKey: key(), petId: null, pet: null, bookingId: null, booking: null, title: '', text: '', eventAt: Date.now(), timeTouched: false, notify: false, photos: [], processing: 0, publishedAt: null });
  let C = blank();
  const hasContent = (c) => !!(c.petId || c.title || c.text || c.photos.length);

  // ---------- image preparation (on the phone) ----------
  async function decode(file) {
    if ('createImageBitmap' in window) { try { const b = await createImageBitmap(file, { imageOrientation: 'from-image' }); return { src: b, w: b.width, h: b.height, done: () => b.close && b.close() }; } catch (e) { /* fall back */ } }
    const url = URL.createObjectURL(file), img = new Image();
    img.decoding = 'async'; img.src = url;
    try { await img.decode(); } catch (e) { URL.revokeObjectURL(url); throw new Error('This photo could not be opened on this device. On an iPhone, Settings → Camera → Formats → “Most Compatible” avoids this.'); }
    return { src: img, w: img.naturalWidth, h: img.naturalHeight, done: () => URL.revokeObjectURL(url) };
  }
  async function encode(src, w, h, max, q, limit) {
    let scale = Math.min(1, max / Math.max(w, h));
    for (let i = 0; i < 5; i++) {
      const cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale)), c = document.createElement('canvas');
      c.width = cw; c.height = ch; const ctx = c.getContext('2d'); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(src, 0, 0, cw, ch);
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', q)); c.width = c.height = 0;
      if (blob && blob.size <= limit) return { blob, w: cw, h: ch };
      q = Math.max(0.5, q - 0.08); if (i >= 1) scale *= 0.85;
    }
    throw new Error('That photo is too large to prepare. Please try a different one.');
  }
  async function prepare(file) {
    if (file.size > 60 * 1024 * 1024) throw new Error('That file is over 60 MB. Please choose a smaller photo.');
    if (file.type && !/^image\//.test(file.type)) throw new Error('That file is not a photo.');
    const d = await decode(file);
    try { const full = await encode(d.src, d.w, d.h, 1600, 0.82, 680 * 1024), thumb = await encode(d.src, d.w, d.h, 720, 0.74, 170 * 1024); return { blob: full.blob, thumb: thumb.blob, w: full.w, h: full.h }; }
    finally { d.done(); }
  }
  const dataUrl = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });

  // ---------- local persistence of the composer ----------
  let saveTimer = null;
  function saveLocal() {
    if (C.mode !== 'new' || !me) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      if (!hasContent(C)) { await store.del(DRAFT); return renderLocalBanner(); }
      const rec = { userId: me.id, savedAt: Date.now(), entryId: C.entryId, clientKey: C.clientKey, petId: C.petId, bookingId: C.bookingId, title: C.title, text: C.text, eventAt: C.eventAt, timeTouched: C.timeTouched, notify: C.notify,
        photos: C.photos.filter((p) => p.blob || p.serverId).map((p) => ({ key: p.key, blob: p.blob || null, thumb: p.thumb || null, w: p.w, h: p.h, serverId: p.serverId || null, remoteThumb: p.remoteThumb || null })) };
      try { await store.set(DRAFT, rec); localOk = true; }
      catch (e) { try { await store.set(DRAFT, { ...rec, photos: rec.photos.filter((p) => p.serverId).map((p) => ({ ...p, blob: null, thumb: null })), photosLost: true }); } catch (e2) { /* storage unavailable */ } localOk = false; }
      renderLocalBanner();
    }, 350);
  }
  async function loadLocal() {
    const rec = await store.get(DRAFT);
    if (!rec) return null;
    if (!me || rec.userId !== me.id || Date.now() - rec.savedAt > DRAFT_TTL) { await store.del(DRAFT); return null; }
    return rec;
  }
  async function renderLocalBanner() {
    const el = $('[data-local-banner]'), rec = await loadLocal();
    const showing = location.hash.startsWith('#new') && C.mode === 'new' && rec && rec.clientKey === C.clientKey;
    if (!rec || showing) { el.hidden = true; el.innerHTML = ''; return; }
    const pet = (pickerPets || []).find((p) => p.id === rec.petId);
    el.hidden = false;
    el.innerHTML = `<div class="ad-banner" role="status"><span><strong>Unsent entry${pet ? ' for ' + esc(pet.name) : ''}</strong> · ${rec.photos.length} photo${rec.photos.length === 1 ? '' : 's'} · kept on this phone since ${esc(timeOnly(rec.savedAt))}</span>
      <span class="ad-actions"><button type="button" class="ad-btn" data-resume>Resume</button><button type="button" class="ad-btn quiet" data-discard-local>Discard</button></span></div>`;
  }
  function restore(rec) {
    revokeAll();
    C = { ...blank(), entryId: rec.entryId, clientKey: rec.clientKey, petId: rec.petId, bookingId: rec.bookingId, title: rec.title || '', text: rec.text || '', eventAt: rec.eventAt, timeTouched: !!rec.timeTouched, notify: !!rec.notify,
      photos: rec.photos.map((p) => ({ ...p, url: p.thumb ? URL.createObjectURL(p.thumb) : p.remoteThumb ? API + p.remoteThumb : null })) };
    C.pet = (pickerPets || []).find((p) => p.id === C.petId) || null;
    C.booking = C.pet && C.pet.booking && C.pet.booking.id === C.bookingId ? C.pet.booking : null;
    if (rec.photosLost) toastLater('Some photos could not be kept on this phone. Please add them again.');
  }
  const revokeAll = () => C.photos.forEach((p) => { if (p.url && p.url.startsWith('blob:')) URL.revokeObjectURL(p.url); });
  let pendingToast = '';
  const toastLater = (t) => { pendingToast = t; };

  // ---------- pets ----------
  async function ensurePets(force) { if (!pickerPets || force) pickerPets = (await api('/admin/diary/pets')).pets; return pickerPets; }
  const avatar = (p) => `<span class="ad-av" aria-hidden="true">${p && p.profilePhotoUrl ? `<img src="${esc(API + p.profilePhotoUrl)}" alt="" loading="lazy">` : esc(((p && p.name) || '?').slice(0, 1).toUpperCase())}</span>`;
  function petDialog({ title, only, onPick }) {
    const dlg = $('[data-dlg="pets"]'), list = $('[data-pet-list]', dlg), search = $('[data-pet-search]', dlg);
    $('[data-pets-title]', dlg).textContent = title || 'Choose a pet';
    const draw = () => {
      const q = search.value.trim().toLowerCase();
      const rows = (pickerPets || []).filter((p) => (!only || only.includes(p.id)) && (!q || (p.name + ' ' + p.ownerName + ' ' + p.species).toLowerCase().includes(q)));
      list.innerHTML = rows.map((p) => `<button type="button" class="ad-petrow" data-pick="${esc(p.id)}">${avatar(p)}<span><strong>${esc(p.name)}</strong><small>${esc(p.species || 'Pet')} · ${esc(p.ownerName || '')}</small></span>${p.booking && p.booking.active ? '<span class="ad-tag live">In care now</span>' : p.booking ? '<span class="ad-tag">Recent care</span>' : ''}${p.diaryAllowed ? '' : '<span class="ad-tag pending">Text only</span>'}</button>`).join('') || '<p class="ad-empty">No pets match.</p>';
    };
    search.value = ''; search.hidden = !!only; draw();
    search.oninput = draw;
    list.onclick = (e) => { const b = e.target.closest('[data-pick]'); if (!b) return; dlg.close(); onPick(pickerPets.find((p) => p.id === b.dataset.pick)); };
    dlg.showModal(); if (!only) search.focus();
  }
  function choosePet(p, bookingId, booking) {
    C.petId = p.id; C.pet = p;
    C.booking = booking || (p.booking && (!bookingId || p.booking.id === bookingId) ? p.booking : null);
    C.bookingId = bookingId || (C.booking ? C.booking.id : null);
    if (!C.timeTouched) defaultTime();
    renderComposer(); saveLocal();
  }
  // Default to now; if the linked booking ended more than a day ago, to its end (the server refuses later times).
  function defaultTime() {
    const b = C.booking, now = Date.now();
    C.eventAt = b && b.endAt && now > b.endAt + 23 * 3600000 ? b.endAt - 60000 : now;
  }

  // ---------- composer rendering ----------
  const CHIPS = ['Lovely walk', 'Ate well', 'Happy and settled', 'Playtime', 'Cosy nap', 'Enjoyed some garden time', 'Lots of cuddles'];
  function renderPet() {
    const slot = $('[data-pet-slot]');
    if (!C.pet) {
      const live = (pickerPets || []).filter((p) => p.booking && p.booking.active).slice(0, 6);
      slot.innerHTML = `${live.length ? `<p class="ad-muted" style="margin:0 0 .5rem">In care now</p><div class="ad-petlist" style="max-height:none;margin:0 0 .7rem">${live.map((p) => `<button type="button" class="ad-petrow" data-quick-pet="${esc(p.id)}">${avatar(p)}<span><strong>${esc(p.name)}</strong><small>${esc(p.ownerName)} · ${esc(p.booking.service || 'Care')}</small></span><span class="ad-tag live">In care now</span></button>`).join('')}</div>` : ''}
        <button type="button" class="ad-btn grow" style="width:100%" data-choose-pet>Choose a pet</button>`;
      return;
    }
    const p = C.pet, b = C.booking;
    const bookingOpts = [`<option value="">Not linked to a booking</option>`].concat(
      p.booking ? [`<option value="${esc(p.booking.id)}">${esc(p.booking.service || 'Booking')} · ${esc(p.booking.startAt ? SHORT.format(new Date(p.booking.startAt)) : p.booking.date || '')}${p.booking.active ? ' (in care now)' : ''}</option>`] : [],
      C.bookingId && (!p.booking || p.booking.id !== C.bookingId) ? [`<option value="${esc(C.bookingId)}">${esc(b && b.service ? b.service : 'Linked booking')}</option>`] : []);
    slot.innerHTML = `<div class="ad-pet">${avatar(p)}<div><h3>${esc(p.name)}</h3><p>${esc(p.species || 'Pet')} · ${esc(p.ownerName || '')}</p></div>${C.entryId ? '' : '<button type="button" class="ad-btn quiet" data-choose-pet>Change</button>'}</div>
      <div class="ad-field" style="margin-top:.8rem"><label for="ad-booking">Visit or booking</label><select class="ad-select" id="ad-booking" data-booking>${bookingOpts.join('')}</select></div>
      ${p.diaryAllowed === false ? '<p class="ad-err" style="margin-top:.6rem">The owner hasn’t allowed diary photos, so this can be a text-only entry.</p>' : ''}`;
    $('[data-booking]', slot).value = C.bookingId || '';
  }
  function renderPhotos() {
    const n = C.photos.length, allowed = !C.pet || C.pet.diaryAllowed !== false;
    $$('.ad-pick input').forEach((i) => { i.disabled = !allowed || !C.pet; });
    $$('.ad-pick').forEach((l) => { l.style.opacity = allowed && C.pet ? '' : '.5'; });
    $('[data-photo-help]').hidden = n < 2;
    $('[data-photos]').innerHTML = C.photos.map((p, i) => `<figure class="ad-photo" style="margin:0">
      <button type="button" class="open" data-open="${i}" aria-label="Preview photo ${i + 1}">${p.url ? `<img src="${esc(p.url)}" alt="">` : ''}</button>
      ${i === 0 ? '<span class="cover">Cover</span>' : `<span class="num">${i + 1}</span>`}${p.serverId ? '<span class="state">Uploaded</span>' : ''}
      <div class="tools"><button type="button" data-move="${i}" data-dir="-1" aria-label="Move photo ${i + 1} earlier" ${i === 0 ? 'disabled' : ''}>${I.prev}</button><button type="button" data-move="${i}" data-dir="1" aria-label="Move photo ${i + 1} later" ${i === n - 1 ? 'disabled' : ''}>${I.next}</button><button type="button" data-cover="${i}" aria-label="Make photo ${i + 1} the cover" ${i === 0 ? 'disabled' : ''}><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9Z"/></svg></button><button type="button" class="rm" data-remove="${i}" aria-label="Remove photo ${i + 1}">${I.close}</button></div></figure>`).join('');
    $('[data-photo-progress]').textContent = C.processing ? `Preparing ${C.processing} photo${C.processing === 1 ? '' : 's'}…` : '';
  }
  function renderWords() {
    const f = $('[data-composer]');
    if (f.title.value !== C.title) f.title.value = C.title;
    if (f.text.value !== C.text) f.text.value = C.text;
    f.text.placeholder = `Tell their family what ${C.pet ? C.pet.name : 'your pet'} has been up to…`;
    $('[data-chips]').innerHTML = CHIPS.map((c) => `<button type="button" class="ad-chip" data-chip="${esc(c)}">+ ${esc(c)}</button>`).join('');
  }
  function renderWhen() {
    const f = $('[data-composer]'), p = londonParts(C.eventAt);
    f.date.value = p.date; f.time.value = p.time;
    f.date.max = londonParts(Date.now()).date;
    const b = C.booking;
    $('[data-when-hint]').textContent = b && b.endAt && C.eventAt === b.endAt - 60000 ? 'Set to the end of this booking — change it if the photos were taken earlier.' : C.mode === 'edit' && C.publishedAt ? `Published ${shortWhen(C.publishedAt)}. Changing this time does not change when it was published.` : '';
    $('[data-when-err]').textContent = '';
  }
  function renderBar() {
    const pub = C.mode === 'edit' && C.status === 'published';
    $('[data-publish]').textContent = pub ? 'Save changes' : 'Publish';
    $('[data-save-draft]').hidden = pub;
    $('[data-preview-publish]').textContent = pub ? 'Save changes' : 'Publish';
    const dz = $('[data-danger]');
    dz.hidden = !(C.entryId || hasContent(C));
    dz.innerHTML = C.mode === 'edit'
      ? `${pub ? '<button type="button" class="ad-btn quiet" data-unpublish>Unpublish (hide from customer)</button>' : ''}<button type="button" class="ad-btn danger" data-delete-entry>Remove entry</button>`
      : '<button type="button" class="ad-btn danger" data-discard>Discard this entry</button>';
    $('[data-composer-heading]').textContent = C.mode === 'edit' ? 'Edit diary entry' : 'New diary entry';
  }
  function renderComposer() { renderPet(); renderPhotos(); renderWords(); renderWhen(); renderBar(); $('[data-notify]').checked = !!C.notify; }

  // ---------- composer events ----------
  const form = $('[data-composer]');
  form.addEventListener('input', (e) => {
    if (e.target.name === 'title') C.title = e.target.value;
    if (e.target.name === 'text') C.text = e.target.value;
    if (e.target.name === 'date' || e.target.name === 'time') {
      const d = form.date.value, t = form.time.value;
      if (/^\d{4}-\d{2}-\d{2}$/.test(d) && /^\d{2}:\d{2}$/.test(t)) { C.eventAt = londonInstant(d, t); C.timeTouched = true; $('[data-when-err]').textContent = C.eventAt > Date.now() + 10 * 60000 ? 'That time is in the future.' : ''; }
    }
    if (e.target.name === 'notify') C.notify = e.target.checked;
    saveLocal();
  });
  form.addEventListener('change', (e) => {
    if (e.target.matches('[data-booking]')) { C.bookingId = e.target.value || null; C.booking = C.bookingId && C.pet && C.pet.booking && C.pet.booking.id === C.bookingId ? C.pet.booking : C.bookingId ? C.booking : null; if (!C.timeTouched) { defaultTime(); renderWhen(); } saveLocal(); }
    if (e.target.matches('[data-take], [data-library]')) { const files = [...e.target.files]; e.target.value = ''; addFiles(files); }
  });
  async function addFiles(files) {
    if (!files.length) return;
    const room = 20 - C.photos.length;
    if (room <= 0) { $('[data-photo-progress]').textContent = 'An entry can hold up to 20 photos.'; return; }
    const take = files.slice(0, room); C.processing += take.length; renderPhotos();
    const errors = [];
    for (const f of take) {
      try { const r = await prepare(f); C.photos.push({ key: key(), ...r, url: URL.createObjectURL(r.thumb), serverId: null }); }
      catch (err) { errors.push(err.message); }
      finally { C.processing--; renderPhotos(); }
    }
    if (files.length > room) errors.push(`Only ${room} more photo${room === 1 ? '' : 's'} fit in this entry (20 maximum).`);
    $('[data-photo-progress]').textContent = errors.length ? errors[0] : '';
    saveLocal();
  }
  form.addEventListener('click', async (e) => {
    const t = e.target;
    if (t.closest('[data-choose-pet]')) { await ensurePets(); petDialog({ onPick: (p) => choosePet(p) }); return; }
    const q = t.closest('[data-quick-pet]'); if (q) { choosePet(pickerPets.find((p) => p.id === q.dataset.quickPet)); return; }
    const chip = t.closest('[data-chip]');
    if (chip) { const s = C.text.trimEnd(), add = chip.dataset.chip + '.'; C.text = s ? s + (/[.!?]$/.test(s) ? ' ' : '. ') + add : add; form.text.value = C.text; form.text.focus(); saveLocal(); return; }
    const mv = t.closest('[data-move]'); if (mv) { const i = +mv.dataset.move, j = i + +mv.dataset.dir; [C.photos[i], C.photos[j]] = [C.photos[j], C.photos[i]]; renderPhotos(); saveLocal(); const again = $(`[data-move="${j}"][data-dir="${mv.dataset.dir}"]`) || $(`[data-move="${j}"]`); if (again && !again.disabled) again.focus(); return; }
    const cv = t.closest('[data-cover]'); if (cv) { const [p] = C.photos.splice(+cv.dataset.cover, 1); C.photos.unshift(p); renderPhotos(); saveLocal(); return; }
    const rm = t.closest('[data-remove]'); if (rm) { removePhoto(+rm.dataset.remove); return; }
    const op = t.closest('[data-open]'); if (op) { openPhoto(+op.dataset.open); return; }
    if (t.closest('[data-preview]')) { preview(); return; }
    if (t.closest('[data-save-draft]')) { run({ publish: false }); return; }
    if (t.closest('[data-discard]')) { discard(); return; }
    if (t.closest('[data-unpublish]')) { if (await confirmBox('Hide this entry from the customer?', 'It moves back to drafts. You can publish it again later.', 'Unpublish')) run({ unpublish: true }); return; }
    if (t.closest('[data-delete-entry]')) { deleteEntry(); }
  });
  form.addEventListener('submit', (e) => { e.preventDefault(); run({ publish: true }); });
  async function removePhoto(i) {
    const p = C.photos[i]; if (!p) return;
    if (p.serverId && C.entryId) {
      if (!(await confirmBox('Remove this photo?', C.status === 'published' ? 'The customer will no longer see it.' : 'It will be removed from this entry.', 'Remove'))) return;
      try { await api(`/admin/diary/entries/${encodeURIComponent(C.entryId)}/photos/${encodeURIComponent(p.serverId)}`, { method: 'DELETE' }); }
      catch (err) { if (err.status !== 404) { $('[data-photo-progress]').textContent = err.message; return; } }
    }
    if (p.url && p.url.startsWith('blob:')) URL.revokeObjectURL(p.url);
    C.photos.splice(i, 1); renderPhotos(); saveLocal();
    const dlg = $('[data-dlg="photo"]'); if (dlg.open) dlg.close();
  }
  function openPhoto(i) {
    const dlg = $('[data-dlg="photo"]'), p = C.photos[i];
    $('[data-photo-title]', dlg).textContent = `Photo ${i + 1} of ${C.photos.length}${i === 0 ? ' · cover' : ''}`;
    const big = $('[data-photo-big]', dlg);
    if (p.blob) { const u = URL.createObjectURL(p.blob); big.src = u; big.onload = () => URL.revokeObjectURL(u); } else big.src = p.url || '';
    big.alt = `Photo ${i + 1}`;
    $('[data-photo-actions]', dlg).innerHTML = `${i > 0 ? `<button type="button" class="ad-btn ghost grow" data-dlg-cover="${i}">Make cover</button>` : ''}<button type="button" class="ad-btn danger grow" data-dlg-remove="${i}">Remove</button>`;
    $('[data-photo-actions]', dlg).onclick = (e) => { const c = e.target.closest('[data-dlg-cover]'), r = e.target.closest('[data-dlg-remove]'); if (c) { const [x] = C.photos.splice(+c.dataset.dlgCover, 1); C.photos.unshift(x); renderPhotos(); saveLocal(); dlg.close(); } if (r) removePhoto(+r.dataset.dlgRemove); };
    dlg.showModal();
  }

  // ---------- preview ----------
  function asEntry() {
    return { id: 'preview', title: C.title.trim(), text: C.text.trim(), eventAt: C.eventAt, photos: C.photos.map((p) => ({ id: p.key, localThumb: p.url, width: p.w, height: p.h })) };
  }
  function preview() {
    if (!C.pet) { $('[data-when-err]').textContent = ''; return petNeeded(); }
    const dlg = $('[data-dlg="preview"]'), e = asEntry();
    $('[data-preview-who]', dlg).innerHTML = `For <strong>${esc(possessive(C.pet.name))} Pet Diary</strong> · seen by ${esc(C.pet.ownerName || 'the owner')}${C.booking ? ' · ' + esc(C.booking.service || 'booking') : ''}`;
    $('[data-preview-body]', dlg).innerHTML = (e.title || e.text || e.photos.length) ? `<div class="pd-day-entries">${R.card(e, { static: true, eager: true })}</div><p class="ad-muted" style="margin:.8rem 0 .4rem">Gallery view</p>${R.galleryEntry(e, { static: true, eager: true })}` : '<p class="ad-empty">Add a photo or write something to see the preview.</p>';
    dlg.showModal();
  }
  $('[data-preview-publish]').addEventListener('click', () => { $('[data-dlg="preview"]').close(); run({ publish: true }); });
  function petNeeded() { ensurePets().then(() => petDialog({ onPick: (p) => choosePet(p) })); }

  // ---------- publish / save pipeline ----------
  let running = false;
  async function run(opts) {
    if (running) return;
    if (!C.pet) return petNeeded();
    if (C.eventAt > Date.now() + 10 * 60000) { $('[data-when-err]').textContent = 'That time is in the future.'; form.time.focus(); return; }
    const publish = !!opts.publish, unpublish = !!opts.unpublish, editingPublished = C.mode === 'edit' && C.status === 'published';
    if ((publish || editingPublished) && !unpublish && !C.photos.length && !C.title.trim() && !C.text.trim()) { $('[data-photo-progress]').textContent = 'Add a photo or write something first.'; return; }
    running = true; $$('[data-bar] button').forEach((b) => { b.disabled = true; });
    const dlg = $('[data-dlg="progress"]'), steps = $('[data-steps]', dlg), result = $('[data-progress-result]', dlg), actions = $('[data-progress-actions]', dlg);
    const finalLabel = unpublish ? 'Hiding from the customer' : editingPublished ? 'Saving changes' : publish ? 'Publishing diary entry' : 'Saving draft';
    $('[data-progress-title]', dlg).textContent = unpublish ? 'Unpublishing' : editingPublished ? 'Saving' : publish ? 'Publishing' : 'Saving draft';
    const list = [['prepare', 'Preparing photographs'], ['upload', 'Uploading photographs'], ['final', finalLabel]];
    steps.innerHTML = list.map(([k, l]) => `<li data-step="${k}"><span class="dot"></span><span data-label>${esc(l)}</span></li>`).join('');
    result.innerHTML = ''; actions.innerHTML = '';
    const mark = (k, s, label) => { const li = $(`[data-step="${k}"]`, steps); li.className = s; if (label) $('[data-label]', li).textContent = label; };
    dlg.oncancel = (e) => { if (running) e.preventDefault(); };
    if (!dlg.open) dlg.showModal();
    let current = 'prepare';
    try {
      mark('prepare', 'doing');
      while (C.processing > 0) await new Promise((r) => setTimeout(r, 200));
      mark('prepare', 'done');
      current = 'upload'; mark('upload', 'doing');
      if (!C.entryId) {
        const r = await api('/admin/diary/entries', { method: 'POST', body: { petId: C.petId, bookingId: C.bookingId, title: C.title, text: C.text, eventAt: C.eventAt, notify: C.notify, clientKey: C.clientKey } });
        C.entryId = r.entry.id; C.status = r.entry.status; saveLocal();
      }
      const pending = C.photos.filter((p) => !p.serverId);
      for (let i = 0; i < pending.length; i++) {
        mark('upload', 'doing', `Uploading photo ${i + 1} of ${pending.length}`);
        const p = pending[i];
        const r = await api(`/admin/diary/entries/${encodeURIComponent(C.entryId)}/photos`, { method: 'POST', body: { display: await dataUrl(p.blob), thumb: await dataUrl(p.thumb), width: p.w, height: p.h, clientKey: p.key } });
        p.serverId = r.photo.id; p.remoteThumb = r.photo.thumbUrl; saveLocal();
      }
      mark('upload', 'done', pending.length ? `Uploaded ${pending.length} photo${pending.length === 1 ? '' : 's'}` : 'No new photos to upload');
      current = 'final'; mark('final', 'doing');
      const body = { title: C.title, text: C.text, eventAt: C.eventAt, notify: C.notify, bookingId: C.bookingId || null, photoOrder: C.photos.map((p) => p.serverId) };
      if (publish && !editingPublished) body.status = 'published';
      if (unpublish) body.status = 'draft';
      const r = await api(`/admin/diary/entries/${encodeURIComponent(C.entryId)}`, { method: 'PATCH', body });
      C.status = r.entry.status; C.publishedAt = r.entry.publishedAt;
      mark('final', 'done', unpublish ? 'Hidden from the customer' : C.status === 'published' ? (editingPublished ? 'Changes saved' : 'Published') : 'Draft saved');
      const note = { sent: ' The owner has been emailed.', 'failed-will-retry': ' The email to the owner didn’t send yet — it will retry automatically.', 'owner-opted-out': ' The owner has turned diary emails off, so no email was sent.' }[r.notification] || '';
      result.innerHTML = `<p class="ad-result ok">${C.status === 'published' ? (editingPublished ? 'Changes saved. ' : 'Published to ' + esc(possessive(C.pet.name)) + ' Pet Diary.') : unpublish ? 'The customer can no longer see this entry.' : 'Draft saved. The customer can’t see it until you publish.'}${esc(note)}</p>`;
      const entryId = C.entryId, petId = C.petId;
      if (C.mode === 'new') { await store.del(DRAFT); clearTimeout(saveTimer); }
      actions.innerHTML = `${C.status === 'published' ? `<a class="ad-btn grow" href="pet-diary.html?pet=${encodeURIComponent(petId)}" target="_blank" rel="noopener">View published entry</a>` : `<a class="ad-btn quiet grow" href="#edit=${encodeURIComponent(entryId)}" data-close-progress>Keep editing</a>`}
        <a class="ad-btn ghost grow" href="#new" data-new-after>Add another entry</a><a class="ad-btn quiet grow" href="#today" data-close-progress>Return to today’s care</a>`;
      actions.onclick = (e) => { if (e.target.closest('[data-new-after]')) { revokeAll(); C = blank(); dlg.close(); if (location.hash === '#new') route(); } else if (e.target.closest('[data-close-progress]')) { dlg.close(); if (C.mode === 'new') { revokeAll(); C = blank(); } } };
      refreshCounts();
    } catch (err) {
      mark(current, 'failed');
      if (err.field === 'eventAt') $('[data-when-err]').textContent = err.message;
      result.innerHTML = `<p class="ad-result bad">${esc(C.status === 'published' && !unpublish ? 'Not saved: ' : 'Not published: ')}${esc(err.message)}</p><p class="ad-muted" style="margin:.4rem 0 0">${C.mode === 'new' ? 'Your words and photos are kept on this phone.' : ''} Nothing partial is shown to the customer.</p>`;
      actions.innerHTML = '<button type="button" class="ad-btn grow" data-retry>Try again</button><button type="button" class="ad-btn quiet grow" data-back-edit>Back to editing</button>';
      actions.onclick = (e) => { if (e.target.closest('[data-retry]')) { running = false; run(opts); } if (e.target.closest('[data-back-edit]')) dlg.close(); };
    } finally {
      running = false; $$('[data-bar] button').forEach((b) => { b.disabled = false; }); renderPhotos(); renderBar();
    }
  }
  async function discard() {
    if (!(await confirmBox('Discard this entry?', C.entryId ? 'The draft and any uploaded photos are deleted. Nothing was shown to the customer.' : 'Your words and photos on this phone are cleared.', 'Discard'))) return;
    if (C.entryId) { try { await api(`/admin/diary/entries/${encodeURIComponent(C.entryId)}`, { method: 'DELETE', body: { confirm: true } }); } catch (err) { if (err.status !== 404) { alertBox(err.message); return; } } }
    await store.del(DRAFT); revokeAll(); C = blank(); renderComposer(); renderLocalBanner(); refreshCounts();
  }
  async function deleteEntry() {
    if (!(await confirmBox('Remove this diary entry?', `It and its ${C.photos.length} photo${C.photos.length === 1 ? '' : 's'} are deleted${C.status === 'published' ? ' and the customer will no longer see them' : ''}. This can’t be undone.`, 'Remove entry'))) return;
    try { await api(`/admin/diary/entries/${encodeURIComponent(C.entryId)}`, { method: 'DELETE', body: { confirm: true } }); revokeAll(); C = blank(); location.hash = '#published'; refreshCounts(); }
    catch (err) { alertBox(err.message); }
  }
  function confirmBox(title, text, yes) {
    const dlg = $('[data-dlg="confirm"]');
    $('[data-confirm-title]', dlg).textContent = title; $('[data-confirm-text]', dlg).textContent = text; $('[data-confirm-yes]', dlg).textContent = yes || 'Remove';
    $('[data-confirm-yes]', dlg).hidden = false; $('[data-confirm-no]', dlg).textContent = 'Cancel';
    dlg.showModal(); $('[data-confirm-no]', dlg).focus();
    return new Promise((res) => { $('[data-confirm-yes]', dlg).onclick = () => { dlg.close(); res(true); }; $('[data-confirm-no]', dlg).onclick = () => { dlg.close(); res(false); }; dlg.oncancel = () => res(false); });
  }
  function alertBox(text) { const dlg = $('[data-dlg="confirm"]'); $('[data-confirm-title]', dlg).textContent = 'Something went wrong'; $('[data-confirm-text]', dlg).textContent = text; $('[data-confirm-yes]', dlg).hidden = true; $('[data-confirm-no]', dlg).textContent = 'OK'; $('[data-confirm-no]', dlg).onclick = () => dlg.close(); dlg.showModal(); }
  $$('[data-dlg] [data-close]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));

  // ---------- open an existing entry ----------
  async function openEdit(id) {
    revokeAll(); C = blank();
    $('[data-pet-slot]').innerHTML = '<p class="ad-muted">Loading entry…</p>';
    try {
      const [{ entry }] = await Promise.all([api(`/admin/diary/entries/${encodeURIComponent(id)}`), ensurePets()]);
      const p = pickerPets.find((x) => x.id === entry.petId) || { id: entry.petId, name: entry.petName, ownerName: entry.ownerName };
      C = { ...blank(), mode: 'edit', entryId: entry.id, status: entry.status, clientKey: key(), petId: entry.petId, pet: p, bookingId: entry.bookingId, booking: p.booking && p.booking.id === entry.bookingId ? p.booking : entry.bookingId ? { id: entry.bookingId } : null,
        title: entry.title, text: entry.text, eventAt: entry.eventAt, timeTouched: true, notify: entry.notify, publishedAt: entry.publishedAt,
        photos: entry.photos.map((ph) => ({ key: key(), serverId: ph.id, remoteThumb: ph.thumbUrl, url: API + ph.thumbUrl, w: ph.width, h: ph.height })) };
      renderComposer();
    } catch (err) { $('[data-pet-slot]').innerHTML = `<p class="ad-err">${esc(err.message)}</p>`; }
  }

  // ---------- today ----------
  async function renderToday() {
    const el = $('[data-today]');
    try {
      const d = await api('/admin/diary/care'); await ensurePets();
      if (!d.bookings.length) { el.innerHTML = '<div class="ad-empty">No care booked for today, and nothing finished in the last three days.<br><a class="ad-btn" style="margin-top:.8rem" href="#new">New diary entry</a></div>'; return; }
      const groups = [['active', 'In care now'], ['upcoming', 'Later today'], ['recent', 'Recently finished — add photos you took']];
      el.innerHTML = groups.map(([phase, label]) => { const xs = d.bookings.filter((b) => b.phase === phase); return xs.length ? `<h3 class="ad-h2" style="font-size:.95rem;color:var(--pd-muted)">${esc(label)}</h3><div class="ad-list cols">${xs.map(careCard).join('')}</div>` : ''; }).join('');
    } catch (err) { if (err.status === 401) return toLogin(); el.innerHTML = `<p class="ad-err">${esc(err.message)}</p>`; }
  }
  function careCard(b) {
    const names = b.pets.map((p) => p.name).join(' & '), same = londonParts(b.startAt).date === londonParts(b.endAt).date;
    const time = same ? `${timeOnly(b.startAt)}–${timeOnly(b.endAt)}` : `${shortWhen(b.startAt)} → ${shortWhen(b.endAt)}`;
    const notes = [b.notes, ...b.pets.map((p) => [p.notes && `${p.name}: ${p.notes}`, p.diet && `Feeding: ${p.diet}`, p.medication && `Medication: ${p.medication}${p.medicationFrequency ? ' (' + p.medicationFrequency + ')' : ''}`].filter(Boolean).join('\n'))].filter(Boolean).join('\n\n');
    return `<article class="ad-card ad-care">
      <div class="ad-care-head"><span class="ad-avs">${b.pets.map(avatar).join('')}</span><div><h3>${esc(names)}</h3><p>${esc(b.owner.name)} · ${esc(b.service)}</p></div></div>
      <div class="ad-tags"><span class="ad-tag">${I.clock}${esc(time)}</span><span class="ad-tag ${b.status === 'approved' ? 'live' : 'pending'}">${b.status === 'approved' ? 'Confirmed' : 'Awaiting confirmation'}</span>${b.pets.map((p) => `<span class="ad-tag">${esc(p.name)}: ${p.entriesToday} ${p.entriesToday === 1 ? 'entry' : 'entries'} today</span>`).join('')}</div>
      <div class="ad-actions"><button type="button" class="ad-btn grow" data-care-add="${esc(b.id)}" data-pets="${esc(b.pets.filter((p) => !p.missing).map((p) => p.id).join(','))}">${I.camera}Add diary entry</button>
        <a class="ad-btn quiet" href="admin-calendar.html?day=${esc(londonParts(b.startAt).date)}&booking=${esc(b.id)}">View booking</a></div>
      ${notes ? `<details><summary class="ad-btn ghost" style="list-style:none">View care notes</summary><p class="ad-notes" style="margin-top:.5rem">${esc(notes)}</p></details>` : '<p class="ad-muted" style="margin:0;font-size:.88rem">No care notes on file.</p>'}
    </article>`;
  }
  $('[data-today]').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-care-add]'); if (!b) return;
    const ids = b.dataset.pets.split(',').filter(Boolean), bookingId = b.dataset.careAdd;
    if (ids.length === 1) { location.hash = `#new?pet=${encodeURIComponent(ids[0])}&booking=${encodeURIComponent(bookingId)}`; return; }
    await ensurePets();
    petDialog({ title: 'Which pet is this entry for?', only: ids, onPick: (p) => { location.hash = `#new?pet=${encodeURIComponent(p.id)}&booking=${encodeURIComponent(bookingId)}`; } });
  });

  // ---------- drafts & published lists ----------
  const entryRow = (e) => `<a class="ad-entry" href="#edit=${encodeURIComponent(e.id)}"><span class="thumb">${e.photos[0] ? `<img src="${esc(API + e.photos[0].thumbUrl)}" alt="" loading="lazy">` : I.paw}</span>
    <span><strong>${esc(e.title || (e.text ? e.text.slice(0, 60) : `${e.photos.length} photo${e.photos.length === 1 ? '' : 's'}`))}</strong><p>${esc(e.petName)} · ${esc(e.ownerName)}${e.text && e.title ? ' — ' + esc(e.text) : ''}</p>
    <span class="ad-tags"><span class="ad-tag">${I.clock}${esc(shortWhen(e.eventAt))}</span><span class="ad-tag ${e.status === 'published' ? 'live' : 'draft'}">${e.status === 'published' ? 'Published' : 'Draft'}</span>${e.photos.length ? `<span class="ad-tag">${e.photos.length} photo${e.photos.length === 1 ? '' : 's'}</span>` : ''}</span></span></a>`;
  async function renderDrafts() {
    const el = $('[data-drafts]');
    try { const r = await api('/admin/diary/entries?status=draft&limit=60'); el.innerHTML = r.entries.length ? `<div class="ad-list">${r.entries.map(entryRow).join('')}</div>` : '<div class="ad-empty">No saved drafts.</div>'; setDraftCount(r.entries.length); }
    catch (err) { if (err.status === 401) return toLogin(); el.innerHTML = `<p class="ad-err">${esc(err.message)}</p>`; }
  }
  let pubOffset = 0;
  async function renderPublished(more) {
    const el = $('[data-published]'), f = $('[data-filters]');
    await ensurePets();
    const petSel = f.petId, ownSel = f.ownerId;
    if (petSel.options.length < 2) {
      petSel.insertAdjacentHTML('beforeend', pickerPets.slice().sort((a, b) => a.name.localeCompare(b.name)).map((p) => `<option value="${esc(p.id)}">${esc(p.name)} (${esc(p.ownerName)})</option>`).join(''));
      const owners = [...new Map(pickerPets.map((p) => [p.ownerId, p.ownerName])).entries()].sort((a, b) => String(a[1]).localeCompare(String(b[1])));
      ownSel.insertAdjacentHTML('beforeend', owners.map(([id, n]) => `<option value="${esc(id)}">${esc(n)}</option>`).join(''));
    }
    if (!more) pubOffset = 0;
    const q = new URLSearchParams(Object.entries(Object.fromEntries(new FormData(f))).filter(([, v]) => v));
    if (!f.status.value) q.delete('status');
    q.set('limit', '30'); q.set('offset', String(pubOffset));
    try {
      const r = await api('/admin/diary/entries?' + q);
      const html = r.entries.map(entryRow).join('');
      if (more) { $('[data-pub-list]', el).insertAdjacentHTML('beforeend', html); } else el.innerHTML = r.entries.length ? `<div class="ad-list" data-pub-list>${html}</div>` : '<div class="ad-empty">No entries match.</div>';
      pubOffset += r.entries.length;
      const old = $('[data-pub-more]', el); if (old) old.remove();
      if (r.more) el.insertAdjacentHTML('beforeend', '<p style="text-align:center"><button type="button" class="ad-btn quiet" data-pub-more>Show more</button></p>');
    } catch (err) { if (err.status === 401) return toLogin(); el.innerHTML = `<p class="ad-err">${esc(err.message)}</p>`; }
  }
  $('[data-filters]').addEventListener('change', () => renderPublished(false));
  $('[data-published]').addEventListener('click', (e) => { if (e.target.closest('[data-pub-more]')) renderPublished(true); });
  const setDraftCount = (n) => { const b = $('[data-draft-count]'); b.textContent = n; b.hidden = !n; };
  async function refreshCounts() { try { setDraftCount((await api('/admin/diary/entries?status=draft&limit=99')).entries.length); } catch (e) { /* ignore */ } }

  // ---------- routing ----------
  const toLogin = () => { location.href = 'login.html?next=' + encodeURIComponent('admin-diary.html' + location.hash); };
  async function route() {
    const h = location.hash.slice(1) || 'today', [name, qs] = h.split('?'), params = new URLSearchParams(qs || '');
    const screen = name.startsWith('edit=') ? 'new' : ['today', 'new', 'drafts', 'published'].includes(name) ? name : 'today';
    $$('[data-screen]').forEach((s) => { s.hidden = s.dataset.screen !== screen; });
    $$('[data-tab]').forEach((a) => { if (a.dataset.tab === (name.startsWith('edit=') ? '' : screen)) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    window.scrollTo(0, 0);
    if (screen === 'today') renderToday();
    if (screen === 'drafts') renderDrafts();
    if (screen === 'published') renderPublished(false);
    if (name.startsWith('edit=')) { await openEdit(decodeURIComponent(name.slice(5))); }
    else if (screen === 'new') {
      await ensurePets();
      const petId = params.get('pet'), bookingId = params.get('booking');
      if (C.mode === 'edit') { revokeAll(); C = blank(); }
      if (petId) {
        const p = pickerPets.find((x) => x.id === petId);
        if (p && C.petId !== p.id) {
          if (hasContent(C) && !(await confirmBox('Start a new entry?', `Your unsent entry${C.pet ? ' for ' + C.pet.name : ''} will be discarded.`, 'Start new'))) { history.replaceState(null, '', '#new'); }
          else { if (C.entryId) { try { await api(`/admin/diary/entries/${encodeURIComponent(C.entryId)}`, { method: 'DELETE', body: { confirm: true } }); } catch (e) { /* already gone */ } } revokeAll(); C = blank(); await store.del(DRAFT); choosePet(p, bookingId || null, bookingId && p.booking && p.booking.id === bookingId ? p.booking : bookingId ? { id: bookingId } : null); }
        }
        history.replaceState(null, '', '#new');
      } else if (!hasContent(C)) {
        const rec = await loadLocal(); if (rec) restore(rec);
      }
      renderComposer(); if (pendingToast) { $('[data-photo-progress]').textContent = pendingToast; pendingToast = ''; }
    }
    renderLocalBanner();
  }
  $('[data-local-banner]').addEventListener('click', async (e) => {
    if (e.target.closest('[data-resume]')) { const rec = await loadLocal(); if (rec) { await ensurePets(); restore(rec); } location.hash = '#new'; if (location.hash === '#new') route(); }
    if (e.target.closest('[data-discard-local]')) {
      const rec = await loadLocal();
      if (!(await confirmBox('Discard the unsent entry?', 'Its words and photos on this phone are cleared.', 'Discard'))) return;
      if (rec && rec.entryId) { try { await api(`/admin/diary/entries/${encodeURIComponent(rec.entryId)}`, { method: 'DELETE', body: { confirm: true } }); } catch (err) { /* already gone */ } }
      await store.del(DRAFT); renderLocalBanner(); refreshCounts();
    }
  });
  window.addEventListener('hashchange', route);
  // Signing out clears anything kept on this device.
  document.addEventListener('click', async (e) => {
    if (!e.target.closest('[data-signout]')) return;
    e.preventDefault();
    try { await api('/logout', { method: 'POST' }); } catch (err) { /* already out */ }
    try { await store.del(DRAFT); indexedDB.deleteDatabase('ppc-diary'); } catch (err) { /* ignore */ }
    location.href = 'login.html';
  });
  window.addEventListener('beforeunload', (e) => { if (running) { e.preventDefault(); e.returnValue = ''; } });

  (async () => {
    try { const d = await api('/me'); if (!d.isAdmin) { location.href = 'account.html'; return; } me = d.owner; }
    catch (err) { if (err.status === 401) return toLogin(); document.querySelector('.ad-main').innerHTML = `<p class="ad-err">${esc(err.message)}</p>`; return; }
    await route(); refreshCounts();
  })();
})();
