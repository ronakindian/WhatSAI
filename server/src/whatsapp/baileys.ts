import fs from 'node:fs';
import { Boom } from '@hapi/boom';
import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  useMultiFileAuthState,
  type WAMessage,
  type WASocket,
} from '@whiskeysockets/baileys';
import pino from 'pino';
import qrcodeTerminal from 'qrcode-terminal';
import type { PairingStatus } from '../contracts/api.js';
import type { WhatSAIRepository } from '../db/repository.js';
import type { IWhatsAppClient, SendRawResult, WhatsAppClientEvents } from './types.js';

function extractMessageBody(msg: WAMessage): { body: string; messageType: string } {
  const content = msg.message;
  if (!content) return { body: '', messageType: 'unknown' };

  if (content.conversation) return { body: content.conversation, messageType: 'text' };
  if (content.extendedTextMessage?.text) {
    return { body: content.extendedTextMessage.text, messageType: 'text' };
  }
  if (content.imageMessage?.caption) {
    return { body: `[Image] ${content.imageMessage.caption}`, messageType: 'image' };
  }
  if (content.imageMessage) return { body: '[Image]', messageType: 'image' };
  if (content.videoMessage?.caption) {
    return { body: `[Video] ${content.videoMessage.caption}`, messageType: 'video' };
  }
  if (content.videoMessage) return { body: '[Video]', messageType: 'video' };
  if (content.audioMessage) return { body: '[Audio]', messageType: 'audio' };
  if (content.documentMessage?.fileName) {
    return { body: `[Document] ${content.documentMessage.fileName}`, messageType: 'document' };
  }
  return { body: '', messageType: 'unsupported' };
}

function toUnixSeconds(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'bigint') return Number(value);
  if (typeof value === 'string') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  if (value && typeof value === 'object' && 'toNumber' in value) {
    const num = (value as { toNumber: () => number }).toNumber();
    if (Number.isFinite(num)) return num;
  }
  return Math.floor(Date.now() / 1000);
}

export class BaileysWhatsAppClient implements IWhatsAppClient {
  private sock: WASocket | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private stopping = false;
  private readonly logger;

  private status: PairingStatus = {
    state: 'disconnected',
    qr: null,
    qrUpdatedAt: null,
    phone: null,
    displayName: null,
    jid: null,
    lastDisconnectReason: null,
    reconnectAttempts: 0,
    connectedAt: null,
    mockMode: false,
  };

  constructor(
    private readonly authStateDir: string,
    private readonly repo: WhatSAIRepository,
    private readonly events: WhatsAppClientEvents,
    logLevel: 'debug' | 'info' | 'warn' | 'error' = 'info',
  ) {
    this.logger = pino({ level: logLevel === 'debug' ? 'debug' : 'silent' });
  }

  private emitStatus(patch: Partial<PairingStatus>): void {
    this.status = { ...this.status, ...patch };
    this.events.onStatus({ ...this.status });
  }

  async start(): Promise<void> {
    this.stopping = false;
    await this.connect();
  }

