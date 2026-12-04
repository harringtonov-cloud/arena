import { createServer, type Server } from 'node:http';

export function createHealthServer(name: string): Server {
  return createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, service: name }));
      return;
    }
    res.writeHead(404).end();
  });
}
