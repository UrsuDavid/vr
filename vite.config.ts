import { defineConfig } from 'vite';

// WebXR requires a secure context (HTTPS) on headsets. `localhost` is treated as
// secure, so for Quest testing use `adb reverse tcp:5173 tcp:5173` or deploy
// the `dist/` folder to any HTTPS static host.
export default defineConfig({
  base: './',
  server: { host: true, port: 5173 },
  preview: { host: true, port: 4173 },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 2000,
  },
});
