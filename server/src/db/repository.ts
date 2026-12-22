import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  ApprovalStatus,
  AssistantTurn,
  BusyModeSettings,
  ChatSummary,
  GuardrailSettings,
  MessageRecord,
  PendingApproval,
  RateLimitStatus,
  SafetyRule,
  SafetyRuleType,
  ScheduledMessage,
  ScheduledStatus,
  SendSource,
  ToolCallTrace,
} from '../contracts/api.js';

interface DefaultSettings {
  maxMessagesPerMinute: number;
  minDelayMs: number;
  maxDelayMs: number;
  allowGroupAutoReply: boolean;
  busyReplyCooldownMinutes: number;
}

type Row = Record<string, unknown>;

function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : value == null ? fallback : String(value);
}

function nullableStr(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function num(value: unknown, fallback = 0): number {
  return typeof value === 'number' ? value : Number(value ?? fallback);
}

function bool(value: unknown): boolean {
  return num(value) !== 0;
}

export function extractRealPhoneFromJid(jid: string): string | null {
  if (!jid.endsWith('@s.whatsapp.net')) return null;
  const userPart = jid.split('@')[0]?.split(':')[0] ?? '';
  const digits = userPart.replace(/\D/g, '');
  return digits.length >= 6 ? digits : null;
}

export function isPlaceholderChatName(name: string | null | undefined, jid: string): boolean {
  if (!name) return true;
  const trimmed = name.trim();
  if (!trimmed) return true;
  if (trimmed === jid) return true;
  if (
    trimmed.endsWith('@lid') ||
    trimmed.endsWith('@s.whatsapp.net') ||
    trimmed.endsWith('@g.us')
  ) {
    return true;
  }
  // Treat pure phone-like digit strings as placeholders so saved names are never overwritten
  return /^\+?[\d\s().-]+$/.test(trimmed);
}

export class WhatSAIRepository {
  constructor(
    private readonly db: DatabaseSync,
    private readonly defaults: DefaultSettings,
  ) {
    this.ensureDefaultSettings();
    this.cleanupNoiseChats();
  }

  private cleanupNoiseChats(): void {
    this.db
      .prepare(
        `DELETE FROM chats
         WHERE jid = 'status@broadcast'
            OR jid LIKE '%@broadcast'
            OR jid LIKE '%@newsletter'`,
      )
      .run();
  }

  private nowIso(): string {
    return new Date().toISOString();
  }

  private ensureDefaultSettings(): void {
    const busyDefault: BusyModeSettings = {
      enabled: false,
      reason: '',
      draftAndApprove: true,
      cooldownMinutes: this.defaults.busyReplyCooldownMinutes,
    };

    const guardrailsDefault: GuardrailSettings = {
      maxMessagesPerMinute: this.defaults.maxMessagesPerMinute,
      minDelayMs: this.defaults.minDelayMs,
      maxDelayMs: this.defaults.maxDelayMs,
      listMode: 'off',
      allowGroupAutoReply: this.defaults.allowGroupAutoReply,
    };

    const stmt = this.db.prepare(
      `INSERT OR IGNORE INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)`,
    );
    const now = this.nowIso();
    stmt.run('busy_mode', JSON.stringify(busyDefault), now);
    stmt.run('guardrails', JSON.stringify(guardrailsDefault), now);
  }

  /* -------------------- Chats & Messages -------------------- */

  upsertChat(input: {
    jid: string;
    name: string;
    phone?: string | null;
    isGroup?: boolean;
    unreadCount?: number;
    lastMessagePreview?: string | null;
    lastMessageAt?: string | null;
  }): ChatSummary {
    const now = this.nowIso();
    const isGroup = input.isGroup ?? input.jid.endsWith('@g.us');
    const phone =
      input.phone ??
      (!isGroup ? extractRealPhoneFromJid(input.jid) : null);

    const existing = this.getChat(input.jid);
    let nextName = input.name?.trim() || '';
    if (existing) {
      const existingIsPlaceholder = isPlaceholderChatName(existing.name, input.jid);
      const incomingIsPlaceholder = isPlaceholderChatName(nextName, input.jid);
      if (incomingIsPlaceholder && !existingIsPlaceholder) {
        nextName = existing.name;
      } else if (!nextName) {
        nextName = existing.name;
      }
    } else if (!nextName) {
      nextName = phone ? `+${phone}` : input.jid;
    }

    this.db
      .prepare(
        `INSERT INTO chats (jid, name, phone, is_group, unread_count, last_message_preview, last_message_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(jid) DO UPDATE SET
           name = excluded.name,
           phone = COALESCE(excluded.phone, chats.phone),
           is_group = excluded.is_group,
           unread_count = COALESCE(excluded.unread_count, chats.unread_count),
           last_message_preview = COALESCE(excluded.last_message_preview, chats.last_message_preview),
           last_message_at = CASE
             WHEN excluded.last_message_at IS NOT NULL AND (chats.last_message_at IS NULL OR excluded.last_message_at >= chats.last_message_at)
               THEN excluded.last_message_at
             ELSE chats.last_message_at
           END,
           updated_at = excluded.updated_at`,
      )
      .run(
        input.jid,
        nextName,
        phone,
        isGroup ? 1 : 0,
        input.unreadCount ?? existing?.unreadCount ?? 0,
        input.lastMessagePreview ?? null,
        input.lastMessageAt ?? null,
        now,
      );

    return this.getChat(input.jid)!;
  }

  listLidChats(): ChatSummary[] {
    const rows = this.db
      .prepare(`SELECT * FROM chats WHERE jid LIKE '%@lid'`)
      .all() as Row[];
    return rows.map((r) => this.mapChat(r));
  }

  listUnnamedGroupChats(): ChatSummary[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM chats
         WHERE jid LIKE '%@g.us'
           AND (name = '' OR name = jid OR name LIKE '%@g.us')`,
      )
      .all() as Row[];
    return rows.map((r) => this.mapChat(r));
  }

  /**
   * Migrates an @lid chat row and all foreign-key references into the canonical @s.whatsapp.net JID.
   */
  mergeChatJid(
    fromJid: string,
    toJid: string,
    info?: { name?: string; phone?: string | null },
  ): ChatSummary | null {
    if (!fromJid || !toJid) return null;
    if (fromJid === toJid) {
      if (info?.name || info?.phone) {
        return this.upsertChat({
          jid: toJid,
          name: info.name ?? '',
          phone: info.phone ?? undefined,
        });
      }
      return this.getChat(toJid);
    }

    const fromChat = this.getChat(fromJid);
    const toChat = this.getChat(toJid);
    if (!fromChat && !toChat && !info?.name && !info?.phone) {
      return null;
    }

    const candidateName = [info?.name, toChat?.name, fromChat?.name].find(
      (n) => !isPlaceholderChatName(n, toJid) && !isPlaceholderChatName(n, fromJid),
    );
    const phone =
      info?.phone ??
      extractRealPhoneFromJid(toJid) ??
      toChat?.phone ??
      null;
    const finalName = candidateName ?? (phone ? `+${phone}` : toChat?.name ?? fromChat?.name ?? toJid);

    const lastMessageAt =
      fromChat?.lastMessageAt && (!toChat?.lastMessageAt || fromChat.lastMessageAt > toChat.lastMessageAt)
        ? fromChat.lastMessageAt
        : toChat?.lastMessageAt ?? null;
    const lastMessagePreview =
      fromChat?.lastMessageAt && (!toChat?.lastMessageAt || fromChat.lastMessageAt > toChat.lastMessageAt)
        ? fromChat.lastMessagePreview
        : toChat?.lastMessagePreview ?? fromChat?.lastMessagePreview ?? null;
    const unreadCount = Math.max(fromChat?.unreadCount ?? 0, toChat?.unreadCount ?? 0);

    this.db.exec('BEGIN');
    try {
      this.upsertChat({
        jid: toJid,
        name: finalName,
        phone,
        isGroup: toJid.endsWith('@g.us'),
        unreadCount,
        lastMessagePreview,
        lastMessageAt,
      });

      this.db.prepare(`UPDATE messages SET chat_jid = ? WHERE chat_jid = ?`).run(toJid, fromJid);
      this.db.prepare(`UPDATE messages SET sender_jid = ? WHERE sender_jid = ?`).run(toJid, fromJid);
      this.db.prepare(`UPDATE scheduled_messages SET chat_jid = ? WHERE chat_jid = ?`).run(toJid, fromJid);
      this.db.prepare(`UPDATE pending_approvals SET chat_jid = ? WHERE chat_jid = ?`).run(toJid, fromJid);
      this.db.prepare(`UPDATE outbound_rate_log SET chat_jid = ? WHERE chat_jid = ?`).run(toJid, fromJid);

      // Avoid UNIQUE(jid) collision if both JIDs have safety rules
      this.db
        .prepare(
          `DELETE FROM safety_rules WHERE jid = ? AND EXISTS (SELECT 1 FROM safety_rules WHERE jid = ?)`,
        )
        .run(fromJid, toJid);
      this.db.prepare(`UPDATE safety_rules SET jid = ? WHERE jid = ?`).run(toJid, fromJid);

      this.db.prepare(`DELETE FROM chats WHERE jid = ?`).run(fromJid);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return this.getChat(toJid);
  }

  private mapChat(row: Row): ChatSummary {
    return {
      jid: str(row.jid),
      name: str(row.name),
      phone: nullableStr(row.phone),
      isGroup: bool(row.is_group),
      unreadCount: num(row.unread_count),
      lastMessagePreview: nullableStr(row.last_message_preview),
      lastMessageAt: nullableStr(row.last_message_at),
      updatedAt: str(row.updated_at),
    };
  }

  getChat(jid: string): ChatSummary | null {
    const row = this.db.prepare(`SELECT * FROM chats WHERE jid = ?`).get(jid) as
      | Row
      | undefined;
    return row ? this.mapChat(row) : null;
  }

  searchChats(query = '', limit = 25): ChatSummary[] {
    const trimmed = query.trim();
    const safeLimit = Math.max(1, Math.min(limit, 100));
    const noiseFilter = `jid != 'status@broadcast' AND jid NOT LIKE '%@broadcast' AND jid NOT LIKE '%@newsletter'`;
    if (!trimmed) {
      const rows = this.db
        .prepare(
          `SELECT * FROM chats
           WHERE ${noiseFilter}
           ORDER BY COALESCE(last_message_at, updated_at) DESC
           LIMIT ?`,
        )
        .all(safeLimit) as Row[];
      return rows.map((r) => this.mapChat(r));
    }

    const pattern = `%${trimmed.toLowerCase()}%`;
    const rows = this.db
      .prepare(
        `SELECT * FROM chats
         WHERE ${noiseFilter}
           AND (LOWER(name) LIKE ?
            OR LOWER(COALESCE(phone, '')) LIKE ?
            OR LOWER(jid) LIKE ?
            OR LOWER(COALESCE(last_message_preview, '')) LIKE ?)
         ORDER BY COALESCE(last_message_at, updated_at) DESC
         LIMIT ?`,
      )
      .all(pattern, pattern, pattern, pattern, safeLimit) as Row[];
    return rows.map((r) => this.mapChat(r));
  }

  resolveContact(contact: string): ChatSummary | null {
    const raw = contact.trim();
    if (!raw) return null;

    if (raw.includes('@')) {
      return this.getChat(raw);
    }

    const digits = raw.replace(/\D/g, '');
    if (digits.length >= 7) {
      const exactJid = this.getChat(`${digits}@s.whatsapp.net`);
      if (exactJid) return exactJid;
      const byPhone = this.db
        .prepare(`SELECT * FROM chats WHERE REPLACE(REPLACE(COALESCE(phone, ''), '+', ''), ' ', '') LIKE ? LIMIT 1`)
        .get(`%${digits}%`) as Row | undefined;
      if (byPhone) return this.mapChat(byPhone);
    }

    const exactName = this.db
      .prepare(`SELECT * FROM chats WHERE LOWER(name) = LOWER(?) LIMIT 1`)
      .get(raw) as Row | undefined;
    if (exactName) return this.mapChat(exactName);

    const matches = this.searchChats(raw, 1);
    return matches[0] ?? null;
  }

  insertMessage(input: {
    id?: string;
    chatJid: string;
    chatName?: string;
    senderJid: string;
    senderName?: string | null;
    fromMe: boolean;
    body: string;
    messageType?: string;
    isAutoReply?: boolean;
    timestamp?: string;
  }): MessageRecord {
    const id = input.id ?? `msg_${crypto.randomUUID()}`;
    const ts = input.timestamp ?? this.nowIso();
    const createdAt = this.nowIso();
    const isGroup = input.chatJid.endsWith('@g.us');

    if (!this.getChat(input.chatJid)) {
      this.upsertChat({
        jid: input.chatJid,
        name: input.chatName ?? input.senderName ?? input.chatJid,
        isGroup,
        lastMessagePreview: input.body.slice(0, 140),
        lastMessageAt: ts,
      });
    } else {
      this.upsertChat({
        jid: input.chatJid,
        name: input.chatName ?? '',
        isGroup,
        lastMessagePreview: input.body.slice(0, 140),
        lastMessageAt: ts,
      });
    }

    this.db
      .prepare(
        `INSERT OR IGNORE INTO messages
           (id, chat_jid, sender_jid, sender_name, from_me, body, message_type, is_auto_reply, timestamp, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.chatJid,
        input.senderJid,
        input.senderName ?? null,
        input.fromMe ? 1 : 0,
        input.body,
        input.messageType ?? 'text',
        input.isAutoReply ? 1 : 0,
        ts,
        createdAt,
      );

    const row = this.db.prepare(`SELECT * FROM messages WHERE id = ?`).get(id) as Row;
    return this.mapMessage(row);
  }

  private mapMessage(row: Row): MessageRecord {
    return {
      id: str(row.id),
      chatJid: str(row.chat_jid),
      senderJid: str(row.sender_jid),
      senderName: nullableStr(row.sender_name),
      fromMe: bool(row.from_me),
      body: str(row.body),
      messageType: str(row.message_type, 'text'),
      isAutoReply: bool(row.is_auto_reply),
      timestamp: str(row.timestamp),
      createdAt: str(row.created_at),
    };
  }

  getRecentMessages(chatJid: string, limit = 20): MessageRecord[] {
    const safeLimit = Math.max(1, Math.min(limit, 100));
    const rows = this.db
      .prepare(
        `SELECT * FROM messages
         WHERE chat_jid = ?
         ORDER BY timestamp DESC
         LIMIT ?`,
      )
      .all(chatJid, safeLimit) as Row[];
    return rows.reverse().map((r) => this.mapMessage(r));
  }

  getLastAutoReplyAt(chatJid: string): string | null {
    const row = this.db
      .prepare(
        `SELECT timestamp FROM messages
         WHERE chat_jid = ? AND is_auto_reply = 1
         ORDER BY timestamp DESC
         LIMIT 1`,
      )
      .get(chatJid) as Row | undefined;
    return row ? nullableStr(row.timestamp) : null;
  }

  /* -------------------- Scheduled Messages -------------------- */

  private mapScheduled(row: Row): ScheduledMessage {
    return {
      id: str(row.id),
      contactQuery: str(row.contact_query),
      chatJid: nullableStr(row.chat_jid),
      body: str(row.body),
      scheduledFor: str(row.scheduled_for),
      status: str(row.status) as ScheduledStatus,
      error: nullableStr(row.error),
      createdAt: str(row.created_at),
      updatedAt: str(row.updated_at),
      sentAt: nullableStr(row.sent_at),
    };
  }

  createScheduledMessage(input: {
    contactQuery: string;
    chatJid?: string | null;
    body: string;
    scheduledFor: string;
  }): ScheduledMessage {
    const id = `sch_${crypto.randomUUID()}`;
    const now = this.nowIso();
    const iso = new Date(input.scheduledFor).toISOString();

    this.db
      .prepare(
        `INSERT INTO scheduled_messages
           (id, contact_query, chat_jid, body, scheduled_for, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)`,
      )
      .run(id, input.contactQuery, input.chatJid ?? null, input.body, iso, now, now);

    return this.getScheduledMessage(id)!;
  }

  getScheduledMessage(id: string): ScheduledMessage | null {
    const row = this.db
      .prepare(`SELECT * FROM scheduled_messages WHERE id = ?`)
      .get(id) as Row | undefined;
    return row ? this.mapScheduled(row) : null;
  }

  listScheduledMessages(status?: ScheduledStatus): ScheduledMessage[] {
    const rows = status
      ? (this.db
          .prepare(
            `SELECT * FROM scheduled_messages WHERE status = ? ORDER BY scheduled_for ASC`,
          )
          .all(status) as Row[])
      : (this.db
          .prepare(`SELECT * FROM scheduled_messages ORDER BY scheduled_for ASC`)
          .all() as Row[]);
    return rows.map((r) => this.mapScheduled(r));
  }

  listDueScheduledMessages(nowIso = this.nowIso()): ScheduledMessage[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM scheduled_messages
         WHERE status = 'pending' AND scheduled_for <= ?
         ORDER BY scheduled_for ASC`,
      )
      .all(nowIso) as Row[];
    return rows.map((r) => this.mapScheduled(r));
  }

  updateScheduledMessage(
    id: string,
    patch: {
      contactQuery?: string;
      chatJid?: string | null;
      body?: string;
      scheduledFor?: string;
      status?: ScheduledStatus;
      error?: string | null;
      sentAt?: string | null;
    },
  ): ScheduledMessage | null {
    const existing = this.getScheduledMessage(id);
    if (!existing) return null;

    const now = this.nowIso();
    const scheduledFor = patch.scheduledFor
      ? new Date(patch.scheduledFor).toISOString()
      : existing.scheduledFor;

    this.db
      .prepare(
        `UPDATE scheduled_messages SET
           contact_query = ?,
           chat_jid = ?,
           body = ?,
           scheduled_for = ?,
           status = ?,
           error = ?,
           sent_at = ?,
           updated_at = ?
         WHERE id = ?`,
      )
      .run(
        patch.contactQuery ?? existing.contactQuery,
        patch.chatJid !== undefined ? patch.chatJid : existing.chatJid,
        patch.body ?? existing.body,
        scheduledFor,
        patch.status ?? existing.status,
        patch.error !== undefined ? patch.error : existing.error,
        patch.sentAt !== undefined ? patch.sentAt : existing.sentAt,
        now,
        id,
      );

    return this.getScheduledMessage(id);
  }

  countPendingScheduled(): number {
    const row = this.db
      .prepare(`SELECT COUNT(*) AS cnt FROM scheduled_messages WHERE status = 'pending'`)
      .get() as Row;
    return num(row.cnt);
  }

  /* -------------------- Pending Approvals -------------------- */

  private mapApproval(row: Row): PendingApproval {
    return {
      id: str(row.id),
      chatJid: str(row.chat_jid),
      contactName: str(row.contact_name),
      incomingMessageId: nullableStr(row.incoming_message_id),
      incomingText: str(row.incoming_text),
      draftText: str(row.draft_text),
      busyReason: str(row.busy_reason),
      status: str(row.status) as ApprovalStatus,
      resolvedAt: nullableStr(row.resolved_at),
      createdAt: str(row.created_at),
      updatedAt: str(row.updated_at),
    };
  }

  createApproval(input: {
    chatJid: string;
    contactName: string;
    incomingMessageId?: string | null;
    incomingText: string;
    draftText: string;
    busyReason: string;
  }): PendingApproval {
    const id = `apr_${crypto.randomUUID()}`;
    const now = this.nowIso();
    this.db
      .prepare(
        `INSERT INTO pending_approvals
           (id, chat_jid, contact_name, incoming_message_id, incoming_text, draft_text, busy_reason, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
      )
      .run(
        id,
        input.chatJid,
        input.contactName,
        input.incomingMessageId ?? null,
        input.incomingText,
        input.draftText,
        input.busyReason,
        now,
        now,
      );
    return this.getApproval(id)!;
  }

  getApproval(id: string): PendingApproval | null {
    const row = this.db
      .prepare(`SELECT * FROM pending_approvals WHERE id = ?`)
      .get(id) as Row | undefined;
    return row ? this.mapApproval(row) : null;
  }

  listApprovals(status?: ApprovalStatus): PendingApproval[] {
    const rows = status
      ? (this.db
          .prepare(
            `SELECT * FROM pending_approvals WHERE status = ? ORDER BY created_at DESC`,
          )
          .all(status) as Row[])
      : (this.db
          .prepare(`SELECT * FROM pending_approvals ORDER BY created_at DESC`)
          .all() as Row[]);
    return rows.map((r) => this.mapApproval(r));
  }

  resolveApproval(
    id: string,
    status: ApprovalStatus,
    finalDraftText?: string,
  ): PendingApproval | null {
    const existing = this.getApproval(id);
    if (!existing) return null;
    const now = this.nowIso();
    this.db
      .prepare(
        `UPDATE pending_approvals SET
           status = ?,
           draft_text = ?,
           resolved_at = ?,
           updated_at = ?
         WHERE id = ?`,
      )
      .run(status, finalDraftText ?? existing.draftText, now, now, id);
    return this.getApproval(id);
  }

  countPendingApprovals(): number {
    const row = this.db
      .prepare(`SELECT COUNT(*) AS cnt FROM pending_approvals WHERE status = 'pending'`)
      .get() as Row;
    return num(row.cnt);
  }

  /* -------------------- Safety Rules -------------------- */

  private mapRule(row: Row): SafetyRule {
    return {
      id: str(row.id),
      jid: str(row.jid),
      displayName: str(row.display_name),
      ruleType: str(row.rule_type) as SafetyRuleType,
      createdAt: str(row.created_at),
    };
  }

  listSafetyRules(): SafetyRule[] {
    const rows = this.db
      .prepare(`SELECT * FROM safety_rules ORDER BY created_at DESC`)
      .all() as Row[];
    return rows.map((r) => this.mapRule(r));
  }

  upsertSafetyRule(input: {
    jid: string;
    displayName: string;
    ruleType: SafetyRuleType;
  }): SafetyRule {
    const id = `rule_${crypto.randomUUID()}`;
    const now = this.nowIso();
    this.db
      .prepare(
        `INSERT INTO safety_rules (id, jid, display_name, rule_type, created_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(jid) DO UPDATE SET
           display_name = excluded.display_name,
           rule_type = excluded.rule_type`,
      )
      .run(id, input.jid, input.displayName, input.ruleType, now);

    const row = this.db
      .prepare(`SELECT * FROM safety_rules WHERE jid = ?`)
      .get(input.jid) as Row;
    return this.mapRule(row);
  }

  deleteSafetyRule(id: string): boolean {
    const res = this.db.prepare(`DELETE FROM safety_rules WHERE id = ?`).run(id);
    return res.changes > 0;
  }

  /* -------------------- App Settings -------------------- */

  private getSettingJson<T>(key: string): T {
    const row = this.db
      .prepare(`SELECT value_json FROM app_settings WHERE key = ?`)
      .get(key) as Row | undefined;
    if (!row) {
      throw new Error(`Missing setting key: ${key}`);
    }
    return JSON.parse(str(row.value_json)) as T;
  }

  private setSettingJson<T>(key: string, value: T): T {
    const now = this.nowIso();
    this.db
      .prepare(
        `INSERT INTO app_settings (key, value_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET
           value_json = excluded.value_json,
           updated_at = excluded.updated_at`,
      )
      .run(key, JSON.stringify(value), now);
    return value;
  }

  getBusyMode(): BusyModeSettings {
    return this.getSettingJson<BusyModeSettings>('busy_mode');
  }

  updateBusyMode(patch: Partial<BusyModeSettings>): BusyModeSettings {
    const current = this.getBusyMode();
    const next: BusyModeSettings = {
      enabled: patch.enabled ?? current.enabled,
      reason: patch.reason !== undefined ? patch.reason : current.reason,
      draftAndApprove: patch.draftAndApprove ?? current.draftAndApprove,
      cooldownMinutes:
        patch.cooldownMinutes !== undefined
          ? Math.max(0, Math.min(1440, patch.cooldownMinutes))
          : current.cooldownMinutes,
    };
    return this.setSettingJson('busy_mode', next);
  }

  getGuardrails(): GuardrailSettings {
    return this.getSettingJson<GuardrailSettings>('guardrails');
  }

  updateGuardrails(patch: Partial<GuardrailSettings>): GuardrailSettings {
    const current = this.getGuardrails();
    const minDelayMs =
      patch.minDelayMs !== undefined
        ? Math.max(0, Math.min(30000, patch.minDelayMs))
        : current.minDelayMs;
    const rawMax =
      patch.maxDelayMs !== undefined
        ? Math.max(0, Math.min(60000, patch.maxDelayMs))
        : current.maxDelayMs;

    const next: GuardrailSettings = {
      maxMessagesPerMinute:
        patch.maxMessagesPerMinute !== undefined
          ? Math.max(1, Math.min(120, patch.maxMessagesPerMinute))
          : current.maxMessagesPerMinute,
      minDelayMs,
      maxDelayMs: Math.max(rawMax, minDelayMs),
      listMode: patch.listMode ?? current.listMode,
      allowGroupAutoReply: patch.allowGroupAutoReply ?? current.allowGroupAutoReply,
    };
    return this.setSettingJson('guardrails', next);
  }

  /* -------------------- Assistant History -------------------- */

  appendAssistantTurn(input: {
    role: 'user' | 'assistant';
    content: string;
    toolCalls?: ToolCallTrace[];
  }): AssistantTurn {
    const id = `turn_${crypto.randomUUID()}`;
    const now = this.nowIso();
    this.db
      .prepare(
        `INSERT INTO assistant_turns (id, role, content, tool_calls_json, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(id, input.role, input.content, JSON.stringify(input.toolCalls ?? []), now);

    return {
      id,
      role: input.role,
      content: input.content,
      toolCalls: input.toolCalls ?? [],
      createdAt: now,
    };
  }

  getAssistantHistory(limit = 50): AssistantTurn[] {
    const safeLimit = Math.max(1, Math.min(limit, 200));
    const rows = this.db
      .prepare(`SELECT * FROM assistant_turns ORDER BY created_at DESC LIMIT ?`)
      .all(safeLimit) as Row[];

    return rows.reverse().map((row) => ({
      id: str(row.id),
      role: str(row.role) as 'user' | 'assistant',
      content: str(row.content),
      toolCalls: row.tool_calls_json
        ? (JSON.parse(str(row.tool_calls_json)) as ToolCallTrace[])
        : [],
      createdAt: str(row.created_at),
    }));
  }

  clearAssistantHistory(): void {
    this.db.prepare(`DELETE FROM assistant_turns`).run();
  }

  /* -------------------- Outbound Rate Limit Log -------------------- */

  recordOutboundSend(chatJid: string, source: SendSource, delayMs: number): void {
    this.db
      .prepare(
        `INSERT INTO outbound_rate_log (chat_jid, source, delay_ms, sent_at)
         VALUES (?, ?, ?, ?)`,
      )
      .run(chatJid, source, delayMs, this.nowIso());
  }

  getRateLimitStatus(): RateLimitStatus {
    const guardrails = this.getGuardrails();
    const now = Date.now();
    const cutoffIso = new Date(now - 60_000).toISOString();

    const rows = this.db
      .prepare(
        `SELECT sent_at FROM outbound_rate_log
         WHERE sent_at >= ?
         ORDER BY sent_at ASC`,
      )
      .all(cutoffIso) as Row[];

    const sentLastMinute = rows.length;
    const oldest = rows[0] ? Date.parse(str(rows[0].sent_at)) : null;
    const windowResetInMs =
      oldest != null ? Math.max(0, oldest + 60_000 - now) : 0;

    return {
      sentLastMinute,
      maxPerMinute: guardrails.maxMessagesPerMinute,
      remaining: Math.max(0, guardrails.maxMessagesPerMinute - sentLastMinute),
      windowResetInMs,
    };
  }

  /* -------------------- Expo Push Tokens -------------------- */

  savePushToken(input: { token: string; platform: string; deviceName?: string }): void {
    this.db
      .prepare(
        `INSERT INTO push_tokens (token, platform, device_name, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(token) DO UPDATE SET
           platform = excluded.platform,
           device_name = excluded.device_name,
           updated_at = excluded.updated_at`,
      )
      .run(input.token, input.platform, input.deviceName ?? null, this.nowIso());
  }

  listPushTokens(): string[] {
    const rows = this.db.prepare(`SELECT token FROM push_tokens`).all() as Row[];
    return rows.map((r) => str(r.token));
  }
}
