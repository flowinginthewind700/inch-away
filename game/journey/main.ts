import { MeshStandardMaterial, CanvasTexture, WebGLRenderTarget, type PerspectiveCamera, type Mesh } from 'three';
import type { Door } from './segments.ts';
import type { Ride, DriveInput, Obstacle } from '../shared/motion.ts';
import { modelLibrary } from '../model-library/panel.ts';
import { collectParts } from '../model-library/parts.ts';
import { collectModels } from '../model-library/catalog.ts';
import { brushPlants } from '../shared/plant-contact.ts';
import { shoreline } from '../segment-05/src/coast.ts';
import { portals } from './portals.ts';
import { enchantedForest } from '../segment-04/src/forest.ts';
import { drivingQuality } from '../shared/driving-quality.ts';
import { sceneFps } from '../shared/frames.ts';
import { createWeather } from '../shared/weather.ts';
import { powder } from '../segment-03/src/powder.ts';
import { snowPass } from '../segment-03/src/scree.ts';
import { puddleMirror } from '../shared/puddle-mirror.ts';
import * as road from './road.ts';
import { segmentMenu } from './menu.ts';
import { terrainWindow } from './terrain.ts';
import { obstacleIndex, sceneryIndex } from './nearby.ts';
import { runtime, loadFailed } from '../shared/runtime.ts';
import { loadingProgress } from '../shared/loading.ts';
import { beetle } from '../shared/beetle.ts';
import { group, smooth } from '../shared/lib.ts';
import { woodlandScene } from '../segment-01/src/woodland.ts';
import { prepareFloor, forestFinish } from '../segment-01/src/ground.ts';
import { water as rainwater } from '../segment-01/src/water.ts';
import { ground } from '../segment-02/src/ground.ts';
import { trailSign, treelineForest } from '../segment-02/src/forest.ts';
import { meadow } from '../segment-02/src/meadow.ts';
import { landmarks } from '../segment-02/src/landmarks.ts';
import { glacialLakes, reflectionLayer } from '../segment-02/src/lakes.ts';
import { water as snowmelt } from '../segment-02/src/water.ts';
import { controls } from '../segment-02/src/controls.ts';
import { openness, startZ } from '../segment-02/src/route.ts';
import { sunlight, softenShadowBoundary } from '../segment-02/src/sunlight.ts';
import { cinema } from '../segment-02/src/cinema.ts';
import { orbitCamera } from '../segment-02/src/orbit.ts';

