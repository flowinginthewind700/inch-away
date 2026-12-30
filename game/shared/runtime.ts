import * as T from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { loadingProgress } from './loading.ts';

export async function runtime(title: string, options: { cameraFar?: number; background?: number } = {}) {
  const loading = loadingProgress();
  loading.set('初始化图形引擎', 4, '正在准备 WebGL 画布');
  await loading.nextFrame();

  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(31, innerWidth / innerHeight, 0.125, options.cameraFar ?? 1720);
  const renderer = new T.WebGLRenderer({
    antialias: false,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance',
  });
  const el = renderer.domElement;
  const capture = location.search.includes('capture');
  const handheld = matchMedia('(pointer:coarse)').matches;
  el.setAttribute('aria-label', title + '。按 W、A、S、D 或方向键驾驶，空格刹车，拖动查看风景。');
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;

  const maps: Record<string, T.Texture> = {},
    loader = new T.TextureLoader();
  const entries = Object.entries(window.maps);
  let loaded = 0;
  loading.set('读取场景素材', 8, entries.length ? `0 / ${entries.length}` : '无需读取外部贴图');
  await Promise.all(
    entries.map(async ([name, data]) => {
      try {
        if (name === 'autumn_forest_04') {
          const env = await new RGBELoader().loadAsync(data);
          env.mapping = T.EquirectangularReflectionMapping;
          scene.environment = env;
        } else {
          const m = await loader.loadAsync(data);
          if (name.endsWith('diff')) m.colorSpace = T.SRGBColorSpace;
          m.wrapS = m.wrapT = T.RepeatWrapping;
          m.anisotropy = 8;
          maps[name] = m;
        }
      } finally {
        loaded++;
        loading.set(
          '读取场景素材',
          8 + (loaded / Math.max(entries.length, 1)) * 36,
          entries.length ? `${loaded} / ${entries.length}` : '场景资源已就绪',
        );
      }
    }),
  );
  delete window.maps;
  scene.background = new T.Color(options.background ?? 0xcde2f2);
  loading.set('准备搭建场景', 45, '场景资源已加载');

  function mount(draw: () => void) {
    function resize() {
      const limit = capture ? 2880 : handheld ? 1024 : 1280;
      renderer.setPixelRatio(Math.min(devicePixelRatio, limit / Math.max(innerWidth, innerHeight)));
      renderer.setSize(innerWidth, innerHeight);
      draw();
    }
    resize();
    document.body.append(el);
    loading.complete();
    window.sceneReady = true;
    addEventListener('resize', resize);
  }
  return { scene, camera, renderer, el, capture, handheld, maps, mount };
}

export function loadFailed(error: unknown) {
  loadingProgress().fail(error);
}
