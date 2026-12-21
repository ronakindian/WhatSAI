import { io, type Socket } from 'socket.io-client';
import type { ServerConfig } from '../config/storage';
import type {
  MessageRecord,
  PairingStatus,
  PendingApproval,
  QrEventPayload,
  RateLimitStatus,
  ScheduledMessage,
  ServerToClientEvents,
  SettingsUpdatedPayload,
} from '../types/api';

export interface SocketCallbacks {
  onSocketState: (connected: boolean, error?: string | null) => void;
  onStatus: (status: PairingStatus) => void;
  onQr: (payload: QrEventPayload) => void;
  onMessage: (message: MessageRecord) => void;
  onApprovalCreated: (approval: PendingApproval) => void;
  onApprovalUpdated: (approval: PendingApproval) => void;
  onScheduledUpdated: (job: ScheduledMessage) => void;
  onSettingsUpdated: (payload: SettingsUpdatedPayload) => void;
  onRateUpdated: (rate: RateLimitStatus) => void;
}

export function connectRealtimeSocket(
  config: ServerConfig,
  callbacks: SocketCallbacks,
): Socket<ServerToClientEvents> {
  const socket: Socket<ServerToClientEvents> = io(config.serverUrl, {
    transports: ['websocket', 'polling'],
    auth: config.apiToken ? { token: config.apiToken } : undefined,
    reconnection: true,
    reconnectionDelay: 1500,
    reconnectionDelayMax: 10000,
  });

  socket.on('connect', () => {
    callbacks.onSocketState(true, null);
  });

  socket.on('disconnect', () => {
    callbacks.onSocketState(false, null);
  });

  socket.on('connect_error', (err) => {
    callbacks.onSocketState(false, err.message);
  });

  socket.on('connection:status', callbacks.onStatus);
  socket.on('connection:qr', callbacks.onQr);
  socket.on('message:new', callbacks.onMessage);
  socket.on('approval:created', callbacks.onApprovalCreated);
  socket.on('approval:updated', callbacks.onApprovalUpdated);
  socket.on('scheduled:updated', callbacks.onScheduledUpdated);
  socket.on('settings:updated', callbacks.onSettingsUpdated);
  socket.on('rate:updated', callbacks.onRateUpdated);

  return socket;
}
