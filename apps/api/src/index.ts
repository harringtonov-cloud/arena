import { createServer } from 'node:http';

/** Фаза 1: API поднимает только /health. NestJS, PostgreSQL и JWT — фаза 7. */
const port = Number(process.env.PORT ?? 3000);
createServer((req, res) => {
  if (req.url === '/health') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true,"service":"api"}'); return; }
  res.writeHead(404).end();
}).listen(port, () => console.log(`api: http://localhost:${port}/health`));
