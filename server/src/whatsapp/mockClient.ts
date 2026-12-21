import crypto from 'node:crypto';
import type { PairingStatus } from '../contracts/api.js';
import type { WhatSAIRepository } from '../db/repository.js';
import type { IWhatsAppClient, SendRawResult, WhatsAppClientEvents } from './types.js';

export interface MockSentRecord {
  messageId: string;
  jid: string;
  text: string;
  sentAt: string;
}

export interface MockPresenceRecord {
  jid: string;
  presence: 'composing' | 'paused';
  at: string;
}

/**
 * Deterministic in-process WhatsApp client for tests and offline development.
 * Seeds realistic sample chats/messages and exposes helpers to simulate incoming texts.
 */
export class MockWhatsAppClient implements IWhatsAppClient {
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
    mockMode: true,
  };

  public readonly sentMessages: MockSentRecord[] = [];
  public readonly presenceEvents: MockPresenceRecord[] = [];

  constructor(
    private readonly repo: WhatSAIRepository,
    private readonly events: WhatsAppClientEvents,
    private readonly seedFixtures = true,
  ) {}

  async start(): Promise<void> {
    if (this.seedFixtures) {
      this.seedSampleData();
    }

    const now = new Date().toISOString();
    this.status = {
      state: 'connected',
      qr: null,
      qrUpdatedAt: null,
      phone: '919000000001',
      displayName: 'WhatSAI Mock',
      jid: '919000000001@s.whatsapp.net',
      lastDisconnectReason: null,
      reconnectAttempts: 0,
      connectedAt: now,
      mockMode: true,
    };
    this.events.onQr(null, null);
    this.events.onStatus({ ...this.status });
  }

  async stop(): Promise<void> {
    this.status = { ...this.status, state: 'disconnected', connectedAt: null };
    this.events.onStatus({ ...this.status });
  }

  async reconnect(): Promise<PairingStatus> {
    this.status = {
      ...this.status,
      reconnectAttempts: this.status.reconnectAttempts + 1,
      state: 'connected',
      qr: null,
      qrUpdatedAt: null,
      connectedAt: new Date().toISOString(),
    };
    this.events.onQr(null, null);
    this.events.onStatus({ ...this.status });
    return { ...this.status };
  }

  async logout(): Promise<PairingStatus> {
    const qrTime = new Date().toISOString();
    const demoQr = `2@MOCK-WHATSAI-PAIRING-${Date.now()}`;
    this.status = {
      ...this.status,
      state: 'qr_ready',
      qr: demoQr,
      qrUpdatedAt: qrTime,
      connectedAt: null,
      lastDisconnectReason: 'User requested logout',
    };
    this.events.onQr(demoQr, qrTime);
    this.events.onStatus({ ...this.status });
    return { ...this.status };
  }

  getStatus(): PairingStatus {
    return { ...this.status };
  }

  async setPresence(jid: string, presence: 'composing' | 'paused'): Promise<void> {
    this.presenceEvents.push({ jid, presence, at: new Date().toISOString() });
  }

  async sendText(jid: string, text: string): Promise<SendRawResult> {
    const messageId = `mock_${crypto.randomUUID()}`;
    this.sentMessages.push({
      messageId,
      jid,
      text,
      sentAt: new Date().toISOString(),
    });
    return { messageId };
  }

  /** Simulates an inbound WhatsApp message from a contact or group. */
  simulateIncoming(input: {
    chatJid: string;
    contactName: string;
    body: string;
    isGroup?: boolean;
  }): void {
    const isGroup = input.isGroup ?? input.chatJid.endsWith('@g.us');
    const msg = this.repo.insertMessage({
      id: `in_${crypto.randomUUID()}`,
      chatJid: input.chatJid,
      chatName: input.contactName,
      senderJid: input.chatJid,
      senderName: input.contactName,
      fromMe: false,
      body: input.body,
      messageType: 'text',
      timestamp: new Date().toISOString(),
    });

    this.events.onMessageIndexed(msg);
    this.events.onIncomingMessage({
      message: msg,
      isGroup,
      contactName: input.contactName,
    });
  }

  private seedSampleData(): void {
    const existing = this.repo.searchChats('', 1);
    if (existing.length > 0) return;

    const base = Date.now() - 3_600_000;
    const aliceJid = '919876543210@s.whatsapp.net';
    const momJid = '919811112222@s.whatsapp.net';
    const groupJid = '120363000000001@g.us';

    this.repo.upsertChat({
      jid: aliceJid,
      name: 'Alice',
      phone: '919876543210',
      isGroup: false,
    });
    this.repo.insertMessage({
      id: 'seed_1',
      chatJid: aliceJid,
      chatName: 'Alice',
      senderJid: aliceJid,
      senderName: 'Alice',
      fromMe: false,
      body: 'Hey! Are we still on for the design review at 5pm?',
      timestamp: new Date(base + 10_000).toISOString(),
    });
    this.repo.insertMessage({
      id: 'seed_2',
      chatJid: aliceJid,
      chatName: 'Alice',
      senderJid: '919000000001@s.whatsapp.net',
      senderName: 'Me',
      fromMe: true,
      body: 'Yes! I will ping you right before joining.',
      timestamp: new Date(base + 60_000).toISOString(),
    });

    this.repo.upsertChat({
      jid: momJid,
      name: 'Mom',
      phone: '919811112222',
      isGroup: false,
    });
    this.repo.insertMessage({
      id: 'seed_3',
      chatJid: momJid,
      chatName: 'Mom',
      senderJid: momJid,
      senderName: 'Mom',
      fromMe: false,
      body: 'Call me whenever you are free tonight!',
      timestamp: new Date(base + 120_000).toISOString(),
    });

    this.repo.upsertChat({
      jid: groupJid,
      name: 'Weekend Trip',
      isGroup: true,
    });
    this.repo.insertMessage({
      id: 'seed_4',
      chatJid: groupJid,
      chatName: 'Weekend Trip',
      senderJid: aliceJid,
      senderName: 'Alice',
      fromMe: false,
      body: 'Who is bringing the snacks tomorrow?',
      timestamp: new Date(base + 180_000).toISOString(),
    });
  }
}
