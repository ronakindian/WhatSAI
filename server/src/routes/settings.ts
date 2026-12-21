import { Router } from 'express';
import { z } from 'zod';
import type { WhatSAIRepository } from '../db/repository.js';
import { normalizeJid } from '../whatsapp/guardrails.js';

const busyUpdateSchema = z.object({
  enabled: z.boolean().optional(),
  reason: z.string().max(500).optional(),
  draftAndApprove: z.boolean().optional(),
  cooldownMinutes: z.number().int().min(0).max(1440).optional(),
});

const guardrailsUpdateSchema = z.object({
  maxMessagesPerMinute: z.number().int().min(1).max(120).optional(),
  minDelayMs: z.number().int().min(0).max(30000).optional(),
  maxDelayMs: z.number().int().min(0).max(60000).optional(),
  listMode: z.enum(['off', 'whitelist', 'blacklist']).optional(),
  allowGroupAutoReply: z.boolean().optional(),
});

const createRuleSchema = z.object({
  jid: z.string().min(3),
  displayName: z.string().min(1).max(120),
  ruleType: z.enum(['whitelist', 'blacklist']),
});

const pushTokenSchema = z.object({
  token: z.string().min(5).max(300),
  platform: z.string().min(1).max(40),
  deviceName: z.string().max(120).optional(),
});

export function createSettingsRouter(deps: {
  repo: WhatSAIRepository;
  onSettingsUpdated: () => void;
}): Router {
  const router = Router();

  router.get('/settings', (_req, res) => {
    res.json({
      busyMode: deps.repo.getBusyMode(),
      guardrails: deps.repo.getGuardrails(),
      safetyRules: deps.repo.listSafetyRules(),
      rateLimitStatus: deps.repo.getRateLimitStatus(),
    });
  });

  router.put('/settings/busy', (req, res, next) => {
    try {
      const patch = busyUpdateSchema.parse(req.body);
      const busyMode = deps.repo.updateBusyMode(patch);
      deps.onSettingsUpdated();
      res.json({ busyMode });
    } catch (err) {
      next(err);
    }
  });

  router.put('/settings/guardrails', (req, res, next) => {
    try {
      const patch = guardrailsUpdateSchema.parse(req.body);
      const guardrails = deps.repo.updateGuardrails(patch);
      deps.onSettingsUpdated();
      res.json({ guardrails });
    } catch (err) {
      next(err);
    }
  });

  router.post('/settings/rules', (req, res, next) => {
    try {
      const parsed = createRuleSchema.parse(req.body);
      const rule = deps.repo.upsertSafetyRule({
        jid: normalizeJid(parsed.jid),
        displayName: parsed.displayName.trim(),
        ruleType: parsed.ruleType,
      });
      deps.onSettingsUpdated();
      res.status(201).json({ rule });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/settings/rules/:id', (req, res) => {
    const deleted = deps.repo.deleteSafetyRule(req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'Safety rule not found.', code: 'NOT_FOUND' });
      return;
    }
    deps.onSettingsUpdated();
    res.json({ ok: true });
  });

  router.post('/devices/push-token', (req, res, next) => {
    try {
      const parsed = pushTokenSchema.parse(req.body);
      deps.repo.savePushToken(parsed);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
