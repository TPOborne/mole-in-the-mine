import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/**
 * Sound clips for playing at home that are not ours to publish. They replace the normal sounds of
 * the same name in `npm run dev`, which builds with `--mode home`, and are never in a deployed build.
 */
const PRIVATE = join(import.meta.dirname, '../../sounds/private');

export default defineConfig(({ mode }) => {
  const clips = mode === 'home' && existsSync(PRIVATE) ? readdirSync(PRIVATE).filter((f) => /^[a-z]+\.wav$/.test(f)) : [];
  return {
    plugins: [react(), {
      name: 'private-sounds',
      writeBundle({ dir }) {
        if (!clips.length) return;
        mkdirSync(join(dir!, 'sounds/private'), { recursive: true });
        for (const f of clips) copyFileSync(join(PRIVATE, f), join(dir!, 'sounds/private', f));
      },
    }],
    define: { __PRIVATE_SOUNDS__: JSON.stringify(clips.map((f) => f.slice(0, -4))) },
    server: { proxy: { '/api': { target: 'http://127.0.0.1:8787', ws: true } } },
  };
});
