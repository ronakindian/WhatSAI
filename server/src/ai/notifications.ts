import type { PendingApproval } from '../contracts/api.js';
import type { WhatSAIRepository } from '../db/repository.js';

interface ExpoPushMessage {
  to: string;
  sound: 'default';
  title: string;
  body: string;
  data: Record<string, unknown>;
}

export class PushNotificationService {
  constructor(
    private readonly repo: WhatSAIRepository,
    private readonly expoAccessToken = '',
  ) {}

  async sendApprovalDraftNotification(approval: PendingApproval): Promise<number> {
    const tokens = this.repo
      .listPushTokens()
      .filter((t) => t.startsWith('ExponentPushToken[') || t.startsWith('ExpoPushToken['));

    if (tokens.length === 0) return 0;

    const messages: ExpoPushMessage[] = tokens.map((to) => ({
      to,
      sound: 'default',
      title: `Draft reply for ${approval.contactName}`,
      body: approval.draftText.slice(0, 140),
      data: {
        type: 'approval_draft',
        approvalId: approval.id,
        chatJid: approval.chatJid,
      },
    }));

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (this.expoAccessToken) {
      headers.Authorization = `Bearer ${this.expoAccessToken}`;
    }

    try {
      const response = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers,
        body: JSON.stringify(messages),
      });
      return response.ok ? messages.length : 0;
    } catch {
      return 0;
    }
  }
}
