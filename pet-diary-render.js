// Pet Diary rendering shared by the customer diary page and the staff preview.
// Pure functions: given entries (newest first, as the API returns them) produce HTML strings.
// Order is never changed here: days appear in feed order, entries within a day in feed order,
// photos within an entry in the order staff chose (left to right, then down).
(function () {
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const TZ = 'Europe/London';
  const fmt = (o) => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, ...o });
  const F = {
    key: fmt({ year: 'numeric', month: '2-digit', day: '2-digit' }),
    dow: fmt({ weekday: 'short' }), dom: fmt({ day: 'numeric' }), mon: fmt({ month: 'short' }),
    long: fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
    time: fmt({ hour: '2-digit', minute: '2-digit', hour12: false }),
    stamp: fmt({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }),
  };
  const dayKey = (ms) => F.key.format(new Date(ms));
  const possessive = (n) => (n || 'Your pet') + (/s$/i.test(n || '') ? '’' : '’s');

  const I = {
    paw: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><ellipse cx="5.6" cy="10" rx="2.3" ry="2.9"/><ellipse cx="9.8" cy="5.6" rx="2.3" ry="3"/><ellipse cx="14.4" cy="5.6" rx="2.3" ry="3"/><ellipse cx="18.5" cy="10" rx="2.3" ry="2.9"/><path d="M12.1 11.3c2.8 0 6.3 4.3 6.3 6.9 0 2-1.7 2.8-3.2 2.8-1.4 0-2.2-.8-3.1-.8s-1.9.8-3.2.8c-1.5 0-3-.8-3-2.8 0-2.6 3.5-6.9 6.2-6.9Z"/></svg>',
    heart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z"/></svg>',
    lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="4.5" y="10.5" width="15" height="11" rx="3"/><path d="M8 10.5V7a4 4 0 0 1 8 0v3.5"/><circle cx="12" cy="15.6" r="1.2"/></svg>',
    image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="9.5" r="1.8"/><path d="m21 16-5-5-9 9"/></svg>',
    calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4M17 3v4M3 10h18"/><path d="M7.5 14h.01M12 14h.01M16.5 14h.01M7.5 17.5h.01M12 17.5h.01" stroke-width="2.4"/></svg>',
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    camera: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M9.2 4.5h5.6l1.4 2H19a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8.5a2 2 0 0 1 2-2h2.8Zm2.8 4a4.25 4.25 0 1 0 0 8.5 4.25 4.25 0 0 0 0-8.5Zm0 2a2.25 2.25 0 1 1 0 4.5 2.25 2.25 0 0 1 0-4.5Z"/></svg>',
    grid: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><rect x="3.5" y="3.5" width="7.5" height="7.5" rx="2"/><rect x="13" y="3.5" width="7.5" height="7.5" rx="2"/><rect x="3.5" y="13" width="7.5" height="7.5" rx="2"/><rect x="13" y="13" width="7.5" height="7.5" rx="2"/></svg>',
    list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1" fill="currentColor"/><circle cx="4.5" cy="12" r="1" fill="currentColor"/><circle cx="4.5" cy="18" r="1" fill="currentColor"/></svg>',
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>',
    prev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M15 5l-7 7 7 7"/></svg>',
    next: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 5l7 7-7 7"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    save: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
    pin: '<svg viewBox="0 0 16 26" fill="currentColor" aria-hidden="true" focusable="false"><ellipse cx="8" cy="6" rx="6" ry="5.5"/><rect x="6" y="9" width="4" height="9" rx="2"/><path d="M8 17v8" stroke="currentColor" stroke-width="1.4"/></svg>',
    swirl: '<svg viewBox="0 0 170 80" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 70c30 6 58 2 78-14 12-10 18-26 8-34-9-7-21 3-19 14 2 11 16 18 27 10 14-10 6-34-8-32-8 1-11 10-4 16 12 9 38 4 60-8 8-4 13-8 16-11"/></svg>',
  };

  // Photo grid layouts by count (gallery view).
  function grid(e, opts) {
    const ph = e.photos, n = ph.length, cls = n >= 6 ? 'nmany' : 'n' + n, api = opts.api || '';
    const first = ph[0] || {}, portrait = n === 1 && first.width && first.height && first.height > first.width;
    const ar = n === 1 && first.width && first.height ? `--ar:${first.width} / ${first.height};` : '';
    return `<div class="pd-grid ${cls}${portrait ? ' portrait' : ''}" style="${ar}">${ph.map((p, i) => photoBtn(p, i, e, opts, api)).join('')}</div>`;
  }
  function photoBtn(p, i, e, opts, api, extra) {
    const alt = `Photo ${i + 1} of ${e.photos.length}${e.title ? ' from “' + e.title + '”' : ''}, ${F.stamp.format(new Date(e.eventAt))}`;
    return `<button type="button" class="pd-ph" data-photo="${esc(p.id)}" data-entry="${esc(e.id)}"${opts.static ? ' tabindex="-1"' : ''}><img src="${esc(p.localThumb || api + p.thumbUrl)}" alt="${esc(alt)}" loading="${opts.eager ? 'eager' : 'lazy'}" decoding="async"${p.width && p.height ? ` width="${p.width}" height="${p.height}"` : ''}>${extra || ''}</button>`;
  }
  const textBlock = (e, h = 'h4') => `${e.title ? `<${h} class="pd-entry-title">${esc(e.title)}</${h}>` : ''}${e.text ? `<p class="pd-entry-text">${esc(e.text)}</p>` : ''}`;
  const meta = (e) => `<ul class="pd-meta"><li>${I.clock}<time datetime="${new Date(e.eventAt).toISOString()}">${esc(F.time.format(new Date(e.eventAt)))}</time></li>${e.photos.length ? `<li>${I.paw}${e.photos.length} ${e.photos.length === 1 ? 'photo' : 'photos'}</li>` : ''}</ul>`;

  // Timeline card (mockup): lead photo · text · supporting thumbnails.
  function card(e, opts = {}) {
    const api = opts.api || '', ph = e.photos, rest = ph.slice(1), maxThumbs = 4, shown = rest.slice(0, maxThumbs), hiddenN = rest.length - shown.length;
    const cls = !ph.length ? ' no-photo' : !rest.length ? ' no-thumbs' : '';
    return `<article class="pd-card${cls}" aria-label="${esc(e.title || 'Diary entry')} — ${esc(F.stamp.format(new Date(e.eventAt)))}">
      ${ph.length ? `<div class="pd-lead">${photoBtn(ph[0], 0, e, opts, api).replace('class="pd-ph"', 'class="pd-ph" style="height:100%"')}</div>` : ''}
      <div class="pd-card-body"><span class="pd-chip">${I.camera}Diary entry</span>${textBlock(e)}${meta(e)}</div>
      ${shown.length ? `<div class="pd-thumbs-row" style="--n:${Math.max(shown.length, 2)}">${shown.map((p, i) => photoBtn(p, i + 1, e, opts, api, i === shown.length - 1 && hiddenN > 0 ? `<span class="pd-more-badge">+${hiddenN}</span>` : '')).join('')}</div>` : ''}
    </article>`;
  }
  function galleryEntry(e, opts = {}) {
    return `<article class="pd-g-entry" aria-label="${esc(e.title || 'Diary entry')} — ${esc(F.stamp.format(new Date(e.eventAt)))}">${e.photos.length ? grid(e, opts) : ''}
      <div class="pd-g-text">${textBlock(e)}${meta(e)}</div></article>`;
  }
  // Group consecutive entries by London calendar date, keeping feed order.
  function byDay(entries) {
    const days = [];
    for (const e of entries) { const k = dayKey(e.eventAt); const last = days[days.length - 1]; if (last && last.key === k) last.entries.push(e); else days.push({ key: k, at: e.eventAt, entries: [e] }); }
    return days;
  }
  function timeline(entries, opts = {}) {
    return byDay(entries).map((d) => `<section class="pd-day" aria-label="${esc(F.long.format(new Date(d.at)))}">
      <div class="pd-date" aria-hidden="true"><span class="dow">${esc(F.dow.format(new Date(d.at)))}</span><span class="dom">${esc(F.dom.format(new Date(d.at)))}</span><span class="mon">${esc(F.mon.format(new Date(d.at)))}</span>${I.paw}</div>
      <div class="pd-day-entries">${d.entries.map((e) => card(e, opts)).join('')}</div></section>`).join('');
  }
  function gallery(entries, opts = {}) {
    return byDay(entries).map((d) => `<section class="pd-g-day"><h3>${I.calendar}<span>${esc(F.long.format(new Date(d.at)))}</span></h3>
      <div class="pd-g-entries">${d.entries.map((e) => galleryEntry(e, opts)).join('')}</div></section>`).join('');
  }
  function empty(name) {
    const n = esc(name || 'Your pet');
    return `<div class="pd-empty" role="status">
      <svg class="pd-empty-art" viewBox="0 0 128 128" fill="none" aria-hidden="true" focusable="false"><circle cx="64" cy="64" r="60" fill="#e6efe9"/><rect x="28" y="44" width="72" height="50" rx="12" fill="#fff" stroke="currentColor" stroke-width="4"/><path d="M50 44l6-9h16l6 9" stroke="currentColor" stroke-width="4" stroke-linejoin="round" fill="#fff"/><circle cx="64" cy="69" r="14" stroke="currentColor" stroke-width="4"/><g fill="currentColor"><ellipse cx="97" cy="28" rx="3.4" ry="4.2"/><ellipse cx="104" cy="22" rx="3.4" ry="4.4"/><ellipse cx="111" cy="22" rx="3.4" ry="4.4"/><ellipse cx="117" cy="28" rx="3.4" ry="4.2"/><path d="M107 30c4 0 9 6 9 9.8 0 2.8-2.4 4-4.6 4-2 0-3-1.1-4.4-1.1s-2.7 1.1-4.6 1.1c-2.1 0-4.4-1.2-4.4-4 0-3.8 5-9.8 9-9.8Z"/></g></svg>
      <h3>${n}’s little adventures await</h3>
      <p>This is where you’ll find lovely little moments from ${n}’s time with us. From favourite walks to cosy naps, you’ll be able to enjoy their adventures while you’re away.</p>
      <p class="pd-empty-close">Happy pets. Happy memories.</p>
      <span class="pd-empty-note">${I.camera}Photographs will appear here during care visits.</span></div>`;
  }
  window.PetDiaryRender = { esc, I, F, dayKey, possessive, timeline, gallery, card, galleryEntry, byDay, empty };
})();
