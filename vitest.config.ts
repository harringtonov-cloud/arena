import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

const src = (p: string) => fileURLToPath(new URL(`./packages/${p}/src/index.ts`, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@legends/shared': src('shared'),
      '@legends/game-core': src('game-core'),
      '@legends/game-data': src('game-data'),
      '@legends/networking': src('networking'),
      '@legends/ui': src('ui'),
      '@legends/auth': src('auth'),
    },
  },
  test: { include: ['packages/**/*.test.ts', 'apps/**/*.test.ts'], environment: 'node' },
});
