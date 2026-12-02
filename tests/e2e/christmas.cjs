const assert = require('node:assert/strict');
const { mkdirSync } = require('node:fs');
const { resolve, join } = require('node:path');
const { homedir } = require('node:os');
const puppeteer = require(process.env.PUPPETEER_CORE || '/Users/mike/.npm/_npx/0f94ee7615faf582/node_modules/puppeteer-core');
const base = 'http://127.0.0.1:8789/';
const directory = resolve(process.env.CHRISTMAS_CAPTURE_DIR || join(homedir(), 'Documents', 'Palmer Christmas review'));

(async () => {
  mkdirSync(directory, {recursive:true});
  const browser = await puppeteer.launch({executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless:true});
  try {
    const page = await browser.newPage();
    const assets = [];
    await page.setRequestInterception(true);
    page.on('request', request => {
      if (request.url().includes('/images/christmas/')) assets.push(request.url());
      return request.url().startsWith(base) ? request.continue() : request.abort();
    });
    await page.evaluateOnNewDocument(() => {
      const RealDate=window.Date;
      window.testDate='2026-12-02T12:00:00Z';
      window.Date=class extends RealDate {constructor(...args){super(...(args.length ? args : [window.testDate]));}};
    });
    const visit = path => page.goto(base+path, {waitUntil:'networkidle0'});
    const brand = () => page.$eval('header a.brand', el => ({name:el.querySelector('strong').textContent, link:el.getAttribute('href'), image:el.querySelector('img').getAttribute('src')}));
    const resize = width => page.setViewport({width,height:Math.max(720, width/2)});
    const active = () => page.$('.seasonal-overlay');
    const set = async date => {
      await page.evaluate(date=>{window.testDate=date; window.dispatchEvent(new Event('pageshow'));},date);
    };
    await resize(1440);
    await visit('');
    assert.ok(await active());
    assert.equal(await page.$('.remembrance-poppy'),null);
    const identity=await brand();
    const seasonalHeight=await page.$eval('header', node=>node.offsetHeight);
    assert.equal(await page.$$eval('.seasonal-light-even', nodes=>nodes.length),16);
    await set('2026-11-30T23:59:59Z');
    assert.equal(await active(),null);
    assert.deepEqual(await brand(),identity);
    assert.equal(await page.$eval('header', node=>node.offsetHeight),seasonalHeight);
    await set('2026-12-01T00:00:00Z');
    assert.ok(await active());
    await set('2027-01-05T23:59:59Z');
    assert.ok(await active());
    await set('2027-01-06T00:00:00Z');
    assert.equal(await active(),null);

    await page.evaluate(()=>localStorage.setItem('palmers-christmas','off'));
    assets.length=0;
    await visit('');
    assert.equal(await active(),null);
    assert.equal(assets.length,0);
    await (await page.$('header')).screenshot({path:join(directory,'undecorated.png')});
    await page.evaluate(()=>localStorage.setItem('palmers-christmas','on'));
    await visit('');
    await page.click('.seasonal-motion');
    assert.equal(await page.$eval('.seasonal-tip', node=>getComputedStyle(node).animationPlayState),'paused');
    await page.click('.seasonal-motion');
    assert.equal(await page.$eval('.seasonal-tip', node=>getComputedStyle(node).animationPlayState),'running');
    // Capture deterministic phases. The cable stays mounted while illuminations trade places.
    const phase = ms => page.evaluate(ms=>document.getAnimations().filter(a=>a.animationName?.startsWith('seasonal-')).forEach(a=>{a.pause();a.currentTime=ms;}),ms);
    const values = () => page.evaluate(()=>[...document.querySelectorAll('.seasonal-light')].slice(0,4).map(n=>getComputedStyle(n).opacity));
    await phase(0);
    assert.deepEqual(await values(),['1','1','0','0']);
    const bobble=await page.$eval('.seasonal-tip', node=>getComputedStyle(node).transform);
    await phase(1500);
    assert.deepEqual(await values(),['0','0','1','1']);
    assert.notEqual(await page.$eval('.seasonal-tip', node=>getComputedStyle(node).transform),bobble);
    assert.equal(await page.$$eval('.seasonal-lights svg > g',nodes=>nodes.length),16);
    for(const width of [320,375,390,768,1024,1440,1920]) {
      await resize(width);
      await phase(0);
      const bounds=await page.evaluate(()=>{
        const hats=[...document.querySelectorAll('.seasonal-image')].filter(node=>node.style.backgroundImage.includes('hat.webp')||node.style.backgroundImage.includes('holly.webp'));
        const b=hats.map(n=>n.getBoundingClientRect());
        return {viewport:innerWidth, document:document.documentElement.scrollWidth, min:Math.min(...b.map(x=>x.left)), top:Math.min(...b.map(x=>x.top)), max:Math.max(...b.map(x=>x.right))};
      });
      assert.ok(bounds.document<=width && bounds.min>=-1 && bounds.top>=-1 && bounds.max<=width,JSON.stringify(bounds));
      await (await page.$('header')).screenshot({path:join(directory,'header-'+width+'.png')});
    }
    await resize(390);
    await page.click('.hb-menu');
    assert.equal(await page.$eval('.hb-menu',node=>node.getAttribute('aria-expanded')),'true');
    await page.click('.hb-menu');
    await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
    assert.equal(await page.$eval('.seasonal-tip', node=>getComputedStyle(node).animationName),'none');
    assert.ok((await values()).every(opacity=>Number(opacity)>.5));
    await page.emulateMediaFeatures([]);
    await resize(1024);
    const frames=join(directory,'frames');
    mkdirSync(frames,{recursive:true});
    for(let i=0;i<30;i++){
      await phase(i*100);
      await (await page.$('header')).screenshot({path:join(frames,String(i).padStart(2,'0')+'.png')});
    }
    for(const path of ['login.html','register.html','book.html']) {
      await visit(path);
      assert.ok(await active(),path);
      assert.deepEqual(await brand(),identity);
    }
    console.log('PASS: seven viewports; unchanged home brand and header height; London boundaries; overrides; no offseason artwork; 16 bulbs; alternating lighting and independent tip; pause, reduced motion, mobile navigation and login/register/booking page smoke.');
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
