(() => {
  'use strict';
  const configuredMode = 'auto'; // 'on' or 'off' for a site-wide manual override.
  const modeKey = 'palmers-christmas';
  const motionKey = 'palmers-seasonal-motion';
  const artwork = new URL('images/christmas/', document.currentScript.src);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const layers = { emblemSnow: true, hat: true, bobble: true, lights: true, holly: true };
  let current;
  let refreshGeometry = () => {};
  const read = key => { try { return localStorage.getItem(key); } catch { return null; } };
  const write = (key, value) => { try { localStorage.setItem(key, value); } catch {} };
  const enabled = date => {
    const mode = read(modeKey) ?? configuredMode;
    if (mode === 'on' || mode === 'off') return mode === 'on';
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', month: 'numeric', day: 'numeric' }).formatToParts(date);
    const month = Number(parts.find(part => part.type === 'month').value);
    const day = Number(parts.find(part => part.type === 'day').value);
    return month === 12 || (month === 1 && day < 6);
  };

  const element = (tag, className, parent) => {
    const node = document.createElement(tag);
    node.className = className;
    parent.append(node);
    return node;
  };
  const place = (node, x, y, width, height) => {
    Object.assign(node.style, {left: x + 'px', top: y + 'px', width: width + 'px', height: height + 'px'});
  };
  const image = (name, parent, className = '') => {
    const node = element('span', 'seasonal-image ' + className, parent);
    node.style.backgroundImage = 'url(' + new URL(name + '.webp', artwork).href + ')';
    return node;
  };

  const colors = [
    ['#ee4148', '#8a272b'], ['#46a1ff', '#244886'],
    ['#65d184', '#285d39'], ['#ffca65', '#906029']
  ];
  function makeLights(parent) {
    const frame = element('span', 'seasonal-lights', parent);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 240 32');
    svg.setAttribute('preserveAspectRatio', 'none');
    frame.append(svg);
    const add = (tag, attrs, parentNode = svg) => {
      const item = document.createElementNS(svg.namespaceURI, tag);
      for (const [key, value] of Object.entries(attrs)) item.setAttribute(key, value);
      parentNode.append(item);
      return item;
    };
    const defs = add('defs', {});
    const prefix = 'seasonal-' + crypto.randomUUID();
    const glass = colors.map(([light, dark], index) => {
      const id = prefix + '-glass-' + index;
      const g = add('linearGradient', {id, x1: '0', x2: '1', y1: '0', y2: '1'}, defs);
      add('stop', {offset: '0%', 'stop-color': '#fff', 'stop-opacity': '.6'}, g);
      add('stop', {offset: '36%', 'stop-color': light}, g);
      add('stop', {offset: '100%', 'stop-color': dark}, g);
      return id;
    });
    const glow = colors.map(([light], index) => {
      const id = prefix + '-glow-' + index;
      const g = add('radialGradient', {id}, defs);
      add('stop', {offset: '12%', 'stop-color': light, 'stop-opacity': '.8'}, g);
      add('stop', {offset: '100%', 'stop-color': light, 'stop-opacity': '0'}, g);
      return id;
    });
    const cord = add('path', {d: 'M0 2 Q40 22 80 2 Q120 22 160 2 Q200 22 240 2', fill: 'none', stroke: '#283b33', 'stroke-width': '1.65'});
    const length = cord.getTotalLength();
    for (let index = 0; index < 16; index++) {
      const {x, y} = cord.getPointAtLength(length * (index + .5) / 16);
      const c = index % colors.length;
      const bulb = add('g', {transform: 'translate(' + x + ' ' + y + ') rotate(' + ((index % 3 - 1) * 13) + ')'});
      const illumination = add('g', {class: 'seasonal-light ' + (index % 2 ? 'seasonal-light-even' : '')}, bulb);
      add('ellipse', {cx: 0, cy: 9, rx: 8, ry: 10, fill: 'url(#' + glow[c] + ')' }, illumination);
      add('path', {d: 'M-2.6 4 C-4.4 8 -2.5 14 0 15 C2.5 14 4.4 8 2.6 4Z', fill: 'url(#' + glass[c] + ')', stroke: colors[c][1], 'stroke-width': '.35'}, bulb);
      add('rect', {x: -2.5, y: 1, width: 5, height: 3.8, rx: .8, fill: '#253d31'}, bulb);
      add('ellipse', {cx: -.65, cy: 8.65, rx: 1.6, ry: 3.35, fill: '#fff', class: 'seasonal-light ' + (index % 2 ? 'seasonal-light-even' : '')}, bulb);
    }
    return frame;
  }

  const motionButtons = new Set();
  function updateMotion() {
    const paused = read(motionKey) === 'paused';
    document.documentElement.classList.toggle('seasonal-paused', paused);
    for (const button of motionButtons) {
      button.hidden = reduced.matches;
      button.textContent = paused ? '▶' : 'Ⅱ';
      button.setAttribute('aria-label', paused ? 'Resume Christmas logo animations' : 'Pause Christmas logo animations');
      button.title = button.getAttribute('aria-label');
    }
  }
  reduced.addEventListener('change', updateMotion);

  function decorate(brand) {
    const logo = brand.querySelector('img');
    const title = brand.querySelector('strong');
    const subtitle = brand.querySelector('small');
    if (!logo || !title) return null;
    brand.classList.add('seasonal-brand');
    const overlay = element('span', 'seasonal-overlay', brand);
    overlay.setAttribute('aria-hidden', 'true');
    const crown = layers.emblemSnow ? Array.from({length: 5}, () => image('snow', overlay)) : [];
    const hat = layers.hat ? image('hat', overlay) : null;
    const tip = layers.hat && layers.bobble ? image('tip', overlay, 'seasonal-tip') : null;
    const holly = layers.holly ? image('holly', overlay) : null;
    const lights = layers.lights ? makeLights(overlay) : null;
    // The pause button can't go inside the brand link (a button inside a link is invalid), so it
    // lives in the bar the brand sits in and is positioned against that bar. It used to be appended
    // to <body> at page coordinates, so whenever the logo moved without changing size (the account
    // menu opening on a phone, admin links appearing after sign-in) it was left floating behind.
    const barNode = brand.closest('header, .pp-side') || brand.parentElement;
    const positioned = getComputedStyle(barNode).position !== 'static';
    if (!positioned) barNode.classList.add('seasonal-bar');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'seasonal-motion';
    barNode.append(button);
    motionButtons.add(button);
    button.onclick = () => { write(motionKey, read(motionKey) === 'paused' ? 'playing' : 'paused'); updateMotion(); };

    function layout() {
      const anchor = brand.getBoundingClientRect();
      const mark = logo.getBoundingClientRect();
      const word = title.getBoundingClientRect();
      // Everything is placed relative to the brand link (the overlay's position: relative parent).
      // The ceiling is the top of the bar the brand sits in: <header> on the public pages, the
      // portal sidebar (.pp-side) on account pages. Both rects move together when the page scrolls,
      // so their difference never depends on scroll position. (It used to fall back to the viewport
      // top when there was no <header>, which pushed the hat down by the scroll distance on every
      // mobile resize — over the booking calendar.)
      const bar = barNode.getBoundingClientRect();
      const ceiling = bar.top - anchor.top;
      const left = mark.left - anchor.left, top = mark.top - anchor.top;
      const w = mark.width;
      const font = parseFloat(getComputedStyle(title).fontSize);
      crown.forEach((snow, i) => {
        const x = [-.34, -.18, 0, .18, .34][i];
        const y = .50 - Math.sqrt(.25 - x*x);
        place(snow, left + w * (.5 + x - .125), Math.max(ceiling, top + w * y - .035*w), .25*w, .11*w);
        snow.style.transform = 'rotate(' + x*125 + 'deg)';
      });
      const hatW = Math.min(font * 1.95, w*.77);
      const hatX = word.left - anchor.left - font*.22;
      const hatHeight = hatW*.74;
      const hatY = Math.max(ceiling + 1, word.top - anchor.top - hatHeight*.84);
      if (hat) place(hat, hatX, hatY, hatW, hatHeight);
      if (tip) place(tip, hatX - hatW*.29, hatY + hatHeight*.35, hatW*.45, hatHeight*.83);
      if (holly) {
        const size = w * .374;
        place(holly, Math.max(left - w * .127, -anchor.left), top + w * .643, size, size);
      }
      if (lights) {
        const height = Math.max(20, Math.min(28, font * 1.22));
        const y = word.bottom - font * .08;
        if (subtitle) {
          const unshiftedTop = subtitle.getBoundingClientRect().top - (parseFloat(subtitle.style.getPropertyValue('--seasonal-subtitle-offset')) || 0);
          const offset = Math.max(0, y + height * .9 + 2 - unshiftedTop);
          subtitle.style.setProperty('--seasonal-subtitle-offset', offset + 'px');
        }
        place(lights, word.left-anchor.left, y-anchor.top, word.width, height);
      }
      button.style.left = Math.max(0, mark.right - bar.left - barNode.clientLeft - 20) + 'px';
      button.style.top = mark.bottom - bar.top - barNode.clientTop - 21 + 'px';
    }
    const observer = new ResizeObserver(layout);
    [barNode, brand, logo, title].forEach(node => observer.observe(node));
    document.fonts?.ready.then(layout);
    layout();
    return {layout, remove() { observer.disconnect(); subtitle?.style.removeProperty('--seasonal-subtitle-offset'); overlay.remove(); button.remove(); motionButtons.delete(button); if (!positioned) barNode.classList.remove('seasonal-bar'); brand.classList.remove('seasonal-brand'); }};
  }

  function update() {
    const active = enabled(new Date());
    if (current?.active !== active) {
      current?.instances.forEach(instance => instance.remove());
      const instances = active ? [...document.querySelectorAll('a.brand')].map(decorate).filter(Boolean) : [];
      current = {active, instances};
      refreshGeometry = () => instances.forEach(instance => instance.layout());
      updateMotion();
    }
  }
  addEventListener('resize', () => refreshGeometry());
  addEventListener('pageshow', update);
  addEventListener('storage', event => { if (event.key === modeKey) update(); if (event.key === motionKey) updateMotion(); });
  document.addEventListener('visibilitychange', update);
  setInterval(update, 30000);
  update();
})();
