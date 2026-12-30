import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { monitorSound } from '../game/shared/check-audio.mjs';
import { itinerary } from '../game/journey/segments.ts';

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function installLoadingProbe(page) {
  await page.addInitScript(() => {
    window.__loadingSamples = [];
    const timer = setInterval(() => {
      const root = document.querySelector('#loading');
      if (!root) {
        if (window.sceneReady) clearInterval(timer);
        return;
      }
      const progress = root.querySelector('#loading-progress');
      const snapshot = {
        value: Number(progress?.getAttribute('aria-valuenow')),
        stage: root.querySelector('#loading-stage')?.textContent?.trim() ?? '',
        state: root.dataset.state ?? 'loading',
      };
      const last = window.__loadingSamples.at(-1);
      if (!last || last.value !== snapshot.value || last.stage !== snapshot.stage || last.state !== snapshot.state)
        window.__loadingSamples.push(snapshot);
    }, 12);
  });
}

async function delayMapResponses(page) {
  await page.route('**/*', async (route) => {
    if (/\.(?:jpe?g|hdr)(?:\?|$)/i.test(route.request().url())) await delay(650);
    await route.continue();
  });
}

async function accelerate(page, mobile) {
  if (!mobile) {
    await page.keyboard.down('w');
    return () => page.keyboard.up('w');
  }
  const cdp = await page.context().newCDPSession(page);
  const b = await page.locator('[data-action="gas"]').boundingBox();
  const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  await send('touchStart', [{ x: b.x + b.width / 2, y: b.y + b.height / 2 }]);
  return () => send('touchEnd', []);
}

async function checkPage(page, url, mobile) {
  const errors = [];
  const origin = new URL(url).origin;
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
  page.on('request', (r) => {
    if (/^https?:/.test(r.url()) && new URL(r.url()).origin !== origin) errors.push(r.url());
  });
  page.on('response', (r) => { if (r.status() >= 400) errors.push(r.url()); });
  await page.addInitScript(monitorSound);
  await installLoadingProbe(page);
  await delayMapResponses(page);
  await page.goto(url + '?test#segment-01', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#loading [role="progressbar"]');
  assert.ok(await page.locator('#loading').isVisible());
  const opening = await page.locator('#loading-progress').evaluate((bar) => ({
    now: Number(bar.getAttribute('aria-valuenow')),
    min: bar.getAttribute('aria-valuemin'),
    max: bar.getAttribute('aria-valuemax'),
    text: bar.getAttribute('aria-valuetext'),
    stage: document.querySelector('#loading-stage')?.textContent?.trim(),
  }));
  assert.ok(opening.now >= 0 && opening.now <= 100);
  assert.equal(opening.min, '0');
  assert.equal(opening.max, '100');
  assert.match(opening.text, /^\d+%$/);
  assert.ok(opening.stage);
  await page.waitForFunction(() => window.sceneReady || document.body.innerText.includes('失败'), null, { timeout: 90000 });
  await page.waitForSelector('#loading', { state: 'detached', timeout: 5000 });
  const samples = await page.evaluate(() => window.__loadingSamples);
  assert.ok(samples.length >= 3, '加载过程应记录到多个真实阶段');
  for (let i = 0; i < samples.length; i++) {
    assert.ok(samples[i].value >= 0 && samples[i].value <= 100);
    assert.ok(samples[i].stage);
    if (i) assert.ok(samples[i].value >= samples[i - 1].value, '加载进度不能倒退');
  }
  assert.ok(samples.some((sample) => sample.stage === '读取场景素材'));
  assert.ok(samples.some((sample) => sample.stage === '编译场景着色器'));
  assert.ok(samples.some((sample) => sample.state === 'ready' && sample.value === 100));
  assert.deepEqual(errors, []);
  assert.ok(await page.evaluate(() => window.sceneReady && window.inchAway.active));
  const pose = () => page.evaluate(() => ({ ...journey.state.ride }));
  const start = await pose();
  const release = await accelerate(page, mobile);
  await page.waitForFunction(() => journey.state.ride.speed > 0 && window.soundStarts.some(
    (s) => s.loop && Math.round(s.length) === 31,
  ));
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await page.waitForFunction(() => !inchAway.active && master.context.state === 'suspended');
  const paused = await pose();
  assert.ok(paused.z < start.z);
  assert.equal(paused.speed, 0);
  assert.equal(await page.locator('.held').count(), 0);
  await release();
  await page.waitForTimeout(250);
  assert.equal(await page.evaluate(() => master.context.state), 'suspended');
  assert.deepEqual(await pose(), paused);
  await page.evaluate(() => window.dispatchEvent(new Event('pageshow')));
  await page.waitForFunction(() => inchAway.active && master.context.state === 'running' && master.gain.value > 0.9);
  assert.equal((await pose()).z, paused.z);

  const select = (selector) => mobile ? page.tap(selector) : page.click(selector);
  await select('#choose-segment');
  await page.waitForSelector('#segments[open]');
  assert.equal(await page.locator('#segments [data-segment]').count(), itinerary.list.length);
  assert.equal(await page.locator('#segments [data-portal]').count(), itinerary.links.length);
  await page.evaluate(() => Promise.all([...document.querySelectorAll('#segments img')].map((img) => img.decode())));
  await select('#segments [data-segment="05"]');
  await page.waitForSelector('#segments', { state: 'hidden' });
  assert.equal(new URL(page.url()).hash, '#segment-05');
  assert.equal((await pose()).z, itinerary.byHash.get('#segment-05').start.z);
  assert.deepEqual(errors, []);
  console.log(mobile ? 'Touch' : 'Keyboard', 'driving, background release, sound, picker and local assets passed');
}

async function checkFailure(browser, url) {
  const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
  await page.route('**/*', async (route) => {
    if (/\.hdr(?:\?|$)/i.test(route.request().url())) await route.abort('failed');
    else await route.continue();
  });
  await page.goto(url + '?test', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#loading')?.dataset.state === 'error', null, {
    timeout: 30000,
  });
  assert.equal(await page.locator('#loading-stage').textContent(), '载入失败');
  assert.match(await page.locator('#loading-detail').textContent(), /支持 WebGL 2/);
  assert.equal(await page.locator('#loading').getAttribute('aria-busy'), 'false');
  console.log('Failure state passed');
  await page.close();
}

const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
let browser;
try {
  browser = await chromium.launch({
    channel: 'chrome',
    args: process.platform === 'darwin' ? ['--enable-gpu', '--use-angle=metal'] : ['--enable-gpu'],
  });
  for (const mobile of [false, true]) {
    const page = await browser.newPage({
      hasTouch: mobile,
      viewport: mobile ? { width: 390, height: 844 } : { width: 1240, height: 720 },
    });
    await checkPage(page, server.resolvedUrls.local[0], mobile);
    await page.close();
  }
  await checkFailure(browser, server.resolvedUrls.local[0]);
} finally {
  await browser?.close();
  await server.close();
}
