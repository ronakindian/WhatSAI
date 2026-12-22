import fs from 'node:fs';
import { Boom } from '@hapi/boom';
import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  useMultiFileAuthState,
  type Contact,
  type WAMessage,
  type WASocket,
} from '@whiskeysockets/baileys';
import pino from 'pino';
import qrcodeTerminal from 'qrcode-terminal';
import type { PairingStatus } from '../contracts/api.js';
import { extractRealPhoneFromJid, type WhatSAIRepository } from '../db/repository.js';
import type { IWhatsAppClient, SendRawResult, WhatsAppClientEvents } from './types.js';

function stripDeviceSuffix(jid: string): string {
  const [userPart, domain] = jid.split('@');
  if (!userPart || !domain) return jid;
  const cleanUser = userPart.split(':')[0] ?? userPart;
  return `${cleanUser}@${domain}`;
}

function isIgnoredJid(jid: string): boolean {
  return (
    jid === 'status@broadcast' ||
    jid.endsWith('@broadcast') ||
    jid.endsWith('@newsletter')
  );
}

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
  private readonly lidToPn = new Map<string, string>();
  private readonly savedContactNames = new Map<string, string>();
  private readonly pendingGroupLookups = new Set<string>();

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
        void this.backfillExistingLidChats();
        void this.syncAllGroupNames();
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

    const canonicalizeJid = (rawJid: string, altJid?: string): string => {
      const cleanRaw = stripDeviceSuffix(rawJid);
      if (cleanRaw.endsWith('@lid')) {
        if (altJid && altJid.endsWith('@s.whatsapp.net')) {
          const cleanAlt = stripDeviceSuffix(altJid);
          this.lidToPn.set(cleanRaw, cleanAlt);
          this.repo.mergeChatJid(cleanRaw, cleanAlt, {
            name: this.savedContactNames.get(cleanAlt) ?? this.savedContactNames.get(cleanRaw),
            phone: extractRealPhoneFromJid(cleanAlt),
          });
          return cleanAlt;
        }
        const mapped = this.lidToPn.get(cleanRaw);
        if (mapped) return mapped;
      }
      if (altJid && altJid.endsWith('@lid') && cleanRaw.endsWith('@s.whatsapp.net')) {
        const cleanAltLid = stripDeviceSuffix(altJid);
        this.lidToPn.set(cleanAltLid, cleanRaw);
        this.repo.mergeChatJid(cleanAltLid, cleanRaw, {
          name: this.savedContactNames.get(cleanRaw) ?? this.savedContactNames.get(cleanAltLid),
          phone: extractRealPhoneFromJid(cleanRaw),
        });
      }
      return cleanRaw;
    };

    const upsertContactRecord = (contact: Partial<Contact>): void => {
      const rawId = contact.id ? stripDeviceSuffix(contact.id) : undefined;
      const lid = contact.lid
        ? stripDeviceSuffix(contact.lid)
        : rawId?.endsWith('@lid')
          ? rawId
          : undefined;
      const pn = contact.phoneNumber
        ? stripDeviceSuffix(contact.phoneNumber)
        : rawId?.endsWith('@s.whatsapp.net')
          ? rawId
          : lid
            ? this.lidToPn.get(lid)
            : undefined;

      const targetJid = pn ?? rawId ?? lid;
      if (!targetJid || isIgnoredJid(targetJid)) return;

      const savedName = contact.name?.trim() || undefined;
      const fallbackName = contact.verifiedName?.trim() || contact.notify?.trim() || undefined;
      if (savedName) {
        this.savedContactNames.set(targetJid, savedName);
        if (lid) this.savedContactNames.set(lid, savedName);
      }

      const bestName =
        savedName ??
        this.savedContactNames.get(targetJid) ??
        (lid ? this.savedContactNames.get(lid) : undefined) ??
        fallbackName ??
        '';
      const realPhone = extractRealPhoneFromJid(targetJid);

      if (lid && pn && lid !== pn) {
        this.lidToPn.set(lid, pn);
        this.repo.mergeChatJid(lid, pn, { name: bestName || undefined, phone: realPhone });
        return;
      }

      this.repo.upsertChat({
        jid: targetJid,
        name: bestName,
        phone: realPhone,
        isGroup: targetJid.endsWith('@g.us'),
      });
    };

    const indexMessage = (msg: WAMessage, notifyIncoming: boolean): void => {
      const rawRemoteJid = msg.key.remoteJid;
      if (!rawRemoteJid || isIgnoredJid(rawRemoteJid)) return;

      const { body, messageType } = extractMessageBody(msg);
      if (!body) return;

      const remoteJid = canonicalizeJid(rawRemoteJid, msg.key.remoteJidAlt);
      if (remoteJid.endsWith('@lid')) {
        void this.resolveLidAsync(remoteJid);
      }

      const fromMe = Boolean(msg.key.fromMe);
      const isGroup = remoteJid.endsWith('@g.us');
      const existingName = this.repo.getChat(remoteJid)?.name;
      if (isGroup && (!existingName || existingName === remoteJid || existingName.endsWith('@g.us'))) {
        void this.resolveGroupNameAsync(remoteJid);
      }
      const rawSenderJid = fromMe
        ? this.status.jid ?? 'me@s.whatsapp.net'
        : msg.key.participant ?? remoteJid;
      const senderJid = fromMe
        ? stripDeviceSuffix(rawSenderJid)
        : canonicalizeJid(rawSenderJid, msg.key.participantAlt);

      const savedName = this.savedContactNames.get(remoteJid);
      const phoneLabel = extractRealPhoneFromJid(remoteJid);
      const contactName = fromMe
        ? savedName ?? existingName ?? (phoneLabel ? `+${phoneLabel}` : remoteJid)
        : savedName ?? msg.pushName ?? existingName ?? (phoneLabel ? `+${phoneLabel}` : remoteJid);
      const timestamp = new Date(toUnixSeconds(msg.messageTimestamp) * 1000).toISOString();

      const record = this.repo.insertMessage({
        id: msg.key.id ?? undefined,
        chatJid: remoteJid,
        chatName: isGroup
          ? existingName ?? remoteJid
          : fromMe
            ? savedName ?? existingName ?? ''
            : contactName,
        senderJid,
        senderName: fromMe ? 'Me' : this.savedContactNames.get(senderJid) ?? msg.pushName ?? null,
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

    sock.ev.on('lid-mapping.update', ({ lid, pn }) => {
      if (!lid || !pn) return;
      const cleanLid = stripDeviceSuffix(lid);
      const cleanPn = stripDeviceSuffix(pn);
      this.lidToPn.set(cleanLid, cleanPn);
      this.repo.mergeChatJid(cleanLid, cleanPn, {
        name: this.savedContactNames.get(cleanPn) ?? this.savedContactNames.get(cleanLid),
        phone: extractRealPhoneFromJid(cleanPn),
      });
    });

    sock.ev.on('messaging-history.set', ({ chats, contacts, messages }) => {
      // Index contacts first so LID mappings & saved phonebook names exist before chats/messages
      for (const contact of contacts) {
        upsertContactRecord(contact);
      }
      for (const chat of chats) {
        if (!chat.id) continue;
        const jid = canonicalizeJid(chat.id);
        if (isIgnoredJid(jid)) continue;
        this.repo.upsertChat({
          jid,
          name: this.savedContactNames.get(jid) ?? chat.name ?? '',
          phone: extractRealPhoneFromJid(jid),
          isGroup: jid.endsWith('@g.us'),
          unreadCount: chat.unreadCount ?? 0,
        });
      }
      for (const msg of messages) {
        indexMessage(msg, false);
      }
      void this.backfillExistingLidChats();
      void this.syncAllGroupNames();
    });

    sock.ev.on('chats.upsert', (chats) => {
      for (const chat of chats) {
        if (!chat.id) continue;
        const jid = canonicalizeJid(chat.id);
        if (isIgnoredJid(jid)) continue;
        this.repo.upsertChat({
          jid,
          name: this.savedContactNames.get(jid) ?? chat.name ?? '',
          phone: extractRealPhoneFromJid(jid),
          isGroup: jid.endsWith('@g.us'),
          unreadCount: chat.unreadCount ?? 0,
        });
      }
    });

    sock.ev.on('chats.update', (updates) => {
      for (const update of updates) {
        if (!update.id) continue;
        const jid = canonicalizeJid(update.id);
        if (isIgnoredJid(jid)) continue;
        this.repo.upsertChat({
          jid,
          name: this.savedContactNames.get(jid) ?? update.name ?? '',
          phone: extractRealPhoneFromJid(jid),
          isGroup: jid.endsWith('@g.us'),
          unreadCount: update.unreadCount ?? undefined,
        });
      }
    });

    sock.ev.on('contacts.upsert', (contacts) => {
      for (const contact of contacts) {
        upsertContactRecord(contact);
      }
    });

    sock.ev.on('contacts.update', (updates) => {
      for (const update of updates) {
        upsertContactRecord(update);
      }
    });

    sock.ev.on('groups.upsert', (groups) => {
      for (const group of groups) {
        if (!group.id || !group.subject) continue;
        this.repo.upsertChat({
          jid: group.id,
          name: group.subject,
          isGroup: true,
        });
      }
    });

    sock.ev.on('groups.update', (updates) => {
      for (const update of updates) {
        if (!update.id || !update.subject) continue;
        this.repo.upsertChat({
          jid: update.id,
          name: update.subject,
          isGroup: true,
        });
      }
    });

    sock.ev.on('messages.upsert', ({ messages, type }) => {
      for (const msg of messages) {
        indexMessage(msg, type === 'notify');
      }
    });
  }

  private async resolveLidAsync(lid: string): Promise<string | null> {
    const cleanLid = stripDeviceSuffix(lid);
    const cached = this.lidToPn.get(cleanLid);
    if (cached) return cached;
    if (!this.sock) return null;

    try {
      const pn = await this.sock.signalRepository.lidMapping.getPNForLID(cleanLid);
      if (pn && pn.endsWith('@s.whatsapp.net')) {
        const cleanPn = stripDeviceSuffix(pn);
        this.lidToPn.set(cleanLid, cleanPn);
        this.repo.mergeChatJid(cleanLid, cleanPn, {
          name: this.savedContactNames.get(cleanPn) ?? this.savedContactNames.get(cleanLid),
          phone: extractRealPhoneFromJid(cleanPn),
        });
        return cleanPn;
      }
    } catch {
      // Ignore if mapping is not yet known to Baileys
    }
    return null;
  }

  private async backfillExistingLidChats(): Promise<void> {
    const lidChats = this.repo.listLidChats();
    for (const chat of lidChats) {
      await this.resolveLidAsync(chat.jid);
    }
  }

  private async syncAllGroupNames(): Promise<void> {
    if (!this.sock) return;
    try {
      const groups = await this.sock.groupFetchAllParticipating();
      for (const [jid, meta] of Object.entries(groups)) {
        if (!jid || !meta.subject) continue;
        this.repo.upsertChat({
          jid,
          name: meta.subject,
          isGroup: true,
        });
      }
    } catch {
      // Fallback to per-group lookup for any unnamed group rows
    }

    const unnamed = this.repo.listUnnamedGroupChats();
    for (const chat of unnamed) {
      await this.resolveGroupNameAsync(chat.jid);
    }
  }

  private async resolveGroupNameAsync(groupJid: string): Promise<void> {
    if (!this.sock || !groupJid.endsWith('@g.us')) return;
    if (this.pendingGroupLookups.has(groupJid)) return;
    this.pendingGroupLookups.add(groupJid);

    try {
      const meta = await this.sock.groupMetadata(groupJid);
      if (meta?.subject) {
        this.repo.upsertChat({
          jid: groupJid,
          name: meta.subject,
          isGroup: true,
        });
      }
    } catch {
      // Ignore if group metadata is inaccessible (e.g. left group)
    } finally {
      this.pendingGroupLookups.delete(groupJid);
    }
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
