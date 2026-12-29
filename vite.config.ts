import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
// 1ファイルにまとめ、ダブルクリックで開けるようにする
export default defineConfig({ plugins: [viteSingleFile()], build: { chunkSizeWarningLimit: 3000 } });
