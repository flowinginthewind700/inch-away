import { build } from 'esbuild';
import { readFile, writeFile, readdir } from 'node:fs/promises';
const third = process.argv.includes('--third');
const fourth = process.argv.includes('--fourth');
const fifth = process.argv.includes('--fifth');
const landscape = process.argv.includes('--landscape');
const journey = landscape || fourth || fifth || process.argv.includes('--journey');
const views = {};
const sounds = {
  birds: 'data:audio/mp4;base64,' + (await readFile('src/birds.m4a')).toString('base64'),
};
if (journey) {
  const { itinerary } = await import('../journey/segments.ts');
  for (const { id } of itinerary.list) {
    if (id === '05' && (fourth || landscape)) continue;
    const image = await readFile('../journey/views/' + id + '.jpg');
    views[id] = 'data:image/jpeg;base64,' + image.toString('base64');
  }
}
const assets = {};
for (const name of await readdir('maps')) {
  if (!/\.(jpg|hdr)$/.test(name)) continue;
  const mime = name.endsWith('.jpg') ? 'image/jpeg' : 'application/octet-stream';
  assets[name.replace(/_\dk\.(jpg|hdr)$/, '')] =
    'data:' + mime + ';base64,' + (await readFile('maps/' + name)).toString('base64');
}
const {
  outputFiles: [bundle],
} = await build({
  nodePaths: ['./node_modules'],
  // Resolve imports from both episode folders against a single Three.js installation.
  alias: { three: 'three' },
  entryPoints: [journey ? '../journey/main.ts' : 'src/main.ts'],
  define: {
    __APP_SHELL__: 'false',
    __LANDSCAPE__: String(landscape),
    __ENCHANTED__: String(journey),
    ...(journey
      ? {
          __JOURNEY_VIEWS__: JSON.stringify(views),
          __FOURTH__: String(fourth),
          __FIFTH__: String(fifth),
          __COAST__: String(!fourth && !landscape),
        }
      : { __THIRD__: String(third) }),
  },
  minify: true,
  bundle: true,
  write: false,
  format: 'iife',
  target: 'es2020',
});
const license = await readFile('THREE-LICENSE.txt', 'utf8');
let html = (await readFile('src/index.html', 'utf8')).replace('</head>', '<!-- ' + license + ' -->\n</head>');
if (journey) {
  let menuStyle = await readFile('../journey/menu.css', 'utf8');
  if (!fourth && !fifth && !landscape) menuStyle += await readFile('../model-library/library.css', 'utf8');
  html = html
    .replace('</style>', () => menuStyle + '</style>')
    .replace(
      /<title>.*?<\/title>/,
      landscape
        ? '<title>一寸远方 · 山石审样</title>'
        : fourth
          ? '<title>一寸远方 04 · 奇幻森林</title>'
          : fifth
            ? '<title>一寸远方 05 · 珠光海岸</title>'
            : '<title>一寸远方 · 从树屋到潮汐灯塔</title>',
    );
}
if (third)
  html = html
    .replace(/<title>.*?<\/title>/, '<title>一寸远方 03 · 越过风雪垭口</title>')
    .replaceAll('一寸远方2', '一寸远方3');
await writeFile(
  landscape
    ? '../rock-preview/index.html'
    : fourth
      ? '../segment-04/index.html'
      : fifth
        ? '../segment-05/index.html'
        : journey
          ? '../index.html'
          : third
            ? '../segment-03/index.html'
            : 'index.html',
  html
    .replace('/*SOUNDS*/', () => JSON.stringify(sounds))
    .replace('/*ASSETS*/', () => JSON.stringify(assets))
    .replace('/*SCRIPT*/', () => bundle.text.replaceAll('</script', '<\\/script')),
);
