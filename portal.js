// Palmer's Pet Care — customer portal (register, sign in, your pet, admin).
// Talks to the accounts API with the session cookie; nothing is stored in the browser.
(function () {
  const API = location.hostname === 'localhost' || location.hostname === '127.0.0.1' ? 'http://127.0.0.1:8787' : 'https://api.palmerspetcare.co.uk';
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const when = (ms) => (ms ? new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  async function api(path, opts) {
    const o = opts || {};
    const res = await fetch(API + path, { method: o.method || 'GET', credentials: 'include', headers: o.body ? { 'Content-Type': 'application/json' } : {}, body: o.body ? JSON.stringify(o.body) : undefined });
    let body = null; try { body = await res.json(); } catch (e) { /* no body */ }
    if (!res.ok) { const err = new Error((body && body.error) || 'Something went wrong. Please try again.'); err.status = res.status; throw err; }
    return body;
  }
  const turnstileToken = (form) => { const i = form.querySelector('input[name="cf-turnstile-response"]'); return i ? i.value : ''; };
  const hasTurnstile = (form) => !!form.querySelector('.cf-turnstile');
  // The widget solves asynchronously. Submitting before it finishes used to send an empty token,
  // which the server rejects now that verification is switched on — so wait for it.
  async function turnstileReady(form, ms = 20000) {
    if (!hasTurnstile(form)) return '';
    const until = Date.now() + ms;
    while (Date.now() < until) { const t = turnstileToken(form); if (t) return t; await new Promise((r) => setTimeout(r, 250)); }
    return turnstileToken(form);
  }
  const securityCheckFailed = 'Please tick “Verify you are human” above, then try again. If the box will not load, email enquiries@palmerspetcare.co.uk.';
  const widgetBlocked = 'The “Verify you are human” box could not load — an ad blocker, VPN or the 1.1.1.1 app can stop it. Please turn those off for this page, or email enquiries@palmerspetcare.co.uk.';
  // Warn early if the widget never appears, rather than after someone presses the button.
  function watchTurnstile(form) {
    const w = form.querySelector('.cf-turnstile'); if (!w) return;
    setTimeout(() => { const s = $('.form-status', form); if (!turnstileToken(form) && !w.querySelector('iframe') && s && !s.textContent) status(form, widgetBlocked, 'error'); }, 9000);
  }
  function status(form, text, kind) { const s = $('.form-status', form); if (s) { s.textContent = text; s.className = 'form-status' + (kind ? ' ' + kind : ''); } }
  function fillSelects(form) {
    const species = ['Dog', 'Cat', 'Rabbit', 'Guinea pig', 'Hamster', 'Bird', 'Reptile', 'Other'];
    const ages = ['Under 1 year', '1–2 years', '3–5 years', '6–8 years', '9–12 years', '13 years or older'];
    const fill = (sel, list, placeholder) => { if (!sel || sel.tagName !== 'SELECT') return; sel.innerHTML = '<option value="" disabled selected>' + placeholder + '</option>' + list.map((v) => '<option>' + esc(v) + '</option>').join(''); };
    fill($('[name="species"]', form), species, 'Choose…');
    fill($('[name="age"]', form), ages, 'Choose…');
    const freq = $('[name="medicationFrequency"]', form);
    if (freq) freq.innerHTML = ['Once a day', 'Twice a day', 'Three times a day', 'Every other day', 'Weekly', 'As needed'].reduce((h, v) => h + '<option>' + esc(v) + '</option>', '<option value="">Not on medication</option>');
  }
  const medicationText = (p) => (p.medication ? p.medication + (p.medicationFrequency ? ' · ' + p.medicationFrequency : '') : (p.medicationFrequency || ''));
  const workText = (o) => (o.workPhone ? o.workPhone + (o.workExt ? ' · ext. ' + o.workExt : '') : '');
  const emergencyLine = (o) => [o.emergencyName, o.emergencyRelationship].filter(Boolean).join(' · ');
  // Raw upload: the server sniffs the real type, resizes and strips metadata. HEIC is converted in the
  // browser first where the device can decode it (iPhone/Safari); elsewhere the server explains.
  async function uploadPhoto(path, file) {
    if (file.size > 10 * 1024 * 1024) throw new Error('That photo is over 10 MB. Please choose a smaller one.');
    let body = file;
    if (/hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name)) { try { body = await (await fetch(await shrink(file, 1600))).blob(); } catch (e) { body = file; } }
    const res = await fetch(API + path, { method: 'POST', credentials: 'include', headers: { 'Content-Type': body.type || 'application/octet-stream' }, body });
    let j = null; try { j = await res.json(); } catch (e) { /* no body */ }
    if (!res.ok) throw new Error((j && j.error) || 'Something went wrong. Please try again.');
    return j;
  }
  // A pet's age, worked out from the date of birth when there is one, otherwise the typed age.
  const todayISO = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  function ageFromDob(dob) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dob || ''); if (!m) return '';
    const t = /^(\d{4})-(\d{2})-(\d{2})$/.exec(todayISO()); if (!t) return '';
    let months = (+t[1] - +m[1]) * 12 + (+t[2] - +m[2]);
    if (+t[3] < +m[3]) months -= 1;
    if (months < 0) return '';
    const y = Math.floor(months / 12), mo = months % 12;
    const yr = y ? y + (y === 1 ? ' year' : ' years') : '';
    const mn = mo ? mo + (mo === 1 ? ' month' : ' months') : '';
    return (yr && mn) ? yr + ' ' + mn : (yr || mn || 'Under a month old');
  }
  const petAge = (p) => ageFromDob(p.dateOfBirth) || p.age || '';
  function birthDate(dob) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dob || '');
    if (!match || +match[1] < 1) return null;
    const date = new Date(dob + 'T12:00:00Z');
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== dob || dob > todayISO()) return null;
    return { date, year: +match[1], month: +match[2], day: +match[3] };
  }
  const birthDateText = (dob) => {
    const birth = birthDate(dob);
    return birth ? new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' }).format(birth.date) : 'Not provided';
  };


  const careRows = (p) => {
    const rows = [['Breed', p.breed], ['Dietary requirements', p.diet], ['Medication', medicationText(p)], ['Likes', p.likes], ['Dislikes', p.dislikes]].filter((r) => r[1]);
    return rows.length ? `<dl class="pp-care">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>` : '';
  };

  // ----- Register your pet -----
  const reg = $('[data-account-form="registration"]');
  if (reg) {
    fillSelects(reg); watchTurnstile(reg);
    reg.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (reg.password.value !== reg.confirm.value) return status(reg, 'Those passwords do not match.', 'error');
      const btn = $('button[type="submit"]', reg); btn.disabled = true;
      let token = turnstileToken(reg);
      if (!token && hasTurnstile(reg)) { status(reg, 'Just checking you’re human…'); token = await turnstileReady(reg); }
      if (!token && hasTurnstile(reg)) { status(reg, securityCheckFailed, 'error'); btn.disabled = false; return; }
      status(reg, 'Registering…');
      try {
        await api('/register', { method: 'POST', body: {
          name: reg.name.value, email: reg.email.value, phone: reg.phone ? reg.phone.value : '', password: reg.password.value,
          pet: { name: reg.petName.value, species: reg.species.value, age: reg.age.value, notes: reg.notes ? reg.notes.value : '' },
          turnstile: token,
        } });
        location.href = 'account.html';
      } catch (err) { status(reg, err.message, 'error'); btn.disabled = false; if (window.turnstile) try { window.turnstile.reset(); } catch (x) { /* no widget */ } }
    });
  }

  // ----- Sign in -----
  const login = $('[data-account-form="login"]');
  if (login) {
    watchTurnstile(login);
    login.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('button[type="submit"]', login); btn.disabled = true;
      let token = turnstileToken(login);
      if (!token && hasTurnstile(login)) { status(login, 'Just checking you’re human…'); token = await turnstileReady(login); }
      if (!token && hasTurnstile(login)) { status(login, securityCheckFailed, 'error'); btn.disabled = false; return; }
      status(login, 'Signing in…');
      try {
        const r = await api('/login', { method: 'POST', body: { email: login.email.value, password: login.password.value, turnstile: token } });
        // Coming from the homepage booking flow (login.html?next=book.html): carry on with the saved slot.
        // Pet Diary links (emails, bookmarks) return to the diary after signing in. Only these exact shapes are accepted.
        const next = new URLSearchParams(location.search).get('next') || '';
        const diaryNext = /^pet-diary\.html(\?pet=[A-Za-z0-9_-]{1,80})?$/.test(next) ? next : null;
        const staffNext = /^admin-diary\.html(#[A-Za-z0-9=?&_-]{0,200})?$/.test(next) ? next : null;
        location.href = r.isAdmin ? (staffNext || diaryNext || 'admin.html') : next === 'book.html' ? 'book.html' : diaryNext || 'account.html';
      } catch (err) { status(login, err.message, 'error'); btn.disabled = false; if (window.turnstile) try { window.turnstile.reset(); } catch (x) { /* no widget */ } }
    });
  }

  // ----- Forgotten password: email a one-time reset link -----
  // The answer is the same whether or not the address has an account (the API never says).
  const forgot = $('[data-account-form="forgot"]');
  if (forgot) {
    watchTurnstile(forgot);
    forgot.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('button[type="submit"]', forgot); btn.disabled = true;
      let token = turnstileToken(forgot);
      if (!token && hasTurnstile(forgot)) { status(forgot, 'Just checking you’re human…'); token = await turnstileReady(forgot); }
      if (!token && hasTurnstile(forgot)) { status(forgot, securityCheckFailed, 'error'); btn.disabled = false; return; }
      status(forgot, 'Sending…');
      try {
        await api('/password-reset', { method: 'POST', body: { email: forgot.email.value, turnstile: token } });
        status(forgot, 'If that address has an account, we’ve emailed it a link to choose a new password. It works for 60 minutes — check your junk folder if it hasn’t arrived in a few minutes.', 'ok');
      } catch (err) { status(forgot, err.message, 'error'); btn.disabled = false; if (window.turnstile) try { window.turnstile.reset(); } catch (x) { /* no widget */ } }
    });
  }

  // ----- Reset password: the link's token is in the URL fragment (never sent to the web server) -----
  const reset = $('[data-account-form="reset"]');
  if (reset) {
    const resetToken = new URLSearchParams(location.hash.slice(1)).get('token') || '';
    if (!resetToken) { status(reset, 'This page needs the link from your reset email. Ask for a new one on the forgotten-password page.', 'error'); $('button[type="submit"]', reset).disabled = true; }
    reset.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (reset.password.value !== reset.confirm.value) { status(reset, 'The two passwords don’t match.', 'error'); reset.confirm.focus(); return; }
      const btn = $('button[type="submit"]', reset); btn.disabled = true;
      status(reset, 'Saving…');
      try {
        await api('/password-reset/confirm', { method: 'POST', body: { token: resetToken, password: reset.password.value } });
        history.replaceState(null, '', location.pathname); // the link is spent; drop it from the address bar
        reset.innerHTML = '<p class="form-status ok" role="status">Your password has been changed.</p><a class="btn" href="login.html" style="display:block;text-align:center">Sign in</a>';
      } catch (err) {
        const expired = /expired|already been used/.test(err.message);
        status(reset, err.message, 'error');
        if (expired) reset.insertAdjacentHTML('beforeend', '<p class="account-switch"><a href="forgot-password.html">Email me a new link</a></p>');
        else btn.disabled = false;
      }
    });
  }

  // ----- Shared portal chrome -----
  // On a phone the account sidebar becomes a slim bar with a burger, like the public site's menu,
  // instead of stacking every link down the screen. Built here so no page markup has to change.
  (function mobileNav() {
    const side = $('.pp-side'); if (!side) return;
    const nav = $('nav', side); if (!nav || $('.pp-burger', side)) return;
    if (!nav.id) nav.id = 'pp-account-nav';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'menu-toggle pp-burger';
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-controls', nav.id);
    btn.setAttribute('aria-label', 'Account menu');
    btn.innerHTML = '<span></span><span></span><span></span><b>Menu</b>';
    side.insertBefore(btn, nav);
    const setOpen = (open) => { side.classList.toggle('pp-nav-open', open); btn.setAttribute('aria-expanded', String(open)); };
    btn.addEventListener('click', () => setOpen(!side.classList.contains('pp-nav-open')));
    nav.addEventListener('click', (e) => { if (e.target.closest('a, button')) setOpen(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && side.classList.contains('pp-nav-open')) { setOpen(false); btn.focus(); } });
    window.addEventListener('resize', () => { if (window.innerWidth > 760) setOpen(false); });
  })();

  async function signOut() { try { await api('/logout', { method: 'POST' }); } catch (e) { /* already out */ } try { if (window.indexedDB) indexedDB.deleteDatabase('ppc-diary'); } catch (e) { /* ignore */ } location.href = 'login.html'; }
  document.addEventListener('click', (e) => { const b = e.target.closest('[data-signout]'); if (b) { e.preventDefault(); signOut(); } });

  const petCard = (p, editable) => `
    <article class="pp-card pp-pet" data-pet="${esc(p.id)}">
      <div class="pp-card-head"><span class="pp-avatar" aria-hidden="true">${esc((p.name || '?').slice(0, 1).toUpperCase())}</span>
        <div><h3>${esc(p.name)}</h3><p class="pp-sub">${esc(p.species)} · ${esc(petAge(p) || 'age not given')}</p></div></div>
      ${p.notes ? `<p class="pp-notes">${esc(p.notes)}</p>` : ''}
      ${careRows(p)}
      <dl class="pp-facts"><div><dt>Registered</dt><dd>${when(p.createdAt)}</dd></div><div><dt>Updated</dt><dd>${when(p.updatedAt)}</dd></div></dl>
      ${editable ? `<button class="pp-btn ghost" type="button" data-edit-pet="${esc(p.id)}">Edit details</button>` : ''}
    </article>`;
  const telHref = (v) => 'tel:' + esc(String(v).replace(/[^\d+]/g, ''));
  const ownerCard = (o) => `
    <article class="pp-card pp-owner">
      <p class="pp-eyebrow">Owner</p>
      <div class="pp-owner-head">${o.photoUrl ? `<img src="${imgUrl(o.photoUrl)}" alt="">` : ''}<h3>${esc(o.name)}</h3></div>
      <dl class="pp-facts"><div><dt>Email</dt><dd><a href="mailto:${esc(o.email)}">${esc(o.email)}</a></dd></div>${o.phone ? `<div><dt>Mobile</dt><dd><a href="${telHref(o.phone)}">${esc(o.phone)}</a>${o.whatsapp ? '<span class="pp-pill-wa">WhatsApp</span>' : ''}</dd></div>` : ''}${o.workPhone ? `<div><dt>Work number</dt><dd><a href="${telHref(o.workPhone)}">${esc(o.workPhone)}</a>${o.workExt ? ' · ext. ' + esc(o.workExt) : ''}</dd></div>` : ''}${o.address ? `<div><dt>Home address</dt><dd>${esc(o.address)}</dd></div>` : ''}<div><dt>Birthday cards</dt><dd>${o.birthdayCards ? 'Requested · subject to 12-month eligibility' : 'Not requested'}</dd></div><div><dt>Birthday emails</dt><dd>${o.birthdayEmails === false ? 'Off' : 'On'}</dd></div><div><dt>Private diary photos</dt><dd>${o.diaryPhotos ? 'Permitted' : 'Not permitted'}</dd></div><div><dt>Online photos</dt><dd>${o.onlinePhotos ? 'Permitted' : 'Not permitted'}</dd></div><div><dt>Member since</dt><dd>${when(o.memberSince)}</dd></div>${o.lastLoginAt ? `<div><dt>Last sign-in</dt><dd>${when(o.lastLoginAt)}</dd></div>` : ''}</dl>
      ${(o.emergencyName || o.emergencyPhone || o.emergencyRelationship) ? `<dl class="pp-emergency"><dt>Emergency contact</dt><dd>${esc(emergencyLine(o) || '—')}${o.emergencyPhone ? `<small><a href="${telHref(o.emergencyPhone)}">${esc(o.emergencyPhone)}</a></small>` : ''}</dd></dl>` : ''}
    </article>`;

  // ----- Photos and the diary (shared) -----
  const stamp = (ms) => new Date(ms).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const imgUrl = (u) => API + u;
  async function loadPetExtras(petId) {
    const [ph, di] = await Promise.all([api('/pets/' + petId + '/photos'), api('/pets/' + petId + '/diary')]);
    return { photos: ph.photos, entries: di.entries };
  }
  const photoStrip = (photos, admin) => photos.length ? `<div class="pp-photos">${photos.map((p) => `<figure class="pp-photo"><img src="${imgUrl(p.url)}" alt="${esc(p.caption || 'Photo')}" loading="lazy">${p.caption ? `<figcaption>${esc(p.caption)}</figcaption>` : ''}${admin ? `<button type="button" class="pp-x" data-del-photo="${esc(p.id)}" aria-label="Remove photo">×</button>` : ''}</figure>`).join('')}</div>` : (admin ? '' : '<p class="pp-empty">No photos yet — they appear here after a visit.</p>');
  const diaryList = (entries, admin) => entries.length ? `<ol class="pp-timeline">${entries.map((e) => `<li><time datetime="${new Date(e.createdAt).toISOString()}">${stamp(e.createdAt)}</time><p>${esc(e.text)}</p>${e.photoUrl ? `<img src="${imgUrl(e.photoUrl)}" alt="" loading="lazy">` : ''}<small>${esc(e.by)}${admin ? ` · <button type="button" class="pp-link" data-del-entry="${esc(e.id)}">Remove</button>` : ''}</small></li>`).join('')}</ol>` : '<p class="pp-empty">No diary entries yet.</p>';
  // Downsize in the browser so a phone photo lands as a ~150 KB JPEG, not a 6 MB one.
  function shrink(file, max = 1200) {
    return new Promise((resolve, reject) => {
      const img = new Image(); const url = URL.createObjectURL(file);
      img.onload = () => { URL.revokeObjectURL(url); const r = Math.min(1, max / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * r); c.height = Math.round(img.height * r); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); resolve(c.toDataURL('image/jpeg', 0.82)); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That file is not an image we can read.')); };
      img.src = url;
    });
  }

  // ----- Your pets (customer dashboard) -----
  const account = $('[data-portal="account"]');
  if (account) {
    (async () => {
      let d;
      try { d = await api('/me'); } catch (err) { location.href = 'login.html'; return; }
      if (d.isAdmin) { $('[data-admin-link]').hidden = false; document.querySelectorAll('[data-admin-reports]').forEach(n => n.hidden = false); }
      const opts = d.options || {};
      const PAGE = 6;
      const photosByPet = new Map(); // petId → [{id,url,caption,createdAt}] newest first
      const state = { selected: null, showAll: false };
      const firstName = (o) => o.firstName || String(o.name || '').trim().split(/\s+/)[0] || 'there';
      const initial = (s) => esc((s || '?').trim().slice(0, 1).toUpperCase());
      // "24 Sept 2026 · 10:42" in UK time, whatever the viewer's device is set to.
      const ukDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/London' });
      const ukTime = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Europe/London' });
      const ukStamp = (ms) => ukDate.format(new Date(ms)) + ' · ' + ukTime.format(new Date(ms));
      const possessive = (n) => n + (/s$/i.test(n) ? '’' : '’s');
      const petPhotos = (id) => photosByPet.get(id) || [];
      const heroPhoto = (p) => p.profilePhotoUrl ? { url: p.profilePhotoUrl, caption: '' } : (petPhotos(p.id)[0] || null);
      // One Pet Diary card per pet (latest photo + time). The full diary is its own page: pet-diary.html?pet=…
      let diarySummary = null;
      async function loadDiarySummary() {
        try { diarySummary = (await api('/me/diary-summary')).pets; } catch (e) { diarySummary = []; }
        for (const s of diarySummary) photosByPet.set(s.pet.id, s.latestPhoto ? [{ id: s.latestPhoto.id, url: s.latestPhoto.thumbUrl, caption: '', createdAt: s.latestAt }] : []);
      }

      // --- selection + URL ---
      const petFromUrl = () => new URLSearchParams(location.search).get('pet');
      function select(id, { push = true } = {}) {
        const p = d.pets.find((x) => x.id === id) || d.pets[0] || null;
        state.selected = p ? p.id : null; state.showAll = false;
        const u = new URL(location.href);
        if (p) u.searchParams.set('pet', p.id); else u.searchParams.delete('pet');
        if (u.href !== location.href) history[push ? 'pushState' : 'replaceState']({ pet: state.selected }, '', u);
        renderPets(); renderDiary();
      }
      window.addEventListener('popstate', () => { const p = d.pets.find((x) => x.id === petFromUrl()); state.selected = p ? p.id : (d.pets[0] ? d.pets[0].id : null); state.showAll = false; renderPets(); renderDiary(); });

      // --- owner ---
      const setText = (sel, v) => { const el = $(sel, account); if (el) el.textContent = v; };
      const setValue = (sel, v, empty) => { const el = $(sel, account); if (!el) return; el.textContent = v || empty; el.classList.toggle('is-empty', !v); };
      const personIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
      const avatarHtml = (o) => (o.photoUrl ? `<img src="${imgUrl(o.photoUrl)}?v=${esc(o.photoId)}" alt="${esc(o.name)}">` : personIcon);
      const dash = (v) => (v ? esc(v) : '<span class="is-empty">—</span>');
      function renderOwner() {
        const o = d.owner;
        setText('[data-owner-first]', firstName(o)); setText('[data-owner-fullname]', o.name);
        $('[data-owner-avatar]', account).innerHTML = avatarHtml(o);
        const em = emergencyLine(o);
        $('[data-owner-details]', account).innerHTML = `
          <div><dt>Email address</dt><dd>${dash(o.email)}</dd></div>
          <div><dt>Mobile number</dt><dd>${dash(o.phone)}${o.phone && o.whatsapp ? '<span class="pp-pill-wa">WhatsApp</span>' : ''}</dd></div>
          <div><dt>Work number</dt><dd>${dash(workText(o))}</dd></div>
          <div><dt>Home address</dt><dd>${dash(o.address)}</dd></div>
          <div><dt>Emergency contact</dt><dd>${em || o.emergencyPhone ? `${em ? esc(em) : ''}${o.emergencyPhone ? `<span class="pp-line2">${esc(o.emergencyPhone)}</span>` : ''}` : '<span class="is-empty">—</span>'}</dd></div>
          <div><dt>Birthday cards</dt><dd>${o.birthdayCards ? 'Requested · subject to 12-month eligibility' : 'Not requested'}</dd></div><div><dt>Birthday emails</dt><dd>${o.birthdayEmails === false ? 'Off' : 'On'}</dd></div><div><dt>Private diary photos</dt><dd>${o.diaryPhotos ? 'Permitted' : 'Not permitted'}</dd></div><div><dt>Online photos</dt><dd>${o.onlinePhotos ? 'Permitted' : 'Not permitted'}</dd></div>`;
        document.title = 'Your pets | Palmer’s Pet Care';
      }

      // Saved independently of contact details; failed requests retain entered choices.
      const preferences = $('[data-preferences-form]', account);
      const preferenceKeys = ['diaryPhotos', 'diaryEmails', 'onlinePhotos', 'birthdayCards', 'birthdayEmails'];
      for (const key of preferenceKeys) preferences.elements[key].checked = d.owner[key] === true;
      preferences.addEventListener('submit', async (e) => {
        e.preventDefault(); const button = preferences.querySelector('[type=submit]'); if (button.disabled) return;
        button.disabled = true; status(preferences, 'Saving…');
        try { const body = Object.fromEntries(preferenceKeys.map(key => [key, preferences.elements[key].checked])); const r = await api('/me', { method: 'PATCH', body }); d.owner = { ...d.owner, ...r.owner }; renderOwner(); status(preferences, 'Your preferences have been saved.', 'ok'); }
        catch (err) { status(preferences, err.message, 'error'); }
        finally { button.disabled = false; }
      });

      // --- pets card ---
      const chevron = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
      const pencil = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M13.5 6.5l3 3" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>';
      const chip = (p) => { const h = heroPhoto(p); return `
        <button type="button" role="tab" class="pp-chip" data-select-pet="${esc(p.id)}" aria-selected="${p.id === state.selected}" id="chip-${esc(p.id)}" aria-controls="profile-panel">
          ${h ? `<img class="pp-chip-thumb" src="${imgUrl(h.url)}" alt="">` : `<span class="pp-chip-thumb" aria-hidden="true">${initial(p.name)}</span>`}
          <span class="pp-chip-text"><strong>${esc(p.name)}</strong><span>${esc(p.species)}</span></span>${chevron}
        </button>`; };
      const value = (v) => v ? `<p class="pp-value">${esc(v)}</p>` : '<p class="pp-value is-empty">—</p>';
      // The customer knows their own pet, so the card lists which details we hold, not the details.
      const checklist = (p) => [
        ['Breed', p.breed], ['Feeding routine', p.diet], ['Personality & care notes', p.notes],
        ['Medication', medicationText(p)], ['Likes', p.likes], ['Dislikes', p.dislikes],
      ].map(([label, v]) => `<div><dt>${esc(label)}</dt><dd>${v ? '<span class="yes" role="img" aria-label="Added">✓</span>' : '<span class="no" role="img" aria-label="Not added yet">—</span>'}</dd></div>`).join('');
      const profile = (p) => { const h = heroPhoto(p); return `
        <div class="pp-profile" id="profile-panel" role="tabpanel" aria-labelledby="chip-${esc(p.id)}">
          <div class="pp-photo-block">
            ${h ? `<img class="pp-profile-photo" src="${imgUrl(h.url)}" alt="${esc(p.profilePhotoUrl ? p.name + '’s profile photo' : (h.caption ? h.caption + ' — ' + p.name : 'Photo of ' + p.name))}">` : `<div class="pp-profile-photo is-placeholder" aria-hidden="true">${initial(p.name)}</div>`}
            <div class="pp-photo-tools">
              <label class="pp-photo-change"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 8h3l2-3h6l2 3h3v11H4z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><circle cx="12" cy="13" r="3.2" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>${p.profilePhotoUrl ? 'Change photo' : 'Add a photo'}<input type="file" accept="image/*,.heic,.heif" data-profile-upload="${esc(p.id)}" hidden></label>
              ${p.profilePhotoUrl ? `<button type="button" class="pp-textlink pp-photo-remove" data-profile-remove="${esc(p.id)}">Remove photo</button>` : ''}
            </div>
            <p class="pp-photo-status" role="status" aria-live="polite" data-profile-status></p>
          </div>
          <div>
            <p class="pp-kicker">Pet profile</p>
            <h3>${esc(p.name)}</h3>
            <p class="pp-profile-age">${petAge(p) ? esc(petAge(p)) : '<span class="is-empty">Age not added yet</span>'}</p>
            <dl class="pp-checklist">${checklist(p)}</dl>
            <div class="pp-profile-actions">
              <button type="button" class="pp-primary" data-edit-pet="${esc(p.id)}">${pencil}Edit ${esc(possessive(p.name))} details</button>
              <button type="button" class="pp-textlink" data-remove-pet="${esc(p.id)}">Remove pet</button>
            </div>
          </div>
        </div>`; };
      function renderPets() {
        const count = $('[data-pet-count]', account); count.textContent = d.pets.length; count.setAttribute('aria-label', d.pets.length + (d.pets.length === 1 ? ' pet' : ' pets'));
        $('[data-chips]', account).innerHTML = d.pets.map(chip).join('');
        const sel = d.pets.find((x) => x.id === state.selected);
        $('[data-profile]', account).innerHTML = sel ? profile(sel) : `
          <div class="pp-empty-state"><h3>No pets yet</h3><p>Add your first pet and we’ll keep their details, feeding routine and photo diary here.</p><button type="button" class="pp-primary" data-add-pet>Add a pet</button></div>`;
      }

      // --- photo diary ---
      const photoCard = (ph, petName) => `
        <figure class="pp-photo-card">
          <button type="button" class="pp-photo-btn" data-open-photo="${esc(ph.id)}"><img src="${imgUrl(ph.url)}" alt="${esc(ph.caption || 'Photo of ' + petName)}" loading="lazy"></button>
          <figcaption><time datetime="${new Date(ph.createdAt).toISOString()}">${ukStamp(ph.createdAt)}</time>${ph.caption ? `<strong>${esc(ph.caption)}</strong>` : ''}</figcaption>
        </figure>`;
      function renderDiary() {
        const host = $('[data-diary-cards]', account); if (!host) return;
        if (!d.pets.length) { host.innerHTML = '<p class="pp-diary-note">Add a pet to start their Pet Diary.</p>'; return; }
        if (!diarySummary) return;
        const R = window.PetDiaryRender, byPet = new Map(diarySummary.map((x) => [x.pet.id, x]));
        host.innerHTML = d.pets.map((p) => {
          const s = byPet.get(p.id) || {}, name = esc(p.name), href = 'pet-diary.html?pet=' + encodeURIComponent(p.id);
          const latest = s.latestAt ? `Latest update ${esc(ukStamp(s.latestAt))}` : 'No updates yet — photos appear here during care visits.';
          const counts = s.entries ? `${s.entries} ${s.entries === 1 ? 'update' : 'updates'} · ${s.photos} ${s.photos === 1 ? 'photo' : 'photos'}` : '';
          return `<article class="pd-access-card">
            <div class="pd-access-media">${s.latestPhoto ? `<img src="${imgUrl(s.latestPhoto.thumbUrl)}" alt="Latest diary photo of ${name}" loading="lazy">` : `<span class="pd-access-art">${R ? R.I.paw : ''}</span>`}
              <span class="pd-access-avatar">${p.profilePhotoUrl ? `<img src="${imgUrl(p.profilePhotoUrl)}" alt="">` : initial(p.name)}</span></div>
            <div class="pd-access-body"><h3>${esc(possessive(p.name))} Pet Diary</h3><p>${latest}</p>${counts ? `<p>${counts}</p>` : ''}
              <a class="pd-btn" href="${href}" aria-label="View ${esc(possessive(p.name))} Pet Diary">View Pet Diary</a></div></article>`;
        }).join('');
      }

      // --- modals ---
      const dlg = (name) => $(`[data-modal="${name}"]`, account);
      let opener = null;
      function openDialog(name, from) { opener = from || document.activeElement; const el = dlg(name); const err = $('[data-error]', el); if (err) err.textContent = ''; el.showModal(); }
      function closeDialog(el) { el.close(); if (opener && opener.isConnected) opener.focus(); opener = null; }
      account.addEventListener('click', (e) => {
        const c = e.target.closest('[data-close]'); if (c) { closeDialog(c.closest('dialog')); return; }
        const dialog = e.target.closest('dialog'); if (dialog && e.target === dialog) closeDialog(dialog); // backdrop click
      });
      account.querySelectorAll('dialog').forEach((el) => el.addEventListener('cancel', (e) => { e.preventDefault(); closeDialog(el); }));
      const fail = (form, msg) => { $('[data-error]', form).textContent = msg; };
      const busy = (form, on) => { const b = $('[data-submit]', form); b.disabled = on; };
      function validate(form) {
        let first = null;
        form.querySelectorAll('[required]').forEach((el) => { const bad = !el.value.trim(); el.setAttribute('aria-invalid', bad ? 'true' : 'false'); if (bad && !first) first = el; });
        if (first) { first.focus(); fail(form, 'Please fill in the highlighted fields.'); return false; }
        return true;
      }

      // Pet add / edit
      const petForm = $('[data-pet-form]', account); fillSelects(petForm);
      // Show the worked-out age beside the date of birth as it is typed, and grey the age box out.
      const ageHint = $('[data-age-hint]', account);
      function syncAge() {
        const a = ageFromDob(petForm.dateOfBirth.value);
        petForm.age.disabled = !!petForm.dateOfBirth.value;
        if (a) { ageHint.textContent = 'That makes ' + a + ' today, and it will keep itself up to date.'; ageHint.hidden = false; }
        else if (petForm.dateOfBirth.value) { ageHint.textContent = 'That date does not look right.'; ageHint.hidden = false; }
        else { ageHint.hidden = true; }
      }
      petForm.dateOfBirth.addEventListener('input', syncAge);
      function openPetModal(p, from) {
        petForm.reset(); petForm.querySelectorAll('[aria-invalid]').forEach((el) => el.removeAttribute('aria-invalid'));
        petForm.dataset.petId = p ? p.id : '';
        $('[data-pet-modal-title]', account).textContent = p ? `Edit ${possessive(p.name)} details` : 'Add a pet';
        $('[data-submit]', petForm).textContent = p ? 'Save changes' : 'Add pet';
        petForm.dateOfBirth.value = p ? (p.dateOfBirth || '') : '';
        if (p) { petForm.name.value = p.name; petForm.species.value = p.species; petForm.age.value = p.age; petForm.breed.value = p.breed || ''; petForm.diet.value = p.diet || ''; petForm.notes.value = p.notes || ''; petForm.medication.value = p.medication || ''; petForm.medicationFrequency.value = p.medicationFrequency || ''; petForm.likes.value = p.likes || ''; petForm.dislikes.value = p.dislikes || ''; }
        $('.pp-more', petForm).open = !!(p && (p.medication || p.likes || p.dislikes));
        syncAge();
        setPetPhoto(null, p);
        openDialog('pet', from); petForm.name.focus();
      }
      // Pet photo in the add / edit form: held in the browser until the pet is saved, then sent to the
      // same profile-photo route the pet card uses (server sniffs type, crops to 800px, strips metadata).
      const pawIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="7" cy="9" r="1.8" fill="currentColor"/><circle cx="10.5" cy="5.8" r="1.8" fill="currentColor"/><circle cx="14.5" cy="5.8" r="1.8" fill="currentColor"/><circle cx="18" cy="9" r="1.8" fill="currentColor"/><path d="M12.5 11c-2.6 0-5.5 3.6-5.5 6 0 1.7 1.3 2.5 2.8 2.5 1.2 0 1.8-.6 2.7-.6s1.5.6 2.7.6c1.5 0 2.8-.8 2.8-2.5 0-2.4-2.9-6-5.5-6z" fill="currentColor"/></svg>';
      let petPhotoFile = null; let petPhotoUrl = '';
      const petPhotoStatus = (text, kind) => { const el = $('[data-pet-photo-status]', petForm); el.textContent = text; el.className = 'pp-photo-status' + (kind ? ' ' + kind : ''); };
      function setPetPhoto(file, p) {
        if (petPhotoUrl) { URL.revokeObjectURL(petPhotoUrl); petPhotoUrl = ''; }
        petPhotoFile = file;
        const preview = $('[data-pet-photo-preview]', petForm);
        if (file) { petPhotoUrl = URL.createObjectURL(file); preview.innerHTML = `<img src="${petPhotoUrl}" alt="">`; const img = $('img', preview); img.onerror = () => { preview.innerHTML = pawIcon; }; }
        else preview.innerHTML = p && p.profilePhotoUrl ? `<img src="${imgUrl(p.profilePhotoUrl)}" alt="">` : pawIcon;
        const hasPhoto = file || (p && p.profilePhotoUrl);
        $('[data-pet-upload-label]', petForm).textContent = hasPhoto ? 'Drag and drop a new photo here' : 'Drag and drop a photo here';
        $('[data-pet-upload-sub]', petForm).textContent = hasPhoto ? 'or click to choose a different file' : 'or click to choose a file';
        petPhotoStatus(file ? (file.name ? file.name + ' — ' : '') + 'saved when you press ' + $('[data-submit]', petForm).textContent : '');
      }
      function takePetPhoto(file) {
        if (!file) return;
        if (!/^image\//.test(file.type) && !/\.(hei[cf]|jpe?g|png|webp|gif)$/i.test(file.name || '')) { petPhotoStatus('That file isn’t a photo. Please choose a JPG, PNG or HEIC image.', 'error'); return; }
        if (file.size > 10 * 1024 * 1024) { petPhotoStatus('That photo is over 10 MB. Please choose a smaller one.', 'error'); return; }
        const id = petForm.dataset.petId; setPetPhoto(file, id ? d.pets.find((x) => x.id === id) : null);
      }
      $('[data-pet-upload]', petForm).addEventListener('change', (e) => {
        const input = e.target; const file = input.files && input.files[0]; input.value = ''; takePetPhoto(file);
      });
      // Drag and drop: the zone highlights while a file is over it. Drops anywhere else in the pet
      // form are swallowed so a missed drop can't make the browser open the image and leave the page.
      const dropzone = $('[data-pet-dropzone]', petForm); let dragDepth = 0;
      dropzone.addEventListener('dragenter', (e) => { e.preventDefault(); dragDepth++; dropzone.classList.add('is-dragover'); });
      dropzone.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) dropzone.classList.remove('is-dragover'); });
      dlg('pet').addEventListener('dragover', (e) => { e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = dropzone.contains(e.target) ? 'copy' : 'none'; });
      dlg('pet').addEventListener('drop', (e) => {
        e.preventDefault(); dragDepth = 0; dropzone.classList.remove('is-dragover');
        if (dropzone.contains(e.target)) takePetPhoto(e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]);
      });
      // Returns '' on success (or nothing to send), otherwise a message to show on the pet card.
      async function savePetPhoto(petId, petName) {
        if (!petPhotoFile) return '';
        try { const r = await uploadPhoto('/me/pets/' + encodeURIComponent(petId) + '/profile-photo', petPhotoFile); applyPet(r.pet); return ''; }
        catch (err) { return petName + ' was saved, but the photo didn’t upload: ' + err.message; }
        finally { setPetPhoto(null, null); }
      }
      petForm.addEventListener('submit', async (e) => {
        e.preventDefault(); if (!validate(petForm)) return;
        petForm.medication.removeAttribute('aria-invalid'); petForm.age.removeAttribute('aria-invalid');
        if (!petForm.dateOfBirth.value && !petForm.age.value.trim()) { petForm.age.setAttribute('aria-invalid', 'true'); petForm.age.focus(); fail(petForm, 'Please give your pet’s age, or their date of birth.'); return; }
        if (petForm.medicationFrequency.value && !petForm.medication.value.trim()) { $('.pp-more', petForm).open = true; petForm.medication.setAttribute('aria-invalid', 'true'); petForm.medication.focus(); fail(petForm, 'Please enter the medication name, or set how often to “Not on medication”.'); return; }
        const body = { name: petForm.name.value, species: petForm.species.value, age: petForm.dateOfBirth.value ? '' : petForm.age.value, dateOfBirth: petForm.dateOfBirth.value, breed: petForm.breed.value, notes: petForm.notes.value, diet: petForm.diet.value, medication: petForm.medication.value, medicationFrequency: petForm.medicationFrequency.value, likes: petForm.likes.value, dislikes: petForm.dislikes.value };
        busy(petForm, true); fail(petForm, '');
        try {
          const id = petForm.dataset.petId;
          if (id) { const r = await api('/me/pets/' + encodeURIComponent(id), { method: 'PATCH', body }); const i = d.pets.findIndex((x) => x.id === id); d.pets[i] = { ...d.pets[i], ...r.pet }; if (petPhotoFile) petPhotoStatus('Uploading photo…'); const photoErr = await savePetPhoto(id, r.pet.name || body.name); closeDialog(dlg('pet')); renderPets(); renderDiary(); if (photoErr) photoStatus(photoErr, 'error'); }
          else { const r = await api('/me/pets', { method: 'POST', body }); d.pets.push(r.pet); photosByPet.set(r.pet.id, []); if (petPhotoFile) petPhotoStatus('Uploading photo…'); const photoErr = await savePetPhoto(r.pet.id, r.pet.name || body.name); closeDialog(dlg('pet')); select(r.pet.id); if (photoErr) photoStatus(photoErr, 'error'); }
        } catch (err) { fail(petForm, err.message); }
        finally { busy(petForm, false); }
      });

      // Remove pet
      const confirmForm = $('[data-confirm-form]', account);
      confirmForm.addEventListener('submit', async (e) => {
        e.preventDefault(); const id = confirmForm.dataset.petId; if (!id) return;
        busy(confirmForm, true); fail(confirmForm, '');
        try { await api('/me/pets/' + encodeURIComponent(id), { method: 'DELETE' }); d.pets = d.pets.filter((x) => x.id !== id); photosByPet.delete(id); closeDialog(dlg('confirm')); select(d.pets[0] ? d.pets[0].id : null); }
        catch (err) { fail(confirmForm, err.message); }
        finally { busy(confirmForm, false); }
      });

      // Owner edit
      const ownerForm = $('[data-owner-form]', account);
      ownerForm.addEventListener('submit', async (e) => {
        e.preventDefault(); if (!validate(ownerForm)) return;
        ownerForm.workExt.removeAttribute('aria-invalid');
        if (ownerForm.workExt.value && !/^\d{1,6}$/.test(ownerForm.workExt.value)) { ownerForm.workExt.setAttribute('aria-invalid', 'true'); ownerForm.workExt.focus(); fail(ownerForm, 'The extension should be digits only, up to 6.'); return; }
        const body = { name: ownerForm.name.value, phone: ownerForm.phone.value, whatsapp: ownerForm.whatsapp.checked, workPhone: ownerForm.workPhone.value, workExt: ownerForm.workExt.value, address: ownerForm.address.value, emergencyName: ownerForm.emergencyName.value, emergencyRelationship: ownerForm.emergencyRelationship.value, emergencyPhone: ownerForm.emergencyPhone.value };
        busy(ownerForm, true); fail(ownerForm, '');
        try { const r = await api('/me', { method: 'PATCH', body }); d.owner = { ...d.owner, ...r.owner }; closeDialog(dlg('owner')); renderOwner(); }
        catch (err) { fail(ownerForm, err.message); }
        finally { busy(ownerForm, false); }
      });

      // Lightbox
      function openLightbox(photoId, from) {
        const sel = d.pets.find((x) => x.id === state.selected); const ph = petPhotos(state.selected).find((x) => x.id === photoId); if (!ph) return;
        const el = dlg('lightbox'); const img = $('[data-lightbox-img]', el);
        img.src = imgUrl(ph.url); img.alt = ph.caption || ('Photo of ' + (sel ? sel.name : 'your pet'));
        $('[data-lightbox-time]', el).textContent = ukStamp(ph.createdAt); $('[data-lightbox-caption]', el).textContent = ph.caption || '';
        openDialog('lightbox', from);
      }

      // Profile photos: the browser sends the original file; the server sniffs the type, square-crops to 800px and strips metadata.
      const photoStatus = (text, kind) => { const el = $('[data-profile-status]', account); if (el) { el.textContent = text; el.className = 'pp-photo-status' + (kind ? ' ' + kind : ''); } };
      const applyPet = (pet) => { const i = d.pets.findIndex((x) => x.id === pet.id); if (i >= 0) d.pets[i] = { ...d.pets[i], ...pet }; };
      const ownerPhotoStatus = (text, kind) => { const el = $('[data-owner-photo-status]', account); if (el) { el.textContent = text; el.className = 'pp-photo-status' + (kind ? ' ' + kind : ''); } };
      function renderOwnerPhotoField() { const o = d.owner; $('[data-owner-photo-preview]', account).innerHTML = avatarHtml(o); $('[data-owner-upload-label]', account).textContent = o.photoUrl ? 'Replace photo' : 'Upload a photo'; $('[data-owner-photo-remove]', account).hidden = !o.photoUrl; }
      account.addEventListener('change', async (e) => {
        const ownerInput = e.target.closest('[data-owner-upload]');
        if (ownerInput && ownerInput.files && ownerInput.files[0]) {
          const file = ownerInput.files[0]; ownerInput.value = '';
          try { ownerPhotoStatus('Uploading photo…'); const r = await uploadPhoto('/me/photo', file); d.owner = { ...d.owner, ...r.owner }; renderOwner(); renderOwnerPhotoField(); ownerPhotoStatus('Photo updated', 'ok'); }
          catch (err) { ownerPhotoStatus(err.message, 'error'); }
          return;
        }
        const input = e.target.closest('[data-profile-upload]'); if (!input || !input.files || !input.files[0]) return;
        const petId = input.dataset.profileUpload; const file = input.files[0]; input.value = '';
        try {
          photoStatus('Uploading photo…');
          const r = await uploadPhoto('/me/pets/' + encodeURIComponent(petId) + '/profile-photo', file);
          applyPet(r.pet); renderPets(); photoStatus('Photo updated', 'ok');
        } catch (err) { photoStatus(err.message, 'error'); }
      });

      // One click handler for the dashboard's controls.
      account.addEventListener('click', (e) => {
        const t = e.target;
        const sp = t.closest('[data-select-pet]'); if (sp) { if (sp.dataset.selectPet !== state.selected) select(sp.dataset.selectPet); return; }
        const add = t.closest('[data-add-pet]'); if (add) { openPetModal(null, add); return; }
        const ed = t.closest('[data-edit-pet]'); if (ed) { openPetModal(d.pets.find((x) => x.id === ed.dataset.editPet), ed); return; }
        const rm = t.closest('[data-remove-pet]'); if (rm) { const p = d.pets.find((x) => x.id === rm.dataset.removePet); if (!p) return; confirmForm.dataset.petId = p.id; account.querySelectorAll('[data-confirm-name]').forEach((n) => { n.textContent = p.name; }); openDialog('confirm', rm); return; }
        const eo = t.closest('[data-edit-owner]'); if (eo) { const o = d.owner; ownerForm.reset(); ownerForm.name.value = o.name; ownerForm.email.value = o.email; ownerForm.phone.value = o.phone || ''; ownerForm.whatsapp.checked = !!o.whatsapp; ownerForm.workPhone.value = o.workPhone || ''; ownerForm.workExt.value = o.workExt || ''; ownerForm.address.value = o.address || ''; ownerForm.emergencyName.value = o.emergencyName || ''; ownerForm.emergencyRelationship.value = o.emergencyRelationship || ''; ownerForm.emergencyPhone.value = o.emergencyPhone || ''; renderOwnerPhotoField(); ownerPhotoStatus(''); openDialog('owner', eo); ownerForm.name.focus(); return; }
        const opr = t.closest('[data-owner-photo-remove]'); if (opr) { (async () => { try { ownerPhotoStatus('Removing…'); const r = await api('/me/photo', { method: 'DELETE' }); d.owner = { ...d.owner, ...r.owner }; renderOwner(); renderOwnerPhotoField(); ownerPhotoStatus('Photo removed', 'ok'); } catch (err) { ownerPhotoStatus(err.message, 'error'); } })(); return; }
        const more = t.closest('[data-show-more]'); if (more) { state.showAll = true; renderDiary(); const grid = $('.pp-diary-grid', account); const cards = grid ? grid.children : []; if (cards[PAGE]) cards[PAGE].querySelector('button').focus(); return; }
        const rp = t.closest('[data-profile-remove]'); if (rp) { (async () => { try { photoStatus('Removing…'); const r = await api('/me/pets/' + encodeURIComponent(rp.dataset.profileRemove) + '/profile-photo', { method: 'DELETE' }); applyPet(r.pet); renderPets(); photoStatus('Photo removed', 'ok'); } catch (err) { photoStatus(err.message, 'error'); } })(); return; }
        const op = t.closest('[data-open-photo]'); if (op) { openLightbox(op.dataset.openPhoto, op); }
      });

      // First paint: owner + pets straight away, photos as soon as they arrive.
      renderOwner();
      const wanted = petFromUrl(); const initialPet = d.pets.find((x) => x.id === wanted) || d.pets[0] || null;
      state.selected = initialPet ? initialPet.id : null;
      select(state.selected, { push: false }); // also writes ?pet= into the URL so a refresh keeps the selection
      await loadDiarySummary();
      renderPets(); renderDiary();
    })();
  }

  // ----- Admin: every customer's card -----
  const admin = $('[data-portal="admin"]');
  if (admin) {
    (async () => {
      let d;
      try { d = await api('/admin/customers'); }
      catch (err) {
        if (err.status === 401 || err.status === 403) { location.href = err.status === 403 ? 'account.html' : 'login.html'; return; }
        $('[data-count]').textContent = 'Unable to load users';
        $('[data-customers]').innerHTML = '<p class="pp-empty" role="alert">The registered-user list could not load. Please refresh to try again.</p>';
        return;
      }
      const extras = new Map(); // petId → { photos, entries }
      $('[data-count]').textContent = d.count + (d.count === 1 ? ' customer' : ' customers');
      const petBlock = (p) => {
        const x = extras.get(p.id);
        return `
        <article class="pp-card pp-pet" data-pet="${esc(p.id)}">
          <div class="pp-card-head">${p.profilePhotoUrl ? `<img class="pp-avatar" src="${imgUrl(p.profilePhotoUrl)}" alt="">` : `<span class="pp-avatar" aria-hidden="true">${esc((p.name || '?').slice(0, 1).toUpperCase())}</span>`}<div><h3>${esc(p.name)}</h3><p class="pp-sub">${esc(p.species)} · ${esc(petAge(p) || 'age not given')}</p></div></div>
          <dl class="pp-care"><div><dt>Date of birth</dt><dd>${birthDate(p.dateOfBirth) ? `<time datetime="${esc(p.dateOfBirth)}">${esc(birthDateText(p.dateOfBirth))}</time>` : 'Not provided'}</dd></div></dl>
          ${p.notes ? `<p class="pp-notes">${esc(p.notes)}</p>` : ''}
          ${careRows(p)}
          <div class="pp-tools">
            <a class="pp-btn" href="admin-diary.html#new?pet=${encodeURIComponent(p.id)}">Add diary entry</a>
            <a class="pp-btn ghost" href="pet-diary.html?pet=${encodeURIComponent(p.id)}">View diary as customer</a>
            <span class="pp-status" data-status="${esc(p.id)}"></span>
          </div>
          <form class="pp-diary-form" data-diary-form="${esc(p.id)}" hidden>
            <textarea name="text" rows="3" maxlength="2000" placeholder="What happened today? The customer will see this with the time it was written." required></textarea>
            <label class="pp-attach">Attach photo <select name="photoId"><option value="">None</option>${(x ? x.photos : []).map((ph) => `<option value="${esc(ph.id)}">${esc(ph.caption || when(ph.createdAt))}</option>`).join('')}</select></label>
            <div class="pp-actions"><button class="pp-btn" type="submit">Add to diary</button><button class="pp-btn ghost" type="button" data-cancel-diary>Cancel</button></div>
          </form>
          ${x ? photoStrip(x.photos, true) : '<p class="pp-empty">Loading…</p>'}
          ${x ? diaryList(x.entries, true) : ''}
        </article>`;
      };
      const customerCard = (c) => `
        <section class="pp-customer" data-customer="${esc(c.id)}">
          ${ownerCard(c)}
          ${c.canDelete && $('#delete-customer-dialog') ? `<div class="pp-tools"><button type="button" class="pp-btn pp-btn-danger" data-delete-customer="${esc(c.id)}">Delete customer</button></div>` : ''}
          ${c.pets.map(petBlock).join('') || '<p class="pp-empty">No pet on record.</p>'}
        </section>`;
      const host = $('[data-customers]');
      const stylesheet = document.createElement('link');
      stylesheet.rel = 'stylesheet'; stylesheet.href = 'admin-users.css?v=20261030-birthdays'; document.head.append(stylesheet);
      const directory = document.createElement('section');
      directory.className = 'pp-user-directory';
      directory.setAttribute('aria-label', 'Registered users');
      host.before(directory);
      const birthdays = document.createElement('section');
      birthdays.className = 'pp-birthdays';
      birthdays.setAttribute('aria-labelledby', 'birthdays-heading');
      document.querySelector('.pp-toolbar').before(birthdays);
      const renderBirthdays = () => {
        const [year, month, day] = todayISO().split('-').map(Number);
        const monthName = new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'Europe/London' }).format(new Date());
        const rows = d.customers.flatMap((owner) => owner.pets.map((pet) => ({ owner, pet, birth: birthDate(pet.dateOfBirth) })))
          .filter(({ birth }) => birth && birth.month === month)
          .sort((a, b) => a.birth.day - b.birth.day || a.pet.name.localeCompare(b.pet.name));
        birthdays.innerHTML = `<div class="pp-birthday-heading"><div><p class="pp-eyebrow">${esc(monthName)} ${year}</p><h2 id="birthdays-heading">Birthdays this month</h2></div><span class="pp-count">${rows.length} ${rows.length === 1 ? 'birthday' : 'birthdays'}</span></div>
          ${rows.length ? `<ul class="pp-birthday-list">${rows.map(({ owner, pet, birth }) => {
            const age = year - birth.year;
            const status = birth.day === day ? 'Today' : birth.day < day ? 'Earlier this month' : 'Coming up';
            return `<li class="pp-birthday-item${birth.day === day ? ' is-today' : ''}"><div class="pp-birthday-date"><strong>${birth.day}</strong><span>${esc(monthName)}</span></div><div class="pp-birthday-details"><h3>${esc(pet.name)}</h3><p>${esc(pet.species || 'Pet')} · ${age ? `Turns ${age} ${age === 1 ? 'year' : 'years'} old` : 'Born this month'}</p><p>Owner: ${esc(owner.name || owner.email || 'Not provided')}</p><p>Card: ${owner.birthdayCards ? 'requested — check care within the preceding 12 months' : 'not requested'} · Birthday email: ${owner.birthdayEmails === false ? 'off' : 'on'}</p></div><div class="pp-birthday-action"><span class="pp-birthday-status">${status}</span><button class="pp-btn ghost" type="button" data-birthday-pet="${esc(pet.id)}">View pet</button></div></li>`;
          }).join('')}</ul>` : '<p class="pp-empty">No pets with a recorded birthday this month.</p>'}`;
      };
      renderBirthdays();
      // Refresh month/today labels when returning to an admin tab left open overnight.
      window.addEventListener('focus', renderBirthdays);
      let query = '';
      const render = () => {
        const needle = query.trim().toLowerCase();
        const rows = d.customers.filter((c) => !needle || [c.name, c.email, c.phone, ...c.pets.map((p) => p.name + ' ' + p.species)].join(' ').toLowerCase().includes(needle));
        $('[data-count]').textContent = (needle ? rows.length + ' of ' : '') + d.customers.length + (d.customers.length === 1 ? ' registered user' : ' registered users');
        directory.innerHTML = `<h2>Registered users</h2><div class="pp-user-table-wrap"><table class="pp-user-table"><caption class="pp-user-caption">${needle ? 'Users matching your search' : 'All registered users, including those without pets'}</caption><thead><tr><th scope="col">Name</th><th scope="col">Email address</th><th scope="col">Pets</th><th scope="col">Details</th></tr></thead><tbody>${rows.map((c, i) => `<tr><th scope="row">${esc(c.name || 'Name not provided')}</th><td>${c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : 'Email not provided'}</td><td>${c.pets.length ? c.pets.map((p) => `${esc(p.name)}${p.species ? ' (' + esc(p.species) + ')' : ''}<small class="pp-pet-dob">Date of birth: ${esc(birthDateText(p.dateOfBirth))}</small>`).join('<br>') : 'No pets registered'}</td><td><a href="#registered-user-${i}" aria-label="View details for ${esc(c.name || c.email)}">View details</a>${c.canDelete && $('#delete-customer-dialog') ? `<button type="button" class="pp-btn ghost pp-delete-customer" data-delete-customer="${esc(c.id)}">Delete customer</button>` : ''}</td></tr>`).join('') || `<tr><td colspan="4">${needle ? 'No users match your search.' : 'No registered users yet.'}</td></tr>`}</tbody></table></div>`;
        host.innerHTML = rows.map(customerCard).join('') || '<p class="pp-empty">No customers match.</p>';
        host.querySelectorAll('[data-customer]').forEach((card, i) => { card.id = 'registered-user-' + i; });
      };
      render();
      const deleteDialog=$('#delete-customer-dialog');
      if(deleteDialog){
      let deleteTarget=null,deletingCustomer=false;
      const openDelete=e=>{const button=e.target.closest('[data-delete-customer]');if(!button)return;const customer=d.customers.find(c=>c.id===button.dataset.deleteCustomer);if(!customer?.canDelete)return;deleteTarget=customer;$('#delete-customer-name').textContent=(customer.name||'Customer')+' ('+customer.email+')';$('#delete-customer-status').textContent='';deleteDialog.showModal();$('#delete-customer-no').focus();};
      host.addEventListener('click',openDelete);directory.addEventListener('click',openDelete);
      $('#delete-customer-no').addEventListener('click',()=>{if(deletingCustomer)return;deleteTarget=null;deleteDialog.close();});
      deleteDialog.addEventListener('cancel',e=>{if(deletingCustomer)e.preventDefault();else deleteTarget=null;});
      $('#delete-customer-yes').addEventListener('click',async()=>{
        if(deletingCustomer||!deleteTarget)return;const customer=deleteTarget;deletingCustomer=true;$('#delete-customer-yes').disabled=true;$('#delete-customer-no').disabled=true;$('#delete-customer-status').textContent='Deleting customer and pet data…';
        try{await api('/admin/customers/'+encodeURIComponent(customer.id),{method:'DELETE',body:{confirmation:true,email:customer.email}});d.customers=d.customers.filter(c=>c.id!==customer.id);d.count=d.customers.length;for(const pet of customer.pets)extras.delete(pet.id);deleteTarget=null;deleteDialog.close();renderBirthdays();render();$('#customer-action-status').textContent=(customer.name||customer.email)+' and their pet data have been deleted.';$('[data-search]').focus();}
        catch(err){$('#delete-customer-status').textContent=err.message;}
        finally{deletingCustomer=false;$('#delete-customer-yes').disabled=false;$('#delete-customer-no').disabled=false;}
      });
      }
      birthdays.addEventListener('click', (e) => {
        const button = e.target.closest('[data-birthday-pet]'); if (!button) return;
        query = ''; $('[data-search]').value = ''; render();
        const pet = [...host.querySelectorAll('[data-pet]')].find((card) => card.dataset.pet === button.dataset.birthdayPet);
        if (pet) { pet.tabIndex = -1; pet.scrollIntoView({ block: 'start' }); pet.focus({ preventScroll: true }); }
      });
      $('[data-search]').addEventListener('input', (e) => { query = e.target.value; render(); });
      // Photos and diary for every pet, loaded after the first paint.
      await Promise.all(d.customers.flatMap((c) => c.pets).map(async (p) => { try { extras.set(p.id, await loadPetExtras(p.id)); } catch (e) { extras.set(p.id, { photos: [], entries: [] }); } }));
      render();
      const setStatus = (petId, text, kind) => { const el = host.querySelector(`[data-status="${petId}"]`); if (el) { el.textContent = text; el.className = 'pp-status' + (kind ? ' ' + kind : ''); } };
      const refreshPet = async (petId) => { extras.set(petId, await loadPetExtras(petId)); render(); };
      host.addEventListener('change', async (e) => {
        const input = e.target.closest('[data-upload]'); if (!input) return;
        const petId = input.dataset.upload; const files = [...input.files]; if (!files.length) return;
        let done = 0;
        for (const f of files) {
          try { setStatus(petId, `Uploading ${done + 1} of ${files.length}…`); const dataUrl = await shrink(f); await api('/pets/' + petId + '/photos', { method: 'POST', body: { dataUrl, caption: '' } }); done++; }
          catch (err) { setStatus(petId, err.message, 'error'); return; }
        }
        setStatus(petId, `${done} photo${done === 1 ? '' : 's'} added`, 'ok'); await refreshPet(petId);
      });
      host.addEventListener('click', async (e) => {
        const open = e.target.closest('[data-diary-for]'); if (open) { const f = host.querySelector(`[data-diary-form="${open.dataset.diaryFor}"]`); f.hidden = !f.hidden; if (!f.hidden) f.text.focus(); return; }
        const cancel = e.target.closest('[data-cancel-diary]'); if (cancel) { cancel.closest('form').hidden = true; return; }
        const dp = e.target.closest('[data-del-photo]'); if (dp && window.confirm('Remove this photo? The customer will no longer see it.')) { const petId = dp.closest('[data-pet]').dataset.pet; await api('/photos/' + dp.dataset.delPhoto, { method: 'DELETE' }); await refreshPet(petId); return; }
        const de = e.target.closest('[data-del-entry]'); if (de && window.confirm('Remove this diary entry?')) { const petId = de.closest('[data-pet]').dataset.pet; await api('/diary/' + de.dataset.delEntry, { method: 'DELETE' }); await refreshPet(petId); }
      });
      host.addEventListener('submit', async (e) => {
        const f = e.target.closest('[data-diary-form]'); if (!f) return;
        e.preventDefault(); const petId = f.dataset.diaryForm;
        try { setStatus(petId, 'Saving…'); await api('/pets/' + petId + '/diary', { method: 'POST', body: { text: f.text.value, photoId: f.photoId.value || null } }); setStatus(petId, 'Added to the diary', 'ok'); await refreshPet(petId); }
        catch (err) { setStatus(petId, err.message, 'error'); }
      });
    })();
  }
})();
