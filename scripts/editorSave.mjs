// Dev-server route for the in-repo editors (particle editor #192, entity editor): POST /__editor/save with JSON
// { path, content } writes `content` to `path`, a repo-relative .json file under src/config/. `npm run dev` only
// (apply: 'serve'): a production build has no such route, so the deployed editors offer Copy / Download instead.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const EDITOR_SAVE_ROUTE = '/__editor/save';

/** Repo-relative, under src/config/, a plain .json file name (dotted names like `sentry.default.json` too): no `..`, no absolute paths, no other folders. */
const SAFE_PATH = /^src\/config\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*\.json$/;

/** @returns {import('vite').Plugin} */
export function editorSavePlugin() {
  return {
    name: 'echoes-editor-save',
    apply: 'serve',
    configureServer(server) {
      const root = server.config.root;
      server.middlewares.use(EDITOR_SAVE_ROUTE, (req, res) => {
        const fail = (code, msg) => { res.statusCode = code; res.end(msg); };
        if (req.method !== 'POST') return fail(405, 'POST only');
        let body = '';
        req.on('data', chunk => { body += chunk; if (body.length > 1_000_000) req.destroy(); });
        req.on('end', async () => {
          let parsed;
          try { parsed = JSON.parse(body); } catch { return fail(400, 'body must be JSON { path, content }'); }
          const { path: rel, content } = parsed ?? {};
          if (typeof rel !== 'string' || !SAFE_PATH.test(rel)) return fail(400, `path must be a .json file under src/config/ (got ${JSON.stringify(rel)})`);
          if (typeof content !== 'string') return fail(400, 'content must be a string');
          try { JSON.parse(content); } catch { return fail(400, 'content must be valid JSON'); }
          const abs = path.resolve(root, rel);
          if (!abs.startsWith(path.resolve(root, 'src/config') + path.sep)) return fail(400, 'path escapes src/config/');
          try {
            await mkdir(path.dirname(abs), { recursive: true });
            await writeFile(abs, content.endsWith('\n') ? content : content + '\n');
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: true, path: rel }));
          } catch (e) {
            fail(500, String(e));
          }
        });
      });
    },
  };
}
