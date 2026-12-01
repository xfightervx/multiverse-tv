import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/** dev-only endpoint for annotate.html: GET/POST the narrator notes file */
const NOTES = resolve(__dirname, 'director/reviews/keyart/notes.json');
function notesApi(): Plugin {
  return {
    name: 'narrator-notes',
    configureServer(server) {
      server.middlewares.use('/__notes', (req, res) => {
        if (req.method === 'POST') {
          let body = '';
          req.on('data', (c) => (body += c));
          req.on('end', () => {
            try {
              const notes = JSON.parse(body);
              if (!Array.isArray(notes)) throw new Error('expected an array');
              mkdirSync(dirname(NOTES), { recursive: true });
              writeFileSync(NOTES, JSON.stringify({ notes }, null, 2));
              res.end('ok');
            } catch (e) {
              res.statusCode = 400;
              res.end(String(e));
            }
          });
          return;
        }
        res.setHeader('content-type', 'application/json');
        try { res.end(readFileSync(NOTES, 'utf8')); } catch { res.end('{"notes":[]}'); }
      });
      // notes.json is written by the page and by Claude; don't reload the page when it changes
      server.watcher.unwatch(NOTES);
    },
  };
}

export default defineConfig({
  plugins: [notesApi()],
  server: { watch: { ignored: ['**/director/reviews/**', '**/.cache/**', '**/data/**'] } },
  build: { rollupOptions: { input: { lab: 'index.html', annotate: 'annotate.html' } } },
});
