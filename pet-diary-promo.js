// Pet Diary promotional preview: local photo selection, no dependencies.
// Illustrative only — every photo and caption comes from the page's own markup.
(() => {
  document.querySelectorAll('[data-pet-diary-preview]').forEach((root) => {
    const main = root.querySelector('[data-pd-main]');
    const title = root.querySelector('[data-pd-title]');
    const text = root.querySelector('[data-pd-text]');
    const status = root.querySelector('[data-pd-status]');
    const thumbs = [...root.querySelectorAll('[data-pd-thumb]')];
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    const read = (img, el) => ({ src: img.getAttribute('src'), alt: img.alt, w: img.getAttribute('width'), h: img.getAttribute('height'), pos: img.style.objectPosition || '', title: el.dataset.title || '', text: el.dataset.text || '' });
    const photos = [read(main, main), ...thumbs.map((b) => read(b.querySelector('img'), b))];
    if (photos.length < 2) return;
    let active = 0;
    const put = (img, ph) => { img.src = ph.src; img.alt = ph.alt; img.setAttribute('width', ph.w); img.setAttribute('height', ph.h); img.style.objectPosition = ph.pos; };
    const render = (announce) => {
      const ph = photos[active];
      const swap = () => { put(main, ph); main.style.opacity = ''; };
      if (reduce.matches || !announce) swap(); else { main.style.opacity = '0'; setTimeout(swap, 120); }
      title.textContent = ph.title || 'Example photo';
      text.textContent = ph.text || ph.alt + '.';
      thumbs.forEach((btn, i) => {
        const p = photos[(active + 1 + i) % photos.length];
        put(btn.querySelector('img'), p);
        btn.dataset.index = String((active + 1 + i) % photos.length);
        btn.setAttribute('aria-label', 'Show example photo: ' + p.alt);
      });
      if (announce) status.textContent = `Example photo ${active + 1} of ${photos.length}: ${ph.alt}`;
    };
    const go = (i) => { active = (i + photos.length) % photos.length; render(true); };
    root.querySelector('[data-pd-prev]').addEventListener('click', () => go(active - 1));
    root.querySelector('[data-pd-next]').addEventListener('click', () => go(active + 1));
    thumbs.forEach((btn) => btn.addEventListener('click', () => go(Number(btn.dataset.index))));
    root.querySelectorAll('[data-pd-prev], [data-pd-next]').forEach((b) => { b.hidden = false; });
    render(false);
  });
})();
