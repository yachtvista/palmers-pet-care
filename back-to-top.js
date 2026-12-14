// "Back to top" button for the public pages. Self-contained: adds its own button and styles.
// Appears after the visitor scrolls down; returns them (and keyboard focus) to the top of the page.
(() => {
  if (document.querySelector('.btt')) return;
  const css = `
.btt { position: fixed; right: max(16px, env(safe-area-inset-right)); bottom: max(16px, env(safe-area-inset-bottom)); z-index: 15;
  width: 48px; height: 48px; border-radius: 50%; border: 0; padding: 0; display: grid; place-items: center; cursor: pointer;
  background: #10233f; color: #fff; box-shadow: 0 0 0 2px #fff, 0 8px 22px rgba(16, 35, 63, .25);
  opacity: 0; visibility: hidden; transform: translateY(8px); transition: opacity .2s ease, transform .2s ease, visibility 0s linear .2s, background .2s ease; }
.btt.is-visible { opacity: 1; visibility: visible; transform: none; transition: opacity .2s ease, transform .2s ease, visibility 0s, background .2s ease; }
.btt:hover { background: #1d5c7b; }
.btt:focus-visible { outline: 3px solid #1d5c7b; outline-offset: 3px; }
.btt svg { width: 22px; height: 22px; }
.btt-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
@media (prefers-reduced-motion: reduce) { .btt, .btt.is-visible { transition: none; transform: none; } }
[data-btt-target]:focus { outline: none; }
@media print { .btt { display: none; } }`;
  const style = document.createElement('style');
  style.textContent = css;
  document.head.append(style);

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btt';
  btn.title = 'Back to top';
  btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 19V5M5 12l7-7 7 7"/></svg><span class="btt-sr">Back to top</span>';
  document.body.append(btn);

  const update = () => btn.classList.toggle('is-visible', window.scrollY > window.innerHeight * 0.75);
  let queued = false;
  window.addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; update(); }); } }, { passive: true });
  window.addEventListener('resize', update);
  update();

  btn.addEventListener('click', () => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: reduce ? 'instant' : 'smooth' });
    // Move keyboard focus to the top too, so the next Tab starts from the header.
    const top = document.querySelector('header') || document.body;
    if (!top.hasAttribute('tabindex')) { top.setAttribute('tabindex', '-1'); top.setAttribute('data-btt-target', ''); }
    top.focus({ preventScroll: true });
  });
})();
