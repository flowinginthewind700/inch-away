import { checkForestSound, checkRecording, monitorSound } from '../shared/check-audio.mjs';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { section, colS, exitZ as endZ } from '../segment-03/src/route.ts';
import { startZ, handoff } from './src/route.ts';
import { exitZ as forestExit } from '../segment-01/src/route.ts';
import { createItinerary, itinerary, segments } from '../journey/segments.ts';
import { localPoint, crossGate } from '../journey/passage.ts';

assert.equal(forestExit, startZ);
const meadow = itinerary.list[1].start;
for (const [i, segment] of itinerary.list.entries()) {
  const { start, hash } = segment;
  assert.equal(itinerary.byHash.get(hash), segment);
  assert.equal(itinerary.at(start.z), segment);
  if (!i) continue;
  const link = itinerary.links[i - 1];
  const { source, target } = link.forward;
  assert.notEqual(itinerary.list[i - 1].handoff, start);
  assert.ok(source.z > target.z && target.z > start.z);
  assert.equal(itinerary.at(source.z), itinerary.list[i - 1]);
  assert.equal(itinerary.at(target.z), segment);
  const pose = crossGate(link.forward, { x: 0.214, z: -0.037 }, source.yaw + 0.131);
  const back = crossGate(link.reverse, localPoint(target, pose.x, pose.z), pose.yaw);
  const restored = localPoint(source, back.x, back.z);
  assert.ok(
    Math.abs(restored.x - 0.214) < 1e-8 &&
      Math.abs(restored.z + 0.037) < 1e-8 &&
      Math.abs(back.yaw - source.yaw - 0.131) < 1e-8,
  );
}
{
  const [first, second, third] = segments;
  const shortened = createItinerary([first, second, third]);
  assert.equal(shortened.last.exitZ, endZ);
  assert.equal(shortened.links.length, 2);
  assert.equal(shortened.last.doors.length, 1);
  assert.throws(() => createItinerary([first, first]), /编号/);
  assert.throws(() => createItinerary([first, second, { ...third, handoff }]), /接点/);
  assert.throws(() => createItinerary([first, second, { ...third, lane: null }]), /道路/);
  assert.throws(() => createItinerary([first, { ...second, entryS: 112 }]), /传送门/);
  console.log('Portal order, independent departures and inverse transforms passed');
}

await checkRecording(new URL('../index.html', import.meta.url), new URL('./src/birds.m4a', import.meta.url));

