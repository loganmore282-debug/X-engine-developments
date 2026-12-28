import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
// __BUILD__ identifies this build: saved translations are keyed to it, so a new build (new or changed English strings) starts from a clean cache.
export default defineConfig({ plugins: [react()], define: { __BUILD__: JSON.stringify(Date.now().toString(36)) }, build: { target: 'es2020', sourcemap: false, chunkSizeWarningLimit: 900 } });
