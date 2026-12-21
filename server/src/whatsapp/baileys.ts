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
        const remoteJid = msg.key.remoteJid;
        if (!remoteJid) continue;
        if (remoteJid === 'status@broadcast' || remoteJid.endsWith('@newsletter')) continue;

        const { body, messageType } = extractMessageBody(msg);
        if (!body) continue;

        const fromMe = Boolean(msg.key.fromMe);
        const isGroup = remoteJid.endsWith('@g.us');
        const senderJid = fromMe
          ? this.status.jid ?? 'me@s.whatsapp.net'
          : msg.key.participant ?? remoteJid;
        const contactName = msg.pushName ?? this.repo.getChat(remoteJid)?.name ?? remoteJid;
        const tsSeconds = Number(msg.messageTimestamp ?? Date.now() / 1000);
        const timestamp = new Date(tsSeconds * 1000).toISOString();

        const record = this.repo.insertMessage({
          id: msg.key.id ?? undefined,
          chatJid: remoteJid,
          chatName: isGroup ? this.repo.getChat(remoteJid)?.name ?? remoteJid : contactName,
          senderJid,
          senderName: msg.pushName ?? null,
          fromMe,
          body,
          messageType,
          timestamp,
        });

        this.events.onMessageIndexed(record);

        if (type === 'notify' && !fromMe) {
          this.events.onIncomingMessage({
            message: record,
            isGroup,
            contactName,
          });
        }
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
