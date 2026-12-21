import { Router } from 'express';
import { z } from 'zod';
import type { ApprovalStatus, PendingApproval } from '../contracts/api.js';
import type { WhatSAIRepository } from '../db/repository.js';
import { GuardrailError, GuardrailService } from '../whatsapp/guardrails.js';
import type { IWhatsAppClient } from '../whatsapp/types.js';

const statusEnum = z.enum(['pending', 'approved', 'rejected', 'expired']);

const approveSchema = z.object({
  text: z.string().min(1).max(4000).optional(),
});

export function createApprovalsRouter(deps: {
  repo: WhatSAIRepository;
  guardrails: GuardrailService;
  client: IWhatsAppClient;
  onUpdated: (approval: PendingApproval) => void;
}): Router {
  const router = Router();

  router.get('/approvals', (req, res) => {
    const rawStatus = typeof req.query.status === 'string' ? req.query.status : undefined;
    const status = rawStatus ? (statusEnum.parse(rawStatus) as ApprovalStatus) : undefined;
    res.json({ approvals: deps.repo.listApprovals(status) });
  });

  router.post('/approvals/:id/approve', async (req, res, next) => {
    try {
      const existing = deps.repo.getApproval(req.params.id);
      if (!existing) {
        res.status(404).json({ error: 'Draft approval not found.', code: 'NOT_FOUND' });
        return;
      }
      if (existing.status !== 'pending') {
        res.status(409).json({
          error: `Draft already resolved (${existing.status}).`,
          code: 'INVALID_STATE',
        });
        return;
      }

      const parsed = approveSchema.parse(req.body ?? {});
      const finalText = parsed.text?.trim() || existing.draftText;

      const sendResult = await deps.guardrails.sendWithGuardrails(deps.client, {
        chatJid: existing.chatJid,
        text: finalText,
        source: 'approval',
        isAutoReply: true,
      });

      const approval = deps.repo.resolveApproval(existing.id, 'approved', finalText)!;
      deps.onUpdated(approval);
      res.json({ approval, sendResult });
    } catch (err) {
      if (err instanceof GuardrailError) {
        const status = err.code === 'RATE_LIMITED' ? 429 : 400;
        res.status(status).json({ error: err.message, code: err.code });
        return;
      }
      next(err);
    }
  });

  router.post('/approvals/:id/reject', (req, res) => {
    const existing = deps.repo.getApproval(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Draft approval not found.', code: 'NOT_FOUND' });
      return;
    }
    if (existing.status !== 'pending') {
      res.status(409).json({
        error: `Draft already resolved (${existing.status}).`,
        code: 'INVALID_STATE',
      });
      return;
    }

    const approval = deps.repo.resolveApproval(existing.id, 'rejected')!;
    deps.onUpdated(approval);
    res.json({ approval });
  });

  return router;
}
