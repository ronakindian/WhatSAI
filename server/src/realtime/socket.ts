import type { Server as HttpServer } from 'node:http';
import { Server as SocketIOServer } from 'socket.io';
import type { ServerToClientEvents } from '../contracts/api.js';
import { extractBearerToken } from '../middleware/auth.js';

export type WhatSAIRealtimeServer = SocketIOServer<
  Record<string, never>,
  ServerToClientEvents
>;

export function createSocketServer(
  httpServer: HttpServer,
  options: { corsOrigins: string[] | '*'; apiAuthToken: string },
): WhatSAIRealtimeServer {
  const io: WhatSAIRealtimeServer = new SocketIOServer(httpServer, {
    cors: {
      origin: options.corsOrigins,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    },
  });

  if (options.apiAuthToken) {
    io.use((socket, next) => {
      const authToken =
        typeof socket.handshake.auth?.token === 'string'
          ? socket.handshake.auth.token.trim()
          : '';
      const headerToken = extractBearerToken(socket.handshake.headers.authorization);
      const queryToken =
        typeof socket.handshake.query.token === 'string'
          ? socket.handshake.query.token.trim()
          : '';

      const provided = authToken || headerToken || queryToken;
      if (!provided || provided !== options.apiAuthToken) {
        next(new Error('UNAUTHORIZED'));
        return;
      }
      next();
    });
  }

  return io;
}