async function init() {
  const { scene, camera, renderer, el, capture, handheld, maps, mount } = await runtime('一寸远方');
  const loading = loadingProgress();
  await loading.nextFrame('铺设林间地形', 49, '正在生成道路与地表');
  const review = !capture && !__LANDSCAPE__ && !__FOURTH__ && !__FIFTH__;
  collectParts(review);
  const sun = sunlight(scene, renderer, capture, handheld);
  for (const obj of scene.children) if ('isLight' in obj) obj.layers.enable(reflectionLayer);
  const obstacles: Obstacle[] = [];
  const floor = group(scene);
  const detail = terrainWindow();
  const shadow = ground(floor, maps, {
    ...road,
    mountainEnd: road.itinerary.byHash.get('#segment-04')?.exitZ,
    forestFinish,
    displacement: prepareFloor(maps),
    register: detail.register,
  });
  floor.traverse((o) => o.layers.enable(reflectionLayer));
  await loading.nextFrame('搭建森林与高地', 58, '正在汇集林地、草甸和地标');

  // Ten 11-unit verge strips, starting at -12. The cabin and both mailboxes
  // belong to the woodland. Only the sign and the climb belong to the ascent.
  const joinZ = -122;
  const woods = group(scene);
  const { dust, updateCreek } = woodlandScene(woods, maps, obstacles, joinZ);
  // Removing the cottage must not change the number of point lights: Three
  // would otherwise recompile the car, road and forest shaders at the bridge.
  const lamps = [];
  woods.traverse((o) => {
    if ('isPointLight' in o) lamps.push(o);
  });
  for (const lamp of lamps) {
    scene.attach(lamp);
    lamp.layers.enable(reflectionLayer);
  }
  const climb = group(scene);
  trailSign(climb, obstacles);
  treelineForest(climb, maps, obstacles, joinZ);
  const fields = group(scene);
  const updateMeadow = meadow(fields, maps, obstacles, joinZ);
  const highlands = group(scene);
  const updateLandmarks = landmarks(highlands, maps, obstacles);
  const showPass = snowPass(highlands, maps, obstacles);
  highlands.traverse((o) => {
    if (!o.layers.isEnabled(2)) o.layers.enable(reflectionLayer);
  });
  await loading.nextFrame('装配车辆与水面', 68, '正在准备车身、雪面与倒影');
  const updateLakes = glacialLakes(scene, renderer, handheld, maps);
  const car = beetle(scene, maps.brown_mud_02_diff, {
    handheld,
    landscapeLayer: reflectionLayer,
    openness,
  });
  const params = new URLSearchParams(location.search);
  const snow = powder(scene, car, road.height);
  const mirror = puddleMirror(scene, renderer, camera, car, handheld);
  car.setDirt(Number(params.get('dirt')));
  // Tiny blades and petals are only needed in the main view and its shadows.
  // Keep larger plants, trunks, bridge and landmarks in reflected views.
  camera.layers.enable(2);
  for (const strip of woods.children) {
    if (strip.userData.verge) strip.traverse((o) => o.layers.set(2));
  }
  const updateRain = rainwater(woods, car, maps, mirror);
  // Spray moves with the car and has no static bounding box.
  scene.add(woods.getObjectByName('Tyre spray'));
  const updateFord = snowmelt(fields, car, maps, mirror, true);
  await loading.nextFrame('接入天气与光影', 78, '正在布置天气、传送门与后处理');

  const showGrove = enchantedForest(scene, maps, obstacles, car.surroundings);
  const coast = __COAST__ ? shoreline(scene, car, mirror, obstacles, renderer, camera) : null;
  const gateway = portals(scene, renderer, camera, road, handheld, capture);
  const grove = scene.getObjectByName('奇幻森林');
  const atlases = new Set<CanvasTexture>();
  scene.traverse((o) => {
    if (!('material' in o)) return;
    const { material } = o;
    if (material instanceof MeshStandardMaterial)
      material.envMapIntensity = material.roughness < 0.19 ? 0.85 : 0.36;
    if (material && typeof material === 'object' && 'map' in material && material.map instanceof CanvasTexture)
      atlases.add(material.map);
  });
  for (const atlas of atlases) renderer.initTexture(atlas);
  softenShadowBoundary(scene);
  const weather = createWeather(scene, renderer, camera, capture, handheld);
  const quality = drivingQuality();
  const render = cinema(renderer, camera, scene, weather.drops, gateway.pulse);
  await loading.nextFrame('编译场景着色器', 86, '首次打开时，这里可能需要几秒钟');
  // Compile against the same linear offscreen output as the driving pass,
  // before distant meshes leave the render tree. No full-size preview draw.
  const target = new WebGLRenderTarget(1, 1);
  renderer.setRenderTarget(target);
  try {
    await renderer.compileAsync(scene, camera);
    // Three r160 defers link diagnostics and uniform lookup until first use.
    // Complete them here so entering the meadow does not block a driving frame.
    for (const program of renderer.info.programs) program.getUniforms();
  } finally {
    renderer.setRenderTarget(null);
    target.dispose();
  }
  await loading.nextFrame('整理沿途坐标', 94, '正在建立远近景索引与选段菜单');
  const models = review
    ? collectModels(scene, { woods, climb, fields, highlands, grove, coast: coast.root, car }, road.itinerary, maps)
    : null;
  collectParts(false);
  const nearby = obstacleIndex(obstacles);
  const showWoods = sceneryIndex(woods, (o, lo) => {
    if (o.userData.verge) return 32;
    return lo > -19 ? 38 : 62;
  });
  const showClimb = sceneryIndex(climb, 80);
  const showFloor = sceneryIndex(floor, (o) => ((o as Mesh).geometry.boundingSphere.center.z < -180 ? 520 : 106));
  const library = models ? modelLibrary(models, road.itinerary, scene.environment) : null;
  const menu = capture ? null : segmentMenu(__LANDSCAPE__ ? road : null, library);
  const route = {
    ...road,
    nearby,
    drive: (r: Ride, dt: number, input: DriveInput, obstacles: readonly Obstacle[]) =>
      road.drive(r, dt, input, obstacles, nearby),
    departure: __FIFTH__
      ? road.itinerary.byHash.get('#segment-05')
      : __FOURTH__
        ? road.itinerary.byHash.get('#segment-04')
        : null,
    menu,
    resetSurface: () => {
      if (!capture) detail.select();
      water?.(null, 0);
      snow.reset();
    },
  };
  let previousSteer = 0,
    water;
  // Render only the visible patch beyond the aperture. Borrow the existing
  // world, lighting and geometry, without advancing time or simulating a
  // second car. The main camera's visibility is restored before reflections.
  function glimpse(door: Door, eye: PerspectiveCamera, paint: () => void) {
    const z = door.target.z;
    const putBack = [showWoods.borrow(z), showClimb.borrow(z), showFloor.borrow(z)];
    const beachVisible = coast?.root.visible,
      groundVisible = floor.visible;
    const mountains = highlands.visible,
      meadowVisible = fields.visible;
    try {
      car.visible = false;
      floor.visible = door.to !== '05';
      if (coast) {
        if (door.to === '05') coast.show(-z);
        else coast.root.visible = false;
      }
      highlands.visible = door.to === '02' || door.to === '03';
      fields.visible = door.to === '02';
      if (fields.visible) updateMeadow(0, z);
      if (highlands.visible && -z > 800) showPass(z, 0, car, undefined);
      if (door.to === '04') showGrove(-z, 0, car.position, eye);
      else grove.visible = false;
      paint();
    } finally {
      car.visible = true;
      floor.visible = groundVisible;
      if (coast) coast.root.visible = beachVisible;
      highlands.visible = mountains;
      fields.visible = meadowVisible;
      for (const restore of putBack) restore();
    }
  }
  function compose(view: { ride: Ride; spin: number; lift: number; zoom: number }, dt = 0) {
    const { ride } = view;
    const { x, z, yaw, steer, distance, brake } = ride;
    menu?.update(z);
    const s = -z,
      open = openness(s);
    const segment = road.itinerary.at(z);
    const beach = segment.id === '05';
    floor.visible = !beach;
    if (coast) coast.root.visible = beach;
    const activeSky = weather.update(dt, open, segment.weather);
    const transferred = Boolean(ride.transfer);
    showWoods(z, transferred);
    showClimb(z, transferred);
    const gate = segment.doors.find((d) => Math.abs(z - d.source.z) < 32);
    const streaming = detail.update(z, gate, transferred);
    showFloor(z, transferred);
    fields.visible = !beach && s > 50;
    // Keep the bay behind the car until even a rear-facing camera cannot
    // see the last spur through the canopy. Shrink the frustum first.
    const enclosed = smooth(1390, 1431, s);
    highlands.visible = s > 144 && s < 1610;
    camera.far = beach ? 620 : 67 + (1720 - 67) * smooth(158, 224, s) * (1 - enclosed) + 23 * enclosed;
    car.park(x, z, yaw, snow.support);
    const bending = brushPlants(car, dt);
    car.motion(distance, steer, brake);
    shadow(x, z, yaw, car.wheelOffset);
    const windmill = Math.abs(s - 82.4) < 14;
    if (s < 155) woods.userData.sails.rotation.z -= dt * 0.42;
    // Beyond the last turbine there are no moving shadow casters near the parked car.
    const movingShadows = windmill || (open > 0.2 && s < 960);
    const scale = capture ? 1 : quality(s, dt, ride.speed);
    sun(
      car.position,
      previousSteer !== steer || (dt > 0 && movingShadows),
      scale < 1 && segment.id === '04' ? dt : 0,
    );
    previousSteer = steer;

    if (highlands.visible && dt > 0) updateLandmarks(dt);
    const surface = beach ? coast.update : z > startZ ? updateRain : updateFord;
    if (surface !== water) {
      water?.(null, 0);
      water = surface;
    }
    const wet = water(ride, dt);

    car.updateSnow();
    snow.update(ride, dt);
    const focus = orbitCamera(camera, car, view, nearby(z), route, dt);
    const portalActive = gateway.update(ride, dt, glimpse);
    if (fields.visible) updateMeadow(dt, z);
    if (highlands.visible) showPass(z, dt, car, ride);
    if (segment.id === '04') showGrove(s, dt, car.position, camera);
    else grove.visible = false;
    const flowing = s < 135 && updateCreek(camera, dt);
    if (highlands.visible && enclosed < 1) updateLakes(camera, dt);
    car.reflect(renderer, dt);
    if (beach) coast.reflect();
    mirror.update();
    render(focus, open, scale);
    return sceneFps(
      activeSky || open > 0.08,
      streaming || portalActive || bending || weather.precipitating || wet || flowing || windmill || s > 1150,
    );
  }

  await loading.nextFrame('准备驾驶交互', 96, '正在接入键盘、触控与选段入口');
  const state = controls(el, compose, capture, obstacles, route);
  if (capture || params.has('test')) {
    window.setDirt = car.setDirt;
    window.setPose = (x, z, yaw = road.yaw(z), spin = 0, lift = 0, zoom = 1) => {
      Object.assign(state.ride, {
        x,
        z,
        yaw,
        follow: yaw,
        elevation: road.height(x, z),
        speed: 0,
        steer: 0,
        transfer: null,
        blocked: null,
        brake: false,
      });
      Object.assign(state, { spin, lift, zoom });
      compose(state);
    };
    window.drawFrame = (dt) => compose(state, dt);
    window.journey = {
      state,
      models,
      snow,
      car,
      gateway,
      road: route,
      nearby,
      obstacles,
      camera,
      scene,
      renderer,
      detail,
      floor,
    };
  }
  loading.set('绘制第一帧', 98, '正在完成光影与倒影');
  await loading.nextFrame();
  mount(() => {
    dust.uniforms.scale.value = el.height / 890;
    compose(state);
  });
  if (library && params.has('models')) library.show();
}
init().catch(loadFailed);
