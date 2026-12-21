import cron, { type ScheduledTask } from 'node-cron';
import type { ScheduledMessage } from '../contracts/api.js';
import type { WhatSAIRepository } from '../db/repository.js';
import { GuardrailService } from '../whatsapp/guardrails.js';
import type { IWhatsAppClient } from '../whatsapp/types.js';

export class MessageScheduler {
  private task: ScheduledTask | null = null;
  private runningTick = false;

  constructor(
    private readonly repo: WhatSAIRepository,
    private readonly guardrails: GuardrailService,
    private readonly client: IWhatsAppClient,
    private readonly cronExpr: string,
    private readonly onUpdated?: (job: ScheduledMessage) => void,
  ) {}

  start(): void {
    if (this.task) return;
    if (!cron.validate(this.cronExpr)) {
      throw new Error(`Invalid SCHEDULER_CRON expression: ${this.cronExpr}`);
    }
    this.task = cron.schedule(this.cronExpr, () => {
      void this.processDueJobs();
    });
  }

  stop(): void {
    if (!this.task) return;
    this.task.stop();
    this.task.destroy();
    this.task = null;
  }

  async processDueJobs(nowIso = new Date().toISOString()): Promise<ScheduledMessage[]> {
    if (this.runningTick) return [];
    this.runningTick = true;
    const processed: ScheduledMessage[] = [];

    try {
      const dueJobs = this.repo.listDueScheduledMessages(nowIso);
      for (const job of dueJobs) {
        const processing = this.repo.updateScheduledMessage(job.id, {
          status: 'processing',
          error: null,
        });
        if (processing) this.onUpdated?.(processing);

        try {
          const resolvedChat = job.chatJid
            ? this.repo.getChat(job.chatJid)
            : this.repo.resolveContact(job.contactQuery);
          const targetJid = resolvedChat?.jid ?? job.chatJid ?? job.contactQuery;

          await this.guardrails.sendWithGuardrails(this.client, {
            chatJid: targetJid,
            text: job.body,
            source: 'scheduled',
          });

          const sent = this.repo.updateScheduledMessage(job.id, {
            chatJid: targetJid,
            status: 'sent',
            error: null,
            sentAt: new Date().toISOString(),
          });
          if (sent) {
            processed.push(sent);
            this.onUpdated?.(sent);
          }
        } catch (err) {
          const errorMessage = err instanceof Error ? err.message : String(err);
          const failed = this.repo.updateScheduledMessage(job.id, {
            status: 'failed',
            error: errorMessage,
          });
          if (failed) {
            processed.push(failed);
            this.onUpdated?.(failed);
          }
        }
      }
    } finally {
      this.runningTick = false;
    }

    return processed;
  }
}
