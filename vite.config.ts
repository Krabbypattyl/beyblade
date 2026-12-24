import { defineConfig } from 'vite';

// B站 Toy 规范：部署在子路径 /toy/<slug>/ 下，必须使用相对路径 base: './'
// 且避免将大资源内联进 index.html（入口 HTML 须 < 1MB）
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    assetsInlineLimit: 4096,
    sourcemap: false,
  },
  server: {
    port: 5173,
    strictPort: false,
  },
});
