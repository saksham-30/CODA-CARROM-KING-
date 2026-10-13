import { createServer } from 'http';
import { createSocketServer } from './sockets/index.js';

const PORT = process.env.PORT ?? 3001;

const httpServer = createServer((_req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('CodaCarrom server is running.');
});

createSocketServer(httpServer);

httpServer.listen(PORT, () => {
  console.log(`CodaCarrom server listening on http://localhost:${PORT}`);
});
