import type { MessageRecord, PairingStatus } from '../contracts/api.js';

export interface IncomingMessageEvent {
  message: MessageRecord;
  isGroup: boolean;
  contactName: string;
}

export interface SendRawResult {
  messageId: string;
}

export interface WhatsAppClientEvents {
  onStatus: (status: PairingStatus) => void;
  onQr: (qr: string | null, updatedAt: string | null) => void;
  onIncomingMessage: (event: IncomingMessageEvent) => void;
  onMessageIndexed: (message: MessageRecord) => void;
}

export interface IWhatsAppClient {
  start(): Promise<void>;
  stop(): Promise<void>;
  reconnect(): Promise<PairingStatus>;
  logout(): Promise<PairingStatus>;
  getStatus(): PairingStatus;
  setPresence(jid: string, presence: 'composing' | 'paused'): Promise<void>;
  sendText(jid: string, text: string): Promise<SendRawResult>;
}
