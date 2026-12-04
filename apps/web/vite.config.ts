import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const pkg = (p: string) => fileURLToPath(new URL(`../../packages/${p}/src/index.ts`, import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@legends/shared': pkg('shared'),
      '@legends/ui': pkg('ui'),
      '@legends/game-data': pkg('game-data'),
      '@legends/game-core': pkg('game-core'),
      '@legends/networking': pkg('networking'),
    },
  },
});
