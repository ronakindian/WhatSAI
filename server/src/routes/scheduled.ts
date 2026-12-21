import { Router } from 'express';
import { z } from 'zod';
import type { ScheduledMessage, ScheduledStatus } from '../contracts/api.js';
import type { WhatSAIRepository } from '../db/repository.js';

const statusEnum = z.enum(['pending', 'processing', 'sent', 'failed', 'cancelled']);

const createScheduledSchema = z.object({
  contact: z.string().min(1),
  text: z.string().min(1).max(4000),
  scheduledFor: z.string().refine((v) => !Number.isNaN(Date.parse(v)), {
    message: 'scheduledFor must be a valid ISO-8601 timestamp.',
  }),
});

const updateScheduledSchema = z.object({
  contact: z.string().min(1).optional(),
  text: z.string().min(1).max(4000).optional(),
  scheduledFor: z
    .string()
    .refine((v) => !Number.isNaN(Date.parse(v)), {
      message: 'scheduledFor must be a valid ISO-8601 timestamp.',
    })
    .optional(),
});

export function createScheduledRouter(deps: {
  repo: WhatSAIRepository;
  onUpdated: (job: ScheduledMessage) => void;
}): Router {
  const router = Router();

  router.get('/scheduled', (req, res) => {
    const rawStatus = typeof req.query.status === 'string' ? req.query.status : undefined;
    const status = rawStatus ? (statusEnum.parse(rawStatus) as ScheduledStatus) : undefined;
    const jobs = deps.repo.listScheduledMessages(status);
    res.json({ jobs });
  });

  router.post('/scheduled', (req, res, next) => {
    try {
      const parsed = createScheduledSchema.parse(req.body);
      const chat = deps.repo.resolveContact(parsed.contact);
      const job = deps.repo.createScheduledMessage({
        contactQuery: parsed.contact,
        chatJid: chat?.jid ?? null,
        body: parsed.text,
        scheduledFor: parsed.scheduledFor,
      });
      deps.onUpdated(job);
      res.status(201).json({ job });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/scheduled/:id', (req, res, next) => {
    try {
      const existing = deps.repo.getScheduledMessage(req.params.id);
      if (!existing) {
        res.status(404).json({ error: 'Scheduled message not found.', code: 'NOT_FOUND' });
        return;
      }
      if (existing.status !== 'pending') {
        res.status(409).json({
          error: `Only pending jobs can be edited (current: ${existing.status}).`,
          code: 'INVALID_STATE',
        });
        return;
      }
      const parsed = updateScheduledSchema.parse(req.body);
      const chat = parsed.contact ? deps.repo.resolveContact(parsed.contact) : null;
      const updated = deps.repo.updateScheduledMessage(existing.id, {
        contactQuery: parsed.contact,
        chatJid: parsed.contact ? chat?.jid ?? null : undefined,
        body: parsed.text,
        scheduledFor: parsed.scheduledFor,
      });
      if (updated) deps.onUpdated(updated);
      res.json({ job: updated });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/scheduled/:id', (req, res) => {
    const existing = deps.repo.getScheduledMessage(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Scheduled message not found.', code: 'NOT_FOUND' });
      return;
    }
    const updated = deps.repo.updateScheduledMessage(existing.id, { status: 'cancelled' });
    if (updated) deps.onUpdated(updated);
    res.json({ job: updated });
  });

  return router;
}