  private async connect(): Promise<void> {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    fs.mkdirSync(this.authStateDir, { recursive: true });
    this.emitStatus({ state: 'connecting' });

    const { state, saveCreds } = await useMultiFileAuthState(this.authStateDir);
    let version: [number, number, number] | undefined;
    try {
      const latest = await fetchLatestBaileysVersion();
      version = latest.version;
    } catch {
      // Fallback to Baileys bundled default when offline/blocked
    }

    const sock = makeWASocket({
      ...(version ? { version } : {}),
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, this.logger),
      },
      logger: this.logger,
      markOnlineOnConnect: false,
      browser: ['WhatSAI', 'Desktop', '1.0.0'],
      syncFullHistory: false,
    });

    this.sock = sock;

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        const updatedAt = new Date().toISOString();
        qrcodeTerminal.generate(qr, { small: true });
        this.events.onQr(qr, updatedAt);
        this.emitStatus({
          state: 'qr_ready',
          qr,
          qrUpdatedAt: updatedAt,
        });
      }

      if (connection === 'open') {
        const jid = sock.user?.id ?? null;
        const phone = jid ? jid.split(':')[0]?.split('@')[0] ?? null : null;
        this.events.onQr(null, null);
        this.emitStatus({
          state: 'connected',
          qr: null,
          qrUpdatedAt: null,
          jid,
          phone,
          displayName: sock.user?.name ?? null,
          connectedAt: new Date().toISOString(),
          reconnectAttempts: 0,
          lastDisconnectReason: null,
        });
      }

      if (connection === 'close') {
        const statusCode =
          lastDisconnect?.error instanceof Boom
            ? lastDisconnect.error.output.statusCode
            : (lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)
                ?.output?.statusCode;
        const reason =
          lastDisconnect?.error?.message ?? `Disconnected (code ${statusCode ?? 'unknown'})`;
        const loggedOut = statusCode === DisconnectReason.loggedOut;

        this.events.onQr(null, null);

        if (loggedOut) {
          this.emitStatus({
            state: 'logged_out',
            qr: null,
            connectedAt: null,
            lastDisconnectReason: 'Logged out from WhatsApp. Scan a new QR code to re-link.',
          });
          return;
        }

        if (this.stopping) {
          this.emitStatus({ state: 'disconnected', connectedAt: null, lastDisconnectReason: reason });
          return;
        }

        const attempts = this.status.reconnectAttempts + 1;
        const delayMs = Math.min(30_000, 2_000 * Math.pow(1.5, Math.min(attempts - 1, 6)));
        this.emitStatus({
          state: 'disconnected',
          connectedAt: null,
          reconnectAttempts: attempts,
          lastDisconnectReason: reason,
        });

        this.reconnectTimer = setTimeout(() => {
          void this.connect();
        }, delayMs);
      }
    });

    const indexMessage = (msg: WAMessage, notifyIncoming: boolean): void => {
      const remoteJid = msg.key.remoteJid;
      if (!remoteJid) return;
      if (remoteJid === 'status@broadcast' || remoteJid.endsWith('@newsletter')) return;

      const { body, messageType } = extractMessageBody(msg);
      if (!body) return;

      const fromMe = Boolean(msg.key.fromMe);
      const isGroup = remoteJid.endsWith('@g.us');
      const senderJid = fromMe
        ? this.status.jid ?? 'me@s.whatsapp.net'
        : msg.key.participant ?? remoteJid;
      const existingName = this.repo.getChat(remoteJid)?.name;
      const contactName = fromMe
        ? existingName ?? remoteJid
        : msg.pushName ?? existingName ?? remoteJid;
      const timestamp = new Date(toUnixSeconds(msg.messageTimestamp) * 1000).toISOString();

      const record = this.repo.insertMessage({
        id: msg.key.id ?? undefined,
        chatJid: remoteJid,
        chatName: isGroup
          ? existingName ?? remoteJid
          : fromMe
            ? existingName ?? ''
            : contactName,
        senderJid,
        senderName: fromMe ? 'Me' : msg.pushName ?? null,
        fromMe,
        body,
        messageType,
        timestamp,
      });

      if (notifyIncoming) {
        this.events.onMessageIndexed(record);
        if (!fromMe) {
          this.events.onIncomingMessage({
            message: record,
            isGroup,
            contactName,
          });
        }
      }
    };

    sock.ev.on('messaging-history.set', ({ chats, contacts, messages }) => {
      for (const chat of chats) {
        if (!chat.id) continue;
        this.repo.upsertChat({
          jid: chat.id,
          name: chat.name ?? chat.id,
          isGroup: chat.id.endsWith('@g.us'),
          unreadCount: chat.unreadCount ?? 0,
        });
      }
      for (const contact of contacts) {
        if (!contact.id) continue;
        const name = contact.name ?? contact.notify ?? contact.verifiedName ?? contact.id;
        this.repo.upsertChat({
          jid: contact.id,
          name,
          isGroup: contact.id.endsWith('@g.us'),
        });
      }
      for (const msg of messages) {
        indexMessage(msg, false);
      }
    });

    sock.ev.on('chats.upsert', (chats) => {
      for (const chat of chats) {
        if (!chat.id) continue;
        this.repo.upsertChat({
          jid: chat.id,
          name: chat.name ?? chat.id,
          isGroup: chat.id.endsWith('@g.us'),
          unreadCount: chat.unreadCount ?? 0,
        });
      }
    });

    sock.ev.on('contacts.upsert', (contacts) => {
      for (const contact of contacts) {
        if (!contact.id) continue;
        const name = contact.name ?? contact.notify ?? contact.verifiedName ?? contact.id;
        this.repo.upsertChat({
          jid: contact.id,
          name,
          isGroup: contact.id.endsWith('@g.us'),
        });
      }
    });

    sock.ev.on('messages.upsert', ({ messages, type }) => {
      for (const msg of messages) {
        indexMessage(msg, type === 'notify');
      }
    });
  }

  async stop(): Promise<void> {
    this.stopping = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.sock) {
      try {
        this.sock.end(undefined);
      } catch {
        // ignore close error
      }
      this.sock = null;
    }
    this.emitStatus({ state: 'disconnected', connectedAt: null });
  }

  async reconnect(): Promise<PairingStatus> {
    await this.stop();
    this.stopping = false;
    await this.connect();
    return this.getStatus();
  }

  async logout(): Promise<PairingStatus> {
    try {
      await this.sock?.logout();
    } catch {
      // Proceed to clear local credentials even if socket already closed
    }
    await this.stop();
    fs.rmSync(this.authStateDir, { recursive: true, force: true });
    this.emitStatus({
      state: 'logged_out',
      qr: null,
      qrUpdatedAt: null,
      phone: null,
      displayName: null,
      jid: null,
      connectedAt: null,
      reconnectAttempts: 0,
      lastDisconnectReason: 'Logged out; credentials cleared.',
    });
    this.stopping = false;
    void this.connect();
    return this.getStatus();
  }

  getStatus(): PairingStatus {
    return { ...this.status };
  }

  async setPresence(jid: string, presence: 'composing' | 'paused'): Promise<void> {
    if (!this.sock) return;
    await this.sock.sendPresenceUpdate(presence, jid);
  }

  async sendText(jid: string, text: string): Promise<SendRawResult> {
    if (!this.sock) {
      throw new Error('WhatsApp socket is not initialized.');
    }
    const sent = await this.sock.sendMessage(jid, { text });
    return {
      messageId: sent?.key?.id ?? `wa_${Date.now()}`,
    };
  }
}
