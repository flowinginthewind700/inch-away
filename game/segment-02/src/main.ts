import { MeshStandardMaterial } from 'three';
import { brushPlants } from '../../shared/plant-contact.ts';
import { sceneFps } from '../../shared/frames.ts';
import { createWeather } from '../../shared/weather.ts';
import { powder } from '../../segment-03/src/powder.ts';
import { snowPass } from '../../segment-03/src/scree.ts';
import { passWeather, start as passStart, exitZ as passExit } from '../../segment-03/src/route.ts';
import { puddleMirror } from '../../shared/puddle-mirror.ts';
import { smooth } from './lib.ts';
import * as T from 'three';
import { runtime, loadFailed } from '../../shared/runtime.ts';
import { loadingProgress } from '../../shared/loading.ts';
import { terrainWindow } from '../../journey/terrain.ts';
import { glacialLakes, reflectionLayer } from './lakes.ts';
import { controls } from './controls.ts';
import { ground, height, lane } from './ground.ts';
import { postOffice, treelineForest } from './forest.ts';
import { meadow } from './meadow.ts';
import { landmarks } from './landmarks.ts';
import { water } from './water.ts';
import { beetle } from '../../shared/beetle.ts';
import { orbitCamera } from './orbit.ts';
import { sunlight, softenShadowBoundary } from './sunlight.ts';
import { drivingQuality } from '../../shared/driving-quality.ts';
import { cinema } from './cinema.ts';
import { laneYaw, openness, startZ, overlookS, treelineGateS } from './route.ts';

