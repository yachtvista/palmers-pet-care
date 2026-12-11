/* The activity booker — one booking = a chain of activities from one start time.
   Daytime: choose a start, add a dog walk or home visit, extend it (+30 min / +1 hr adds that
   product: 1 hr + 30 min = 1 hr 30 min), add more activities; the end time is where the chain ends.
   Overnight: fixed 20:00 → 08:00 (no dog walks during it); the customer may push the end time later
   and must fill exactly that extra time with walks or visits of their choice.
   Rules come from booking-slots.js (the server's own rule set); prices from the API's service list.
   Used by bookings.html (customer) and admin-calendar.html (admin: gap times allowed, flagged). */
window.ActivityBooker = (root, opts) => {
  const S = window.BookingSlots;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money = p => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(p / 100);
  const KIND_NAME = { walk: 'Dog walk', visit: 'Home visit', overnight: 'Overnight house-sit' };
  const ADDABLE = [['walk30','Dog walk','30 min'],['walk60','Dog walk','1 hr'],['popdog','Dog pop-in','30 min'],['popcat','Cat pop-in','30 min'],['daycare','Daytime Stay & Play','up to 9 hr'],['evening','Evening Stay & Play','17:30–22:00'],...[1,2,3,4,5].map(n=>['stay24_'+n,'24-hour care',n+' day(s) & night(s)'])];
  const shortDay = date => new Date(date + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  const admin = !!opts.admin;
  let st = { date: null, overnight: false, products: [], until: null, excludeId: null, half: null, pets: [] };

  root.classList.add('booker');
  root.innerHTML = `
    <div class="booker-when" data-daytime><div data-from></div></div>
    <div class="booker-when booker-night" data-night hidden>
      <p class="night-base" data-night-base></p>
      <label>Stay until<select data-until></select></label>
      <p class="night-fill" data-night-fill aria-live="polite"></p>
    </div>
    <h3 class="booker-h">Activities</h3>
    <ol class="booker-list" data-list></ol>
    <div class="booker-add" data-add-wrap><p class="booker-add-label" data-add-label>Add an activity</p><div class="booker-add-buttons" data-add></div></div>
    <p class="picker-reason" data-reason aria-live="polite"></p>
    <p class="picker-summary" data-summary aria-live="polite"></p>
    <div class="booking-cost" data-cost aria-live="polite"></div>`;
  const $ = s => root.querySelector(s);
  const fromWheel = window.BookingWheel($('[data-from]'), { label: 'Start time', onChange: () => render() });

  const service = id => opts.services().find(s => s.id === id);
  // A product the price list no longer offers (e.g. the home visits retired on 9 Nov 2026). It
  // has no price and cannot be saved, so its row says so instead of showing £0.00.
  const retired = id => !service(id);
  const RETIRED_TEXT = 'No longer offered — remove';
  // Mirrors the API's extra-pet rule (the API is the price authority; this is the estimate).
  // null = no price (retired product, or the pets need a quote).
  function priceOf(id) {
    const s = service(id), ps = st.pets; if (!s) return null;
    return window.PPCPrices.catalogPrice(s,ps.map(p=>p.species));
  }
  // A reason key or sentence → the words shown. 'gap' does not grey anything for the admin.
  const label = r => S.REASONS[r] || r;
  // Quote-only (the price list has no price for these pets): the admin may add it on a new booking
  // and type the quoted price; the customer sees it greyed. Moving a booking never re-prices it.
  const quoteOnly = r => (window.PPCPrices.QUOTE_REASONS || []).includes(r);
  const adminQuote = () => admin && !st.excludeId;
  const greys = r => !(admin && r === 'gap') && !(adminQuote() && quoteOnly(r));
  const QUOTE_NOTE = 'Quoted price needed';
  // The reason, inside the greyed button itself: hover tooltips don't exist on a phone, so on
  // touch / narrow screens it is shown inline under the button text (CSS: .add-why).
  const whyHtml = r => r && greys(r) ? `<small class="add-why">${esc(label(r))}</small>` : r && quoteOnly(r) && !greys(r) ? `<small class="add-quote">${QUOTE_NOTE}</small>` : '';
  // Products in the chain that have no list price for these pets.
  const quotedIds = () => st.pets.length ? st.products.filter(id => !retired(id) && quoteOnly(window.PPCPrices.quoteReason(service(id), st.pets.map(p => p.species)))) : [];
  // The admin may quote it only if at least one chosen pet is a species the service is for.
  const mismatch = id => window.PPCPrices.speciesMismatch?.(service(id), st.pets.map(p => p.species)) || null;
  const quotePence = () => { const v = String(st.quote ?? '').trim(), n = Math.round(Number(v) * 100); return /^\d+(\.\d{1,2})?$/.test(v) && n > 0 ? n : null; };
  const lengthOf = products => products.reduce((n, id) => n + S.PRODUCT_MIN[id], 0);
  const startHHMM = () => st.overnight ? S.OVERNIGHT_START : (fromWheel.value == null ? null : S.toHHMM(fromWheel.value));
  const others = () => opts.others(st.date, st.excludeId);
  const nowAt = () => { const n = opts.now(); return S.absAt(n.date, n.time); };
  const closedOn = (startAt, endAt) => { for (let d = Math.floor(startAt / S.DAY); d * S.DAY < endAt; d++) if (opts.isClosed(S.dateOf(d * S.DAY))) return true; return false; };
  // Why [startAt, endAt) can't be booked, or null. For the admin, 'gap' is allowed (flagged).
  function blockReason(startAt, endAt) {
    if (closedOn(startAt, endAt)) return 'closed';
    if (startAt < nowAt()) return 'past';
    const c = S.conflictWith(startAt, endAt, others());
    return c === 'gap' && admin ? null : c;
  }
  const isGap = (startAt, endAt) => S.conflictWith(startAt, endAt, others()) === 'gap';

  // Consecutive products of one kind form a line ("Dog walk 1 hr 30 min"); the overnight is its own line.
  function lines() {
    const out = [];
    st.products.forEach((id, i) => {
      const kind = S.KIND[id], last = out[out.length - 1];
      if (last && last.kind === kind && kind !== 'overnight') last.idx.push(i); else out.push({ kind, idx: [i] });
    });
    return out;
  }
  const dogsOnly = () => st.pets.length > 0 && st.pets.every(p => p.species === 'Dog');
  // Would the chain with `products` be bookable? → null, a reason key (S.REASONS) or a sentence.
  // A shape error is returned as the rule's own sentence (the same one the server sends), e.g.
  // 'Book packages and pop-ins separately from other activities.' — it used to be reported as
  // 'Outside booking hours' whatever the rule was.
  function chainReason(products) {
    const start = startHHMM(); if (!start || !products.length) return null;
    const shape = S.planError(st.date, start, products);
    if (shape) return shape;
    const c = S.chain(st.date, start, products);
    return blockReason(c.startAt, c.endAt);
  }

  function render() {
    if (!st.date) return; // nothing to show until open()
    const daytime = !st.overnight;
    root.querySelector('[data-daytime]').hidden = !daytime;
    root.querySelector('[data-night]').hidden = daytime;
    const len = lengthOf(st.products);
    // Daytime start: grey every start the current chain can't use.
    if (daytime) {
      const ctx = { others: others(), closed: opts.isClosed(st.date), nowAt: nowAt() };
      let starts = S.startOptions(st.date, 30, ctx).map(o=>{if(!st.products.length)return o;const error=S.planError(st.date,o.label,st.products);const c=S.chain(st.date,o.label,st.products);return {...o,reason:error||blockReason(c.startAt,c.endAt)};});
      if (st.half) starts = starts.filter(o => st.half === 'am' ? o.min < 720 : o.min >= 720);
      const keep = fromWheel.value;
      fromWheel.set(starts.map(o => ({ value: o.min, label: o.label, disabled: !!o.reason && !(admin && o.reason === 'gap'), gap: o.reason === 'gap', title: o.reason ? label(o.reason) : '' })), keep);
      st.starts = starts;
    } else renderNight();
    const start = startHHMM(), c = start && st.products.length ? S.chain(st.date, start, st.products) : null;
    // Lines with their times, price and extend/shorten/remove controls.
    $('[data-list]').innerHTML = lines().map((ln, li) => {
      const segs = ln.idx.map(i => c?.segments[i]).filter(Boolean), mins = ln.idx.reduce((n, i) => n + S.PRODUCT_MIN[st.products[i]], 0);
      const price = ln.idx.reduce((n, i) => n + (priceOf(st.products[i]) || 0), 0);
      const gone = ln.idx.some(i => retired(st.products[i]));
      const quotedLine = adminQuote() && ln.idx.some(i => quotedIds().includes(st.products[i]));
      const priceHtml = gone ? `<span class="line-price is-retired">${RETIRED_TEXT}</span>` : quotedLine ? `<span class="line-price is-quote">Quoted price</span>` : `<span class="line-price">${money(price)}</span>`;
      const when = segs.length ? `${S.timeOf(segs[0].startAt)}–${S.timeOf(segs[segs.length - 1].endAt)}${S.dateOf(segs[segs.length - 1].endAt) !== st.date ? ` ${shortDay(S.dateOf(segs[segs.length - 1].endAt))}` : ''}` : '';
      const parts = ln.idx.map(i => S.durationLabel(S.PRODUCT_MIN[st.products[i]])).join(' + ');
      if (ln.kind === 'overnight') return `<li class="booker-line is-night"><div class="line-head"><strong>${KIND_NAME.overnight}</strong> · 12 hr · ${esc(when)}<span class="line-price">${money(price)}</span></div><p class="line-note">Includes an evening walk, a morning walk, feeding and fresh water, comfort, companionship and morning updates. Daytime care is available as a separate package.</p></li>`;
      const ext = (ln.kind==='walk'?[['30', ln.kind + '30'], ['60', ln.kind + '60']]:[]).map(([m, id]) => {
        const next = st.products.slice(); next.splice(ln.idx[ln.idx.length - 1] + 1, 0, id);
        const why = addReason(next, id);
        return `<button type="button" class="pp-secondary line-btn" data-extend="${li}" data-id="${id}" ${why && greys(why) ? 'disabled' : ''} title="${why ? esc(label(why)) : `Extend by ${m === '60' ? '1 hr' : '30 min'}`}">+${m === '60' ? '1 hr' : '30 min'}${whyHtml(why)}</button>`;
      }).join('');
      return `<li class="booker-line${gone ? ' is-retired' : ''}"><div class="line-head"><strong>${KIND_NAME[ln.kind]||service(st.products[ln.idx[0]])?.name||'Pet care'}</strong> · ${S.durationLabel(mins)} <small>(${parts})</small> · ${esc(when)}${priceHtml}</div>
        <div class="line-actions">${ext ? `<span class="line-label">Extend</span>${ext}` : ''}${ln.idx.length > 1 ? `<button type="button" class="pp-textlink" data-shorten="${li}">Undo last extension</button>` : ''}<button type="button" class="pp-textlink line-remove" data-remove="${li}">Remove</button></div></li>`;
    }).join('') || '<li class="booker-empty">No activities yet — add one below.</li>';
    // Add buttons.
    $('[data-add-label]').textContent = st.overnight ? 'Fill the extra time with' : (st.products.length ? 'Add another activity' : 'Add an activity');
    $('[data-add]').innerHTML = ADDABLE.map(([id, name, dur]) => {
      const why = addReason(st.products.concat(id), id);
      return `<button type="button" class="add-btn${why === 'gap' && admin ? ' is-gap' : ''}${why && quoteOnly(why) && !greys(why) ? ' is-quote' : ''}" data-add-id="${id}" ${why && greys(why) ? 'disabled' : ''} title="${why ? esc(why && quoteOnly(why) && !greys(why) ? label(why) + ' You will type the quoted price before saving.' : label(why)) : ''}"><span>${name}</span><small>${dur}</small>${whyHtml(why)}</button>`;
    }).join('');
    $('[data-add-wrap]').hidden = st.overnight && fillLeft() <= 0;
    // Reason, summary, cost.
    // The legend lists EVERY reason greying something right now: start times and activities,
    // including the species/quote and dog-only reasons (they used to be dropped from it).
    const greyed = [...new Set([...(st.starts || []).filter(o => o.reason && greys(o.reason)).map(o => label(o.reason)), ...ADDABLE.map(([id]) => addReason(st.products.concat(id), id)).filter(r => r && greys(r)).map(label)])];
    $('[data-reason]').textContent = daytime && fromWheel.value == null ? (opts.isClosed(st.date) ? 'Day unavailable' : 'No start times left on this day.') : greyed.length ? `Greyed: ${greyed.join(' · ')}` : '';
    $('[data-summary]').textContent = c ? (st.overnight
      ? `Arrive ${shortDay(st.date)} 20:00 · leave ${shortDay(S.dateOf(c.endAt))} ${S.timeOf(c.endAt)} · ${S.durationLabel(c.endAt - c.startAt)}`
      : `${S.timeOf(c.startAt)}–${S.timeOf(c.endAt)} · ${S.durationLabel(c.endAt - c.startAt)}`) : '';
    const gone=st.products.some(retired),quoted=!gone&&st.products.some(id=>priceOf(id)===null);const total = st.products.reduce((n, id) => n + (priceOf(id)||0), 0);
    const askQuote = !gone && adminQuote() && quotedIds().length > 0;
    $('[data-cost]').innerHTML = st.products.length ? (gone ? `<strong>Estimated total —</strong><p>Remove the activity that is no longer offered, then add one from the list.</p>`
      : askQuote ? `<label class="quote-price"><strong>Quoted price for this booking (£)</strong><input type="text" inputmode="decimal" autocomplete="off" placeholder="e.g. 25.00" data-quote value="${esc(st.quote ?? '')}"></label><p>${esc([...new Set(quotedIds().map(id => window.PPCPrices.quoteReason(service(id), st.pets.map(p => p.species))))].join(' '))} The price list has no price for this, so type the total you have quoted the customer. It is saved as the booking charge, marked as a quoted price.</p>`
      : `<strong>Estimated total ${quoted?'Request a quote':st.pets.length ? money(total) : '—'}</strong>${st.pets.length ? '' : '<p>Choose your pets to see the price.</p>'}`) : '';
    opts.onChange?.(api);
  }
  // Why adding product `id` (giving `products`) is not possible, or null.
  function addReason(products, id) {
    if(!service(id))return 'Choose a service from the updated price list';
    // For the admin a quote reason doesn't stop here: every other rule is still checked first.
    let quote = null;
    if(st.pets.length){const reason=window.PPCPrices.quoteReason(service(id),st.pets.map(p=>p.species));if(reason){if(!(adminQuote()&&quoteOnly(reason)))return reason;if(mismatch(id))return mismatch(id);quote=reason;}}
    if (S.KIND[id] === 'walk' && st.pets.length && !dogsOnly()) return 'Dog walks are for dogs only';
    if (st.overnight) { if (lengthOf(products) - S.OVERNIGHT_MIN > (st.until ?? 0)) return 'More than the extra time you chose'; return quote; }
    const start = startHHMM(); if (start == null) return 'Choose a start time first';
    return chainReason(products) || quote;
  }
  const fillLeft = () => (st.until ?? 0) - (lengthOf(st.products) - S.OVERNIGHT_MIN);
  function renderNight() {
    const base = S.chain(st.date, S.OVERNIGHT_START, ['sitting']), next = S.dateOf(base.endAt);
    $('[data-night-base]').innerHTML = `<strong>Arrive ${esc(shortDay(st.date))} at 20:00</strong> · stays 12 hours · <strong>until 08:00 ${esc(shortDay(next))}</strong>`;
    // Extension choices: 08:00 (none) … 20:00 next day, greyed where the longer stay can't be booked.
    const sel = $('[data-until]'), opts2 = [];
    for (let ext = 0; base.endAt + ext <= S.absAt(next, S.CLOSE); ext += S.STEP) {
      const why = ext ? blockReason(base.startAt, base.endAt + ext) : null;
      opts2.push(`<option value="${ext}" ${why ? 'disabled' : ''}>${S.timeOf(base.endAt + ext)} ${ext ? `(+${S.durationLabel(ext)})` : '(no extension)'}${why ? ` — ${S.REASONS[why]}` : ''}${admin && ext && isGap(base.startAt, base.endAt + ext) ? ' — inside a 30-min gap' : ''}</option>`);
    }
    sel.innerHTML = opts2.join('');
    sel.value = String(st.until ?? 0);
    const left = fillLeft();
    $('[data-night-fill]').textContent = !st.until ? 'Want them to stay longer? Choose a later end time, then fill the extra time with walks or visits.'
      : left > 0 ? `${S.durationLabel(left)} still to fill (of ${S.durationLabel(st.until)} extra)` : left < 0 ? `${S.durationLabel(-left)} over — remove some time` : `Extra ${S.durationLabel(st.until)} filled ✓`;
    $('[data-night-fill]').className = 'night-fill' + (left === 0 && st.until ? ' is-done' : left ? ' is-todo' : '');
  }

  root.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    const ls = lines();
    if (b.dataset.addId) st.products.push(b.dataset.addId);
    else if (b.dataset.extend != null) { const ln = ls[+b.dataset.extend]; st.products.splice(ln.idx[ln.idx.length - 1] + 1, 0, b.dataset.id); }
    else if (b.dataset.shorten != null) { const ln = ls[+b.dataset.shorten]; st.products.splice(ln.idx[ln.idx.length - 1], 1); }
    else if (b.dataset.remove != null) { const ln = ls[+b.dataset.remove]; st.products.splice(ln.idx[0], ln.idx.length); }
    else return;
    render();
  });
  root.addEventListener('input', e => { if (e.target.matches('[data-quote]')) { st.quote = e.target.value; opts.onChange?.(api); } });
  $('[data-until]').addEventListener('change', e => {
    st.until = Number(e.target.value);
    // Shortening the stay drops extension activities from the end until they fit.
    while (fillLeft() < 0 && st.products.length > 1) st.products.pop();
    render();
  });

  const api = {
    /** Open for a date. mode 'day' (half 'am'|'pm'|null) or 'overnight'; products to start from. */
    open({ date, overnight = false, half = null, products = [], start = null, excludeId = null }) {
      st = { ...st, date, overnight, half, excludeId, quote: '', products: overnight ? ['sitting', ...products.filter(id => id !== 'sitting')] : products.filter(id => id !== 'sitting') };
      st.until = overnight ? lengthOf(st.products) - S.OVERNIGHT_MIN : null;
      fromWheel.set([], null);
      if (!overnight) {
        const ctx = { others: others(), closed: opts.isClosed(date), nowAt: nowAt() };
        let starts = S.startOptions(date, Math.max(lengthOf(st.products), S.STEP), ctx);
        if (half) starts = starts.filter(o => half === 'am' ? o.min < 720 : o.min >= 720);
        fromWheel.set(starts.map(o => ({ value: o.min, label: o.label, disabled: !!o.reason && !(admin && o.reason === 'gap') })), start != null ? S.toMin(start) : undefined);
      }
      render();
    },
    setPets(pets) { st.pets = pets; render(); },
    /** Moving a booking: only the start time changes; activities can't be edited. */
    lockActivities(flag) { root.classList.toggle('is-locked', flag); },
    refresh() { if (st.date) render(); },
    /** The request body's booking part, or null with a reason in .problem(). */
    value() {
      const start = startHHMM();
      if (!st.products.length || start == null) return null;
      if (st.overnight && fillLeft() !== 0) return null;
      const v = { date: st.date, start, activities: st.products.slice() };
      // A quoted price rides on the agreed-price fields the API already uses for the admin.
      if (adminQuote() && quotedIds().length && quotePence() != null) Object.assign(v, { useCustomPrice: true, agreedPrice: quotePence() });
      return v;
    },
    problem() {
      if (!st.products.length) return 'Add at least one activity.';
      if (st.products.some(retired)) return 'Remove the activity that is no longer offered, then add one from the list.';
      for(const id of st.products){const reason=window.PPCPrices.quoteReason(service(id),st.pets.map(p=>p.species));if(reason&&!(adminQuote()&&quoteOnly(reason)))return reason;if(reason&&mismatch(id))return service(id).name+': '+mismatch(id);}
      if (startHHMM() == null) return 'Choose a start time.';
      if (st.overnight && fillLeft() > 0) return `Fill the extra ${S.durationLabel(fillLeft())} with walks or visits, or choose an earlier end time.`;
      if (st.overnight && fillLeft() < 0) return 'The activities run past the end time you chose.';
      const r = chainReason(st.products); if (r && !(admin && r === 'gap')) return S.REASONS[r] || r;
      if (adminQuote() && quotedIds().length && quotePence() == null) return 'Type the quoted price for this booking (in pounds, e.g. 25.00) — the price list has no price for these pets.';
      return null;
    },
    /** True when the whole booking sits inside another household's 30-minute gap (admin override). */
    inGap() { const v = api.value(); if (!v) return false; const c = S.chain(v.date, v.start, v.activities); return isGap(c.startAt, c.endAt); },
    get state() { return st; },
  };
  return api;
};
