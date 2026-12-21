import type {
  RateLimitStatus,
  SendMessageResult,
  SendSource,
} from '../contracts/api.js';
import type { WhatSAIRepository } from '../db/repository.js';
import type { IWhatsAppClient } from './types.js';

export class GuardrailError extends Error {
  constructor(
    message: string,
    public readonly code:
      | 'RATE_LIMITED'
      | 'CONTACT_BLOCKED'
      | 'NOT_WHITELISTED'
      | 'GROUP_BLOCKED'
      | 'BROADCAST_IGNORED'
      | 'BUSY_COOLDOWN'
      | 'WA_NOT_CONNECTED',
  ) {
    super(message);
    this.name = 'GuardrailError';
  }
}

export interface AutoReplyDecision {
  allowed: boolean;
  reason?: string;
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function pickRandomDelayMs(minDelayMs: number, maxDelayMs: number): number {
  const low = Math.max(0, Math.floor(minDelayMs));
  const high = Math.max(low, Math.floor(maxDelayMs));
  if (low === high) return low;
  return low + Math.floor(Math.random() * (high - low + 1));
}

export function normalizeJid(input: string): string {
  const trimmed = input.trim();
  if (trimmed.includes('@')) return trimmed;
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return trimmed;
  return `${digits}@s.whatsapp.net`;
}

export class GuardrailService {
  constructor(
    private readonly repo: WhatSAIRepository,
    private readonly onRateUpdated?: (status: RateLimitStatus) => void,
    private readonly sleepFn: (ms: number) => Promise<void> = sleep,
  ) {}

  private checkListRules(jid: string, forAutoReply: boolean): AutoReplyDecision {
    const guardrails = this.repo.getGuardrails();
    if (guardrails.listMode === 'off') {
      return { allowed: true };
    }

    const rules = this.repo.listSafetyRules();
    const normalized = normalizeJid(jid);
    const match = rules.find((r) => normalizeJid(r.jid) === normalized);

    if (guardrails.listMode === 'whitelist') {
      if (match?.ruleType === 'whitelist') {
        return { allowed: true };
      }
      return {
        allowed: false,
        reason: forAutoReply
          ? 'Contact is not in the whitelist.'
          : `Sending blocked by whitelist mode (${jid} is not whitelisted).`,
      };
    }

    // blacklist mode
    if (match?.ruleType === 'blacklist') {
      return {
        allowed: false,
        reason: forAutoReply
          ? 'Contact is blacklisted.'
          : `Sending blocked by blacklist rule (${jid}).`,
      };
    }

    return { allowed: true };
  }

  canAutoReply(jid: string, isGroup: boolean): AutoReplyDecision {
    if (jid === 'status@broadcast' || jid.endsWith('@newsletter')) {
      return { allowed: false, reason: 'Broadcast/newsletter chats never receive auto-replies.' };
    }

    const guardrails = this.repo.getGuardrails();
    if ((isGroup || jid.endsWith('@g.us')) && !guardrails.allowGroupAutoReply) {
      return { allowed: false, reason: 'Auto-replies in group chats are disabled by default.' };
    }

    const listCheck = this.checkListRules(jid, true);
    if (!listCheck.allowed) return listCheck;

    const busy = this.repo.getBusyMode();
    if (busy.cooldownMinutes > 0) {
      const lastAutoReply = this.repo.getLastAutoReplyAt(jid);
      if (lastAutoReply) {
        const elapsedMs = Date.now() - Date.parse(lastAutoReply);
        if (elapsedMs < busy.cooldownMinutes * 60_000) {
          return {
            allowed: false,
            reason: `Cooldown active (${busy.cooldownMinutes}m per contact).`,
          };
        }
      }
    }

    return { allowed: true };
  }

  async sendWithGuardrails(
    client: IWhatsAppClient,
    params: {
      chatJid: string;
      text: string;
      source: SendSource;
      isAutoReply?: boolean;
      overrideDelayMs?: number;
    },
  ): Promise<SendMessageResult> {
    const jid = normalizeJid(params.chatJid);
    const body = params.text.trim();
    if (!body) {
      throw new Error('Message text cannot be empty.');
    }

    const status = client.getStatus();
    if (status.state !== 'connected') {
      throw new GuardrailError(
        `WhatsApp is not connected (state: ${status.state}). Pair your device first.`,
        'WA_NOT_CONNECTED',
      );
    }

    if (jid === 'status@broadcast' || jid.endsWith('@newsletter')) {
      throw new GuardrailError('Cannot send to broadcast or newsletter channels.', 'BROADCAST_IGNORED');
    }

    const guardrails = this.repo.getGuardrails();
    if (params.isAutoReply && jid.endsWith('@g.us') && !guardrails.allowGroupAutoReply) {
      throw new GuardrailError('Group auto-replies are blocked by safety settings.', 'GROUP_BLOCKED');
    }

    const listCheck = this.checkListRules(jid, Boolean(params.isAutoReply));
    if (!listCheck.allowed) {
      throw new GuardrailError(
        listCheck.reason ?? 'Blocked by contact safety rules.',
        guardrails.listMode === 'whitelist' ? 'NOT_WHITELISTED' : 'CONTACT_BLOCKED',
      );
    }

    const rate = this.repo.getRateLimitStatus();
    if (rate.remaining <= 0) {
      const waitSec = Math.ceil(rate.windowResetInMs / 1000);
      throw new GuardrailError(
        `Rate limit reached (${rate.maxPerMinute}/min). Retry in ${waitSec}s.`,
        'RATE_LIMITED',
      );
    }

    const delayMs =
      params.overrideDelayMs ?? pickRandomDelayMs(guardrails.minDelayMs, guardrails.maxDelayMs);

    // Human-like typing indicator simulation
    let typingSimulated = false;
    try {
      await client.setPresence(jid, 'composing');
      typingSimulated = true;
      await this.sleepFn(delayMs);
      await client.setPresence(jid, 'paused');
    } catch {
      // Presence failure should not prevent sending when otherwise allowed
    }

    const rawResult = await client.sendText(jid, body);

    this.repo.recordOutboundSend(jid, params.source, delayMs);
    this.repo.insertMessage({
      id: rawResult.messageId,
      chatJid: jid,
      senderJid: status.jid ?? 'me@s.whatsapp.net',
      senderName: status.displayName ?? 'Me',
      fromMe: true,
      body,
      messageType: 'text',
      isAutoReply: Boolean(params.isAutoReply),
      timestamp: new Date().toISOString(),
    });

    const updatedRate = this.repo.getRateLimitStatus();
    this.onRateUpdated?.(updatedRate);

    return {
      ok: true,
      chatJid: jid,
      messageId: rawResult.messageId,
      delayMs,
      guardrail: {
        rateLimitRemaining: updatedRate.remaining,
        typingSimulated,
        source: params.source,
      },
    };
  }
}