async function init() {
  const { scene, camera, renderer, el, capture, handheld, maps, mount } = await runtime(
    __THIRD__ ? '一寸远方3' : '一寸远方2',
  );
  const loading = loadingProgress();
  await loading.nextFrame('铺设道路与山谷', 49, '正在生成道路与地表');
  const followSun = sunlight(scene, renderer, capture, handheld);
  const detail = terrainWindow();
  const shadow = ground(scene, maps, null, detail.register);
  for (const obj of scene.children) {
    if ('isLight' in obj || obj.name === 'Alpine floor') obj.layers.enable(reflectionLayer);
  }
  await loading.nextFrame('搭建森林和高地', 58, '正在汇集邮局、树林与雪山');
  const obstacles = [];
  postOffice(scene, maps, obstacles);
  treelineForest(scene, maps, obstacles);
  const updateMeadow = meadow(scene, maps, obstacles);
  const highlands = new T.Group();
  scene.add(highlands);
  const updateLandmarks = landmarks(highlands, maps, obstacles);
  const showPass = snowPass(highlands, maps, obstacles);
  camera.layers.enable(2);
  highlands.traverse((o) => {
    if (!o.layers.isEnabled(2)) o.layers.enable(reflectionLayer);
  });
  await loading.nextFrame('装配车辆与湖水', 69, '正在准备车身、湖面与倒影');
  const updateLakes = glacialLakes(scene, renderer, handheld, maps);
  const car = beetle(scene, maps.brown_mud_02_diff, {
    handheld,
    landscapeLayer: reflectionLayer,
    openness,
  });
  const snow = powder(scene, car, height);
  const mirror = puddleMirror(scene, renderer, camera, car, handheld);
  car.setDirt(Number(new URLSearchParams(location.search).get('dirt')));
  const updateWater = water(scene, car, maps, mirror);
  await loading.nextFrame('编排光影与天气', 80, '正在初始化天空、风雪与后处理');

  scene.traverse((o) => {
    if (!('material' in o) || !(o.material instanceof MeshStandardMaterial)) return;
    o.material.envMapIntensity = o.material.roughness < 0.19 ? 0.85 : 0.36;
  });
  softenShadowBoundary(scene);
  const weather = createWeather(scene, renderer, camera, capture, handheld);
  const quality = drivingQuality();
  const render = cinema(renderer, camera, scene, weather.drops);

  let parked = -1,
    previousSteer = 0;

  // Named static viewpoints for offline verification renders across the scenic milestones.
  const scenicShots = __THIRD__
    ? [856, 894, 941, 1016, 1046, 1067, 1146, 1178, 1226, 1313, 1346].map((s) => ({
        z: -s,
        dx: 0,
        yaw: laneYaw(-s),
        spin: 0,
        lift: 0,
        zoom: 1,
      }))
    : [
        { z: startZ, dx: 0, yaw: 0, spin: 0, lift: 0, zoom: 1 }, // 0: Start at Episode 1's post office
        { z: -treelineGateS + 7, dx: 0, yaw: laneYaw(-treelineGateS + 7), spin: 0, lift: -0.25, zoom: 1 }, // 1: Exiting the treeline boulder gate into sunlight
        { z: -282, dx: 0, yaw: laneYaw(-282), spin: -0.32, lift: -0.35, zoom: 0.94 }, // 2: Alpine meadow, wildflowers & clear snowmelt ford
        { z: -424, dx: 0, yaw: laneYaw(-424), spin: -0.08, lift: -0.5, zoom: 1.04 }, // 3: Climbing onto the wind-turbine mountain ridge
        { z: -overlookS + 6, dx: 0, yaw: laneYaw(-overlookS + 6), spin: 0.24, lift: -0.35, zoom: 1.06 }, // 4: Mountain ridge overlook, turbines & snow peaks
        { z: -856, dx: 0, yaw: 0, spin: -0.14, lift: 0.35, zoom: 1.04 }, // 5: Arrival at the summit weather station
      ];

  function compose(view, dt = 0) {
    const { shot, ride } = view;
    const preset = scenicShots[shot ?? 0] ?? scenicShots[0];
    const zPos = ride?.z ?? view.z ?? preset.z;
    const open = openness(-zPos);
    detail.update(zPos);
    // Match the continuous edition: the forest hides the distant pass.
    // Keep the horizon and its animated wind instruments out of the post-office shot.
    highlands.visible = -zPos > 144;
    camera.far = 67 + (1720 - 67) * smooth(158, 224, -zPos);
    updateMeadow(dt, zPos);
    // Standalone 02 can also start the third drive from the station turnout.
    const onPass = (__THIRD__ || ride?.limit === passExit) && zPos <= passStart.z + 1;
    const activeSky = weather.update(dt, open, onPass ? passWeather : undefined);
    if (ride || shot !== parked || view.custom) {
      const z = zPos;
      const x = ride?.x ?? view.x ?? lane(z) + preset.dx;
      const yaw = ride?.yaw ?? view.yaw ?? preset.yaw;
      car.park(x, z, yaw, snow.support);
      car.motion(ride?.distance, ride?.steer, ride?.brake);
      shadow(x, z, yaw, car.wheelOffset);
      const steer = ride?.steer ?? 0;
      const nearActive = dt > 0 && open > 0.2 && -zPos < 960;
      followSun(car.position, previousSteer !== steer || nearActive);
      previousSteer = steer;
      parked = ride || view.custom ? -1 : shot;
    } else followSun(car.position, false);
    if (highlands.visible && dt > 0) {
      updateLandmarks(dt);
    }
    const wakes = updateWater(ride, dt);
    showPass(zPos, dt, car, ride);
    const bending = brushPlants(car, dt);
    car.updateSnow();
    snow.update(ride, dt);
    const focus = orbitCamera(camera, car, view, obstacles, undefined, dt);
    if (highlands.visible) updateLakes(camera, dt);
    car.reflect(renderer, dt);
    mirror.update();
    render(focus, open, capture || !ride ? 1 : quality(-ride.z, dt, ride.speed));
    // Keep the ambient alpine breeze/turbines alive once out of the sheltered forest, or while wakes settle.
    return sceneFps(activeSky || open > 0.08, bending || weather.precipitating || wakes || -zPos > 1150);
  }

  await loading.nextFrame('准备驾驶交互', 94, '正在接入键盘、触控与导航');
  const state = controls(el, compose, capture, obstacles, __THIRD__ ? { third: true } : null);
  if (capture || (__THIRD__ && new URLSearchParams(location.search).has('test'))) {
    window.episode = { state, snow, car, renderer, camera, scene, obstacles, lane, laneYaw, height };
  }
  if (capture) {
    window.setDirt = car.setDirt;
    window.viewScene = (shot = 0, spin, lift, zoom) => {
      const preset = scenicShots[shot] ?? scenicShots[0];
      compose({
        shot,
        spin: spin ?? preset.spin,
        lift: lift ?? preset.lift,
        zoom: zoom ?? preset.zoom,
        yaw: preset.yaw,
        ride: null,
      });
    };
    window.setPose = (x, z, yaw = laneYaw(z), spin = 0, lift = 0, zoom = 1) =>
      compose({ custom: true, x, z, yaw, spin, lift, zoom, ride: null });
  }

  loading.set('绘制第一帧', 98, '正在完成光影与倒影');
  await loading.nextFrame();
  mount(() => compose(state));
}

init().catch(loadFailed);