const browser = await chromium.launch({
  channel: 'chrome',
  args: process.platform === 'darwin' ? ['--enable-gpu', '--use-angle=metal'] : ['--enable-gpu'],
});
try {
  for (const mobile of [false, true]) {
    const page = await browser.newPage({
      offline: true,
      hasTouch: mobile,
      viewport: mobile ? { width: 390, height: 844 } : { width: 1240, height: 720 },
    });
    const issues = [];
    page.on('request', (r) => {
      if (/^https?:/.test(r.url())) issues.push(r.url());
    });
    page.on('pageerror', (e) => issues.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') issues.push(m.text().slice(0, 400));
    });
    const url = new URL('../index.html?test', import.meta.url);
    if (mobile) url.hash = 'post';
    await page.addInitScript(monitorSound);
    await page.goto(url.href);
    await page.waitForFunction(() => window.sceneReady || document.body.innerText.includes('失败'), null, {
      timeout: 90000,
    });
    assert.deepEqual(issues, []);
    const pose = () => page.evaluate(() => ({ ...journey.state.ride }));
    const initial = await pose();
    assert.equal(initial.z, mobile ? startZ : 8.7);
    assert.equal(initial.limit, itinerary.last.exitZ);
    const current = () => page.locator('#segments [aria-current="step"]').getAttribute('data-segment');
    assert.equal(await current(), '01');
    assert.equal(await page.locator('#segments [data-segment]').count(), itinerary.list.length);
    assert.equal(await page.locator('#segments').isVisible(), false);
    if (!mobile) {
      // Only this test supplies steering. Use the actual obstacle layout and physics.
      const trip = await page.evaluate(() => {
        const { road, obstacles, nearby, state } = journey;
        const r = { ...state.ride };
        let maxError = 0;
        for (let i = 0; i < 16200 && r.z > r.limit + 0.3 && !r.blocked; i++) {
          const error = Math.atan2(r.x - road.lane(r.z - 2.3), 2.3) - r.yaw;
          const turn = Math.sign(1.22 * error - r.steer);
          road.drive(r, 1 / 30, { gas: true, reverse: false, brake: false, turn }, nearby(r.z));
          maxError = Math.max(maxError, Math.abs(r.x - road.lane(r.z)));
        }
        return {
          z: r.z,
          blocked: r.blocked,
          maxError,
          post: obstacles.filter((o) => o.name === '林间邮局').length,
          mailboxes: obstacles.filter((o) => o.name === '邮筒').length,
          candidates: nearby(-114).length,
          total: obstacles.length,
        };
      });
      assert.equal(trip.blocked, null);
      assert.ok(trip.z <= itinerary.last.exitZ + 0.3 && trip.maxError < 0.5);
      assert.equal(trip.post, 3); // One cabin has three collision circles.
      assert.equal(trip.mailboxes, 2);
      assert.ok(trip.candidates < trip.total / 2);
      console.log('Treehouse → station → col → lake → old oak → tidal lighthouse', trip);

      // Check the rolling approach, the actual station supports and the road up to the lake.
      const line = Array.from({ length: -endZ - 855 }, (_, i) => {
        const s = 856 + i,
          p = section(s);
        return { x: p.x, z: -s, yaw: -Math.atan(p.slope), y: p.y };
      });
      const pass = await page.evaluate(
        ({ line, limit }) => {
          const { road, nearby, scene, obstacles } = journey;
          const mountain = road.itinerary.list[2];
          const samples = line.map(({ x, z, yaw }) => [
            road.height(x, z),
            mountain.blockedBy(x, z, yaw, nearby(z), limit),
          ]);
          for (let x = 1; x < 16; x += 0.5) {
            const collision = mountain.blockedBy(x, -858, -Math.PI / 2, nearby(-858), limit);
            if (collision) throw new Error('Station clearing: ' + collision);
          }
          const lodge = scene.getObjectByName('云脊气象小站');
          // Probe the two foundations, the bottom step and the windsock in
          // station-local coordinates, including the downhill corners.
          const probe = lodge.position.clone();
          let gap = 0;
          for (const [cx, cz, w, d] of [
            [0, 0.55, 3.52, 2.73],
            [-0.8, 4.19, 1.08, 0.17],
            [-4.1, -4.4, 1.95, 1.95],
            [4.15, 2.35, 0.2, 0.2],
          ]) {
            for (let i = -8; i <= 8; i++) {
              for (const k of [-1, 1]) {
                for (const [u, v] of [
                  [k, i / 8],
                  [i / 8, k],
                ]) {
                  const p = lodge.localToWorld(probe.set(cx + u * w, 0, cz + v * d));
                  gap = Math.max(gap, Math.abs(road.height(p.x, p.z) - p.y));
                }
              }
            }
          }
          const fences = obstacles.filter((o) => o.z <= -812 && /护栏|栅栏|木栏|护桩/.test(o.name));
          return {
            samples,
            gap,
            fences,
            station: Boolean(lodge),
            concrete: Boolean(scene.getObjectByName('Station apron')),
            lookout: Boolean(scene.getObjectByName('冰湖望台') || scene.getObjectByName('暖溪温泉镇')),
            landscape: ['云瀑湾', '云上林岛', '悬泉', '瀑底水雾', '雾凇桦树', '风中枫叶', '湖上白鸥'].every(
              (name) => !!scene.getObjectByName(name),
            ),
            oldAsphalt: Boolean(scene.getObjectByName('Switchback asphalt')),
            parkingBlocks: obstacles.some((o) => o.name === '停车挡块'),
          };
        },
        { line, limit: endZ },
      );
      assert.ok(
        pass.station &&
          !pass.lookout &&
          pass.landscape &&
          !pass.oldAsphalt &&
          !pass.concrete &&
          !pass.parkingBlocks,
      );
      assert.ok(pass.gap < 0.01, 'observatory foundation gap ' + pass.gap);
      assert.deepEqual(pass.fences, []);
      assert.ok(pass.samples[20][0] - pass.samples[0][0] > 1.2, 'rise through station');
      for (const [i, [height, block]] of pass.samples.entries()) {
        assert.equal(block, null, 'clear road at ' + i);
        assert.ok(Math.abs(height - line[i].y) < 0.031, 'wheel contact at ' + i);
      }
      const peak = pass.samples[colS - 856][0];
      assert.ok(peak > pass.samples[0][0] + 35 && peak > pass.samples.at(-1)[0] + 8);
      assert.ok(line[colS - 856].x > 80 && line[50].x > 10);
      console.log('Station clearing → right traverse → col → autumn bay passed');

      // Keep the camera running between samples: setPose alone bypasses the
      // travelling mount. Measure the lens and pitch, not wheel suspension.
      const travel = await page.evaluate(() => {
        const { camera, road, state, nearby } = journey;
        const r = state.ride,
          saved = { ...r };
        const dt = 1 / 60;
        const peaks = [];
        for (const [s, spin, lift] of [
          [40, 0, -2.5],
          [806, 0, 0],
          [944, Math.PI, -2.5],
          [1339, 0, 0],
          [1384, 0, 0],
        ]) {
          setPose(road.lane(-s), -s, road.yaw(-s), spin, lift);
          r.speed = 4.725;
          let last,
            maxPitch = 0,
            maxFov = 0;
          for (let i = 0; i < 56; i++) {
            const error = Math.atan2(r.x - road.lane(r.z - 2.3), 2.3) - r.yaw;
            const turn = Math.sign(1.22 * error - r.steer);
            road.drive(r, dt, { gas: true, reverse: false, brake: false, turn }, nearby(r.z));
            r.elevation += (road.height(r.x, r.z) - r.elevation) * (1 - Math.exp(-dt * 5.2));
            drawFrame(dt);
            const pitch = (Math.asin(camera.getWorldDirection(camera.position.clone()).y) * 180) / Math.PI;
            if (last) {
              maxPitch = Math.max(maxPitch, Math.abs(pitch - last.pitch));
              maxFov = Math.max(maxFov, Math.abs(camera.fov - last.fov));
            }
            last = { pitch, fov: camera.fov };
          }
          peaks.push({ s, maxPitch, maxFov, blocked: r.blocked });
        }
        Object.assign(r, saved);
        setPose(saved.x, saved.z, saved.yaw);
        return peaks;
      });
      for (const p of travel) {
        assert.ok(!p.blocked && p.maxFov < 1 && p.maxPitch < (p.s === 806 ? 0.15 : 0.6), JSON.stringify(p));
      }
      console.log('Driving camera stability passed', travel);
    }

    const cdp = mobile ? await page.context().newCDPSession(page) : null;
    async function hold(action) {
      const key = action === 'gas' ? 'w' : 's';
      if (!mobile) {
        await page.keyboard.down(key);
        return () => page.keyboard.up(key);
      }
      const b = await page.locator('[data-action=' + action + ']').boundingBox();
      const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
      await touch('touchStart', [{ x: b.x + b.width / 2, y: b.y + b.height / 2 }]);
      return () => touch('touchEnd', []);
    }

    await page.evaluate(() => {
      window.originalCanvas = document.querySelector('canvas');
      window.originalRide = journey.state.ride;
      setPose(0.28, -111, 0, 0.24, 0.16, 0.9);
    });
    const releaseGas = await hold('gas');
    await page.waitForFunction(() => journey.state.ride.z < -115, null, { timeout: 10000 });
    const crossing = await pose();
    assert.ok(Math.abs(crossing.speed - 4.725) < 1e-6, 'full forward speed across the post office');
    assert.ok(crossing.distance >= 4 && !crossing.blocked);
    assert.equal(crossing.yaw, 0);
    assert.equal(await current(), '01');
    assert.equal(page.url(), url.href);
    assert.equal(await page.locator('#next').isVisible(), false);
    assert.deepEqual(
      await page.evaluate(() => {
        const { spin, lift, zoom } = journey.state;
        return [
          spin,
          lift,
          zoom,
          originalCanvas === document.querySelector('canvas'),
          JSON.parse(localStorage.getItem('acorn-post.episode1.exit')).z,
        ];
      }),
      [0.24, 0.16, 0.9, true, startZ],
    );
    await releaseGas();
    const releaseReverse = await hold('reverse');
    await page.waitForFunction(() => journey.state.ride.z > -112, null, { timeout: 10000 });
    assert.ok(Math.abs((await pose()).speed + 2.85) < 1e-6, 'full reverse speed back into the forest');
    assert.equal(await current(), '01');
    await releaseReverse();
    // Reversing across the post office must keep the same ambient sources.
    await checkForestSound(page, [2, 4, 31]);

    // Revisit both ends and the post office after unloading high-detail terrain.
    const samples = await page.evaluate(() => {
      const { road, renderer, scene, detail } = journey;
      const canvas = document.createElement('canvas');
      canvas.width = 40;
      canvas.height = 24;
      const ctx = canvas.getContext('2d');
      return [
        114, 282, 618, 856, 974, 1054, 1146, 1220, 1346, 1388, 1444, 1535, 1584, 1806, 2008, 2140, 2312, 2004,
        1799, 1392, 1346, 856, 114, -8, 114,
      ].map((s) => {
        setPose(road.lane(-s), -s, road.yaw(-s), s === 114 ? Math.PI : 0);
        ctx.drawImage(originalCanvas, 0, 0, 40, 24);
        const red = ctx.getImageData(0, 0, 40, 24).data.filter((_, i) => i % 4 === 0);
        let floors = 0;
        scene.traverse((o) => {
          if (o.name === 'Alpine floor' && Math.abs(o.geometry.boundingSphere.center.z + s) < 10) floors++;
        });
        return {
          s,
          contrast: Math.max(...red) - Math.min(...red),
          tiles: detail.active.size,
          geometries: renderer.info.memory.geometries,
          floors,
        };
      });
    });
    assert.ok(
      samples.every((s) => s.contrast > 70 && s.tiles <= 12),
      JSON.stringify(samples),
    );
    console.log(
      'Terrain revisits (geometries)',
      samples.filter((p) => [114, 2008, 2312].includes(p.s)).map(({ s, geometries }) => [s, geometries]),
    );
    assert.ok(samples.filter((s) => s.s === 114).every((s) => s.floors === 1));
    assert.ok(samples.at(-1).geometries <= samples.at(-3).geometries + 5, JSON.stringify(samples));
    // The nose may overhang the plane. Park there, then creep across in both directions.
    const crawl = await page.evaluate(() => {
      const { road, nearby, state } = journey;
      function run({ source, sign, key }, offset, gap) {
        const { x, z, yaw } = source,
          c = Math.cos(yaw),
          s = Math.sin(yaw);
        const r = {
          ...state.ride,
          x: x + c * offset + s * gap * sign,
          z: z - s * offset + c * gap * sign,
          yaw,
          follow: yaw,
          speed: 0,
          steer: 0,
          distance: 0,
          blocked: null,
          transfer: null,
        };
        function tick(d) {
          road.drive(r, 1 / 60, { gas: d === 1, reverse: d === -1, brake: !d, turn: 0 }, nearby(r.z));
        }
        const initial = r.z;
        for (let i = 0; i < 20; i++) tick(0);
        if (r.z !== initial || r.transfer) return key + ' moved at rest';
        let count = 0;
        for (let i = 0; i < 21; i++) {
          tick(sign);
          if (r.transfer === key) {
            count++;
            r.transfer = null;
          }
        }
        if (!offset)
          return count === 1 && Math.abs(r.z - z) > 50 && Math.abs(r.distance) < 0.3 && !r.blocked
            ? null
            : key + ' crawl failed';
        if (count || r.blocked !== '传送门边缘') return key + ' edge ' + r.blocked;
        for (let i = 0; i < 12; i++) tick(-sign);
        return r.blocked || r.speed * sign >= 0 ? key + ' trapped' : null;
      }
      const { links } = road.itinerary;
      return [
        ...links.flatMap(({ forward, reverse }) => [run(forward, 0, 0.045), run(reverse, 0, 0.045)]),
        run(links[0].forward, 1.85, 1.58),
      ].filter(Boolean);
    });
    assert.deepEqual(crawl, []);
    // Use actual keyboard/touch input on both sides of each portal.
    // Start on the plane's normal so this test needs no steering.
    const checkSky = async (id) => {
      const sky = await page.evaluate(() => weather.settings);
      assert.equal(sky.preset, id === '03' ? 'snow' : 'fair');
      if (id === '03') assert.deepEqual([sky.cover, sky.haze, sky.elevation, sky.azimuth], [37, 18, 7, 122]);
      else assert.equal(sky.haze, id === '04' ? 40 : 0);
    };
    for (const { forward } of itinerary.links) {
      const { source, target, to } = forward;
      await page.evaluate(({ x, z, yaw }) => {
        setPose(
          x + 4.5 * Math.sin(yaw) + 0.14 * Math.cos(yaw),
          z + 4.5 * Math.cos(yaw) - 0.14 * Math.sin(yaw),
          yaw,
          0.12,
          0.18,
          0.93,
        );
      }, source);
      const seen = await page.evaluate(
        () => journey.gateway.root.visible && journey.scene.getObjectByName('门中远景').visible,
      );
      assert.ok(seen, forward.key + ' door preview');
      const stop = await hold('gas');
      await page.waitForFunction((z) => journey.state.ride.z < z + 0.25, target.z, { timeout: 12000 });
      const crossed = await pose();
      assert.equal(await current(), to);
      await checkSky(to);
      assert.equal(crossed.blocked, null);
      assert.ok(crossed.speed > 4.7 && Math.abs(crossed.yaw - target.yaw) < 1e-6);
      assert.ok(Math.abs(localPoint(target, crossed.x, crossed.z).x - 0.14) < 1e-5);
      assert.equal(await page.locator('#next').isVisible(), false);
      assert.deepEqual(
        await page.evaluate(() => {
          const { spin, lift, zoom, ride } = journey.state;
          return [spin, lift, zoom, originalCanvas === journey.renderer.domElement, ride === originalRide];
        }),
        [0.12, 0.18, 0.93, true, true],
      );
      await stop();
      const back = await hold('reverse');
      await page.waitForFunction((z) => journey.state.ride.z > z + 0.4, source.z, { timeout: 12000 });
      const returned = await pose();
      assert.equal(await current(), itinerary.at(source.z).id);
      await checkSky(itinerary.at(source.z).id);
      assert.ok(returned.speed < -2.8 && !returned.blocked);
      assert.ok(Math.abs(localPoint(source, returned.x, returned.z).x - 0.14) < 1e-5);
      assert.equal(page.url(), url.href);
      await back();
    }
    console.log('Four two-way portals, heading, lateral offset, speed and camera passed');
    const activate = (selector) => (mobile ? page.tap(selector) : page.click(selector));
    const choose = async (id) => {
      await activate('#choose-segment');
      await page.waitForSelector('#segments[open]');
      await activate('[data-segment="' + id + '"]');
      await page.waitForSelector('#segments', { state: 'hidden' });
      assert.equal(await current(), id);
      assert.equal(new URL(page.url()).hash, '#segment-' + id);
    };
    for (const { id, start } of itinerary.list) {
      await choose(id);
      await checkSky(id);
      const r = await pose();
      assert.deepEqual([r.x, r.z], [start.x, start.z]);
      assert.ok(Math.abs(r.yaw - start.yaw) < 1e-12, 'departure heading');
      assert.equal(r.limit, itinerary.last.exitZ);
      assert.deepEqual([r.distance, r.speed, r.steer, r.blocked, r.brake], [0, 0, 0, null, false]);
      assert.equal(
        await page.evaluate(() => journey.snow.pack.stamps),
        id === '03' ? 4 : 0,
        'a fresh start leaves only the four parked wheel prints on snow',
      );
      assert.equal(await page.locator('#next').isVisible(), false);
      assert.deepEqual(
        await page.evaluate(() => {
          const { ride, spin, lift, zoom } = journey.state;
          return [
            originalCanvas === document.querySelector('canvas'),
            originalRide === ride,
            journey.road.itinerary
              .at(ride.z)
              .blockedBy(ride.x, ride.z, ride.yaw, journey.obstacles, ride.limit),
            spin,
            lift,
            zoom,
          ];
        }),
        [true, true, null, 0, 0, 1],
      );
    }
    // Moving away unloads high-detail terrain but keeps wheel impressions.
    // Only an explicit restart should erase the compacted surface.
    const tread = await page.evaluate(() => {
      const { road, car, snow } = journey;
      setPose(road.lane(-1056), -1056);
      const points = car.contacts.map(({ x, z }) => [x, z]);
      setPose(road.lane(-1341), -1341);
      setPose(road.lane(-1049), -1049);
      return points.map(([x, z]) => snow.pack.sample(x, z)[0]);
    });
    assert.ok(
      tread.length === 4 && tread.every((p) => p > 0.9),
      'snow tracks persist after a visit to the lake',
    );
    await choose('02');
    assert.equal(await page.evaluate(() => journey.snow.pack.stamps), 0);
    const stop = await hold('gas');
    await page.waitForFunction((z) => journey.state.ride.z < z - 0.3, meadow.z);
    if (mobile) {
      await stop();
      await activate('#choose-segment');
    } else {
      await page.keyboard.press('l');
      await stop();
    }
    const paused = await pose();
    assert.equal(paused.speed, 0);
    await page.keyboard.down('w');
    await page.waitForTimeout(130);
    await page.keyboard.up('w');
    assert.deepEqual(await pose(), paused);
    if (mobile) await activate('#segments header button');
    else await page.keyboard.press('Escape');
    await page.waitForSelector('#segments', { state: 'hidden' });
    await page.waitForTimeout(120);
    assert.equal((await pose()).z, paused.z);
    await choose('02');
    assert.equal((await pose()).z, meadow.z);
    await page.evaluate(() => {
      localStorage.setItem('acorn-post.episode1.exit', JSON.stringify({ x: 0.4, z: -114, yaw: 0.02 }));
      location.hash = 'post';
    });
    await page.waitForFunction(() => journey.state.ride.x === 0.4);
    await choose('02');
    assert.equal((await pose()).x, meadow.x);
    await page.evaluate(() => (location.hash = 'station'));
    await page.waitForFunction(() => journey.state.ride.z === -850);
    await page.evaluate(() => (location.hash = 'next'));
    await page.waitForFunction(() => journey.state.ride.z <= -855);
    assert.equal((await pose()).limit, itinerary.last.exitZ);
    await activate('#choose-segment');
    await activate('[data-portal="03"]');
    await page.waitForSelector('#segments', { state: 'hidden' });
    assert.equal(new URL(page.url()).hash, '#portal-03');
    assert.equal((await pose()).z, itinerary.portals.get('#portal-03').z);
    for (const [hash, approach] of itinerary.portals) {
      await page.evaluate((hash) => (location.hash = hash), hash);
      await page.waitForFunction(
        (z) => journey.state.ride.z === z && journey.gateway.root.visible,
        approach.z,
      );
      const r = await pose();
      assert.deepEqual([r.x, r.z], [approach.x, approach.z]);
      assert.ok(Math.abs(r.yaw - approach.yaw) < 1e-12, 'portal heading');
      assert.equal(await current(), hash.slice(-2));
    }
    await page.evaluate(() => {
      localStorage.setItem('acorn-post.episode2.exit', JSON.stringify({ x: 0.5, z: -872, yaw: 0 }));
      location.hash = 'next';
    });
    await page.waitForFunction((z) => journey.state.ride.z === z, itinerary.portals.get('#portal-02').z);
    await page.evaluate(() => (location.hash = 'segment-01'));
    await page.waitForFunction(() => journey.state.ride.z === 8.7);
    assert.equal((await pose()).limit, itinerary.last.exitZ);
    assert.equal(await current(), '01');
    // Go around to the front and drop to bumper height with a real drag.
    // Keep that vertical input for a full orbit on each part of the drive.
    await page.evaluate(() => setPose(journey.road.lane(-1345), -1345));
    const { width, height } = page.viewportSize();
    const from = { x: width * 0.75, y: height * 0.57 };
    const to = { x: width * 0.25, y: height * 0.4 };
    if (mobile) {
      for (const [type, touchPoints] of [
        ['touchStart', [from]],
        ['touchMove', [to]],
        ['touchEnd', []],
      ]) {
        await cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
      }
    } else {
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(to.x, to.y, { steps: 4 });
      await page.mouse.up();
    }
    await page.waitForFunction(() => journey.state.lift < -2.45);
    const drag = await page.evaluate(() => ({ spin: journey.state.spin, lift: journey.state.lift }));
    assert.ok(Math.abs(drag.spin - Math.PI) < 0.04);
    const orbits = await page.evaluate(() => {
      const { camera, road, car, state } = journey;
      const { lift } = state;
      return [9, 282, 1140, 1345, 1444, 1535, 2008, 2140].map((s) => {
        const yaw = road.yaw(-s);
        setPose(road.lane(-s), -s, yaw, 0, lift);
        const start = camera.position.clone();
        const samples = [];
        for (let i = 1; i <= 16; i++) {
          state.spin = (i * Math.PI) / 8;
          drawFrame(0);
          const p = camera.position;
          const center = car.position.clone().project(camera);
          const azimuth = Math.atan2(p.x - car.position.x, p.z - car.position.z);
          const ground = road.height(p.x, p.z);
          const surface = road.itinerary.at(-s).id === '05' ? Math.max(ground, 0) : ground;
          samples.push({
            clearance: p.y - surface,
            alignment: Math.cos(azimuth - yaw - state.spin),
            center,
            sky: camera.userData.lookingUp,
          });
        }
        const drift = start.distanceTo(camera.position);
        state.lift = -5.25;
        drawFrame(0);
        const skyDrift = start.distanceTo(camera.position);
        return { s, samples, drift, skyDrift, up: camera.getWorldDirection(start).y };
      });
    });
    for (const { s, samples, drift, skyDrift, up } of orbits) {
      assert.ok(drift < 1e-6 && skyDrift < 1e-6 && up > 0.98);
      for (const { clearance, alignment, center, sky } of samples) {
        // Snow lifts the minimum by 0.29, and a bank can nudge the lens up.
        assert.ok(clearance > 0.2 && clearance < 0.8, JSON.stringify({ s, clearance }));
        assert.ok(alignment > 0.9999 && sky === 0);
        assert.ok(Math.abs(center.x) < 0.15 && Math.abs(center.y) < 0.8 && Math.abs(center.z) < 1);
      }
    }
    // On clear ground a vertical drag must neither dolly in nor narrow
    // the lens, including when the player already chose a wider framing.
    const frames = await page.evaluate(() => {
      const { camera, car, road, state } = journey;
      return [1, 1.55].map((zoom) =>
        [0, 1.65, 5.25, -2.45, -4.45, -5.25].map((lift) => {
          setPose(road.lane(-2008), -2008, road.yaw(-2008), 0, lift, zoom);
          const p = camera.position.clone().sub(car.position);
          return { radius: Math.hypot(p.x, p.z), fov: camera.fov, zoom: state.zoom };
        }),
      );
    });
    for (const [start, ...tilts] of frames) {
      for (const shot of tilts) {
        assert.equal(shot.zoom, start.zoom);
        assert.ok(Math.abs(shot.radius - start.radius) < 0.001 && shot.fov >= start.fov - 0.01);
      }
    }
    await page.keyboard.press('r');
    assert.ok(await page.evaluate(() => journey.state.spin === 0 && journey.state.lift === 0));
    // Test the gesture itself. Setting the camera to the zenith directly
    // would not catch a sky view that is too hard to reach with one swipe.
    await page.evaluate(() => setPose(journey.road.lane(-2314), -2314));
    const point = (x, y) => ({ x: width * x, y: height * y });
    if (mobile) {
      for (const [type, touchPoints] of [
        ['touchStart', [point(0.48, 0.62)]],
        ['touchMove', [point(0.48, 0.185)]],
        ['touchEnd', []],
        ['touchStart', [point(0.24, 0.46), point(0.76, 0.46)]],
        ['touchMove', [point(0.37, 0.46), point(0.63, 0.46)]],
        ['touchEnd', []],
      ])
        await cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    } else {
      await page.mouse.move(width * 0.48, height * 0.62);
      await page.mouse.down();
      await page.mouse.move(width * 0.48, height * 0.185, { steps: 5 });
      await page.mouse.up();
      await page.mouse.wheel(0, 830);
    }
    await page.waitForFunction(
      () =>
        journey.state.zoom > 1.62 && journey.camera.getWorldDirection(journey.car.position.clone()).y > 0.98,
      null,
      { timeout: 6000 },
    );
    await page.keyboard.press('r');
    assert.ok(await page.evaluate(() => journey.state.zoom === 1 && journey.state.lift === 0));
    console.log(
      mobile ? 'Touch' : 'Mouse',
      'low 360° orbit, sky swipe, wide zoom and reset passed on all five routes',
    );
    assert.deepEqual(issues, []);
    console.log(mobile ? 'Touch' : 'Keyboard', 'crossing, return, preview, picker, pause and links passed');
    if (!mobile) {
      await page.goto(new URL('../index.html?capture#segment-02', import.meta.url).href);
      await page.waitForFunction(() => window.sceneReady, null, { timeout: 90000 });
      assert.equal((await pose()).z, meadow.z);
      assert.equal(await page.locator('#choose-segment, #segments').count(), 0);
      assert.equal(await page.locator('#hud').isVisible(), false);
      // Cross the old valley cut with the simulation clock stopped. At the
      // same viewpoint, forcing a completed distant tile back to its coarse
      // mesh must also leave the snow-line silhouette intact.
      const jumps = await page.evaluate(() => {
        const { renderer, road, detail } = journey;
        const canvas = document.createElement('canvas');
        canvas.width = 768;
        canvas.height = 432;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        const image = () => {
          ctx.drawImage(renderer.domElement, 0, 0, canvas.width, canvas.height);
          return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        };
        function changed(a, b) {
          let count = 0;
          for (let i = 0; i < a.length; i += 4) {
            const diff =
              Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
            if (diff > 75) count++;
          }
          return count;
        }
        const pose = (s) => setPose(road.lane(-s), -s);
        pose(1118);
        for (let i = 0; i < 36; i++) detail.update(-1118);
        const tile = [...detail.active].find((t) => t.center === -1198);
        const fine = tile.mesh.geometry;
        if (fine === tile.distant) throw new Error('Snow tile did not finish loading');
        drawFrame(0);
        const ready = image();
        tile.mesh.geometry = tile.distant;
        drawFrame(0);
        const slope = changed(ready, image());
        tile.mesh.geometry = fine;
        pose(1179.99999);
        const before = image();
        pose(1180.00001);
        const after = image();
        pose(1179.99999);
        return { slope, descent: changed(before, after), reverse: changed(after, image()) };
      });
      assert.ok(
        Object.values(jumps).every((n) => n < 400),
        JSON.stringify(jumps),
      );
      console.log('Valley and terrain transitions passed', jumps);
      assert.deepEqual(issues, []);
    }
    await page.close();
  }
} finally {
  await browser.close();
}
