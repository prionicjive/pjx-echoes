import { execSync } from 'node:child_process';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { editorSavePlugin } from './scripts/editorSave.mjs';

const DESCRIPTION = 'Guide a glowing orb through procedurally generated mazes using only light and LIDAR.';

/**
 * The commit, branch and environment this bundle was built from, as `__BUILD_ID__` (the first line of the
 * `?debug` Copy text), e.g. `f134464 fix/some-branch (preview)`. Uses Vercel's build variables on a deploy,
 * else local git (marked `local`).
 */
function buildId(): string {
  const git = (args: string): string => {
    try {
      return execSync(`git ${args}`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    } catch {
      return '';
    }
  };
  const env = process.env;
  const sha = (env.VERCEL_GIT_COMMIT_SHA || git('rev-parse HEAD')).slice(0, 7) || 'unknown';
  const branch = env.VERCEL_GIT_COMMIT_REF || git('rev-parse --abbrev-ref HEAD');
  return [sha, branch, `(${env.VERCEL_ENV || 'local'})`].filter(Boolean).join(' ');
}

export default defineConfig({
  define: {
    __BUILD_ID__: JSON.stringify(buildId()),
  },
  plugins: [
    editorSavePlugin(), // dev only: the editors' Save writes src/config/**/*.json (#192)
    VitePWA({
      strategies: 'injectManifest', // custom src/sw.ts: Range-request-aware music caching
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'autoUpdate',
      injectRegister: false, // registered explicitly from src/main.ts (production only)
      devOptions: { enabled: false }, // never run a service worker under `npm run dev`
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,json,png,ttf,mp3,txt,webmanifest}'],
        globIgnores: [
          '**/og-image.png',          // link-preview image, not needed to play
          '**/README.txt',
          '**/particles*',            // particle previewer dev tool (separate entry)
          '**/entities*',             // entity editor dev tool (separate entry, #191)
          '**/entityEditor*',
          '**/audio.html',            // sound audition dev tool (#211)
          '**/assets/audio-*',        // its JS and CSS chunks
          '**/type.html',             // type specimen dev tool (#189)
          '**/playtest.html',         // friends-and-family playtest page (not part of the game)
          '**/assets/type-*',         // its JS and CSS chunks
          '**/assets/fonts/candidates/**', // the UI font candidates it and `?debug&font=` preview
          'public/**',
          'audio/music/**',           // cached by sw.ts with Range request support instead
        ],
      },
      manifest: {
        id: '/',
        name: 'Echoes',
        short_name: 'Echoes',
        description: DESCRIPTION,
        start_url: '/',
        scope: '/',
        display: 'fullscreen', // Android WebAPK: true immersive fullscreen; others fall back to standalone
        display_override: ['fullscreen', 'standalone'],
        theme_color: '#000000',
        background_color: '#000000',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
  build: {
    chunkSizeWarningLimit: 800, // vendor-pixi (PIXI.js) is ~750 KB — expected
    rollupOptions: {
      input: {
        main: 'index.html',
        particles: 'particles.html',
        entities: 'entities.html', // entity editor dev tool (#191)
        audio: 'audio.html', // sound audition dev tool (#211)
        type: 'type.html', // type specimen dev tool (#189)
      },
      output: {
        manualChunks: {
          'vendor-pixi': ['pixi.js'],
          'vendor-planck': ['planck'],
          'vendor-gsap': ['gsap'],
          'vendor-howler': ['howler'],
        }
      }
    }
  }
});
