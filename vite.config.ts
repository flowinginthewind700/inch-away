import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const template = fileURLToPath(new URL('./game/segment-02/src/index.html', import.meta.url));
const license = fileURLToPath(new URL('./game/segment-02/THREE-LICENSE.txt', import.meta.url));
const slots = '<script>window.maps=/*ASSETS*/;window.gameAudio=/*SOUNDS*/;</script><script>/*SCRIPT*/</script>';

export default defineConfig({
  base: './',
  resolve: { dedupe: ['three'] },
  define: {
    __APP_SHELL__: true,
    __LANDSCAPE__: false,
    __ENCHANTED__: true,
    __FOURTH__: false,
    __FIFTH__: false,
    __COAST__: true,
  },
  plugins: [{
    name: 'journey-html',
    transformIndexHtml: {
      order: 'pre',
      handler(entry, ctx) {
        if (ctx.path !== '/index.html') return;
        const html = readFileSync(template, 'utf8');
        if (!html.includes(slots)) throw new Error('驾驶界面的资源插槽已变更，请同步更新网页入口');
        return html
          .replace(/<title>.*?<\/title>/, '<title>一寸远方 · 连续驾驶</title>')
          .replace('<head>', '<head><link rel="icon" href="data:,">')
          .replace('</head>', () => '<!-- ' + readFileSync(license, 'utf8') + ' -->\n</head>')
          .replace(slots, () => entry);
      },
    },
  }],
});
