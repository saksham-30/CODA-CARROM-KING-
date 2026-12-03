import { createServer } from 'node:http';
import { createSocketServer } from '../server/src/sockets/index.js';

const server = createServer();
createSocketServer(server);

export default server;
