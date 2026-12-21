import { Router } from 'express';
import type { WhatSAIRepository } from '../db/repository.js';
import type { IWhatsAppClient } from '../whatsapp/types.js';

export function createHealthRouter(deps: {
  repo: WhatSAIRepository;
  client: IWhatsAppClient;
  version: string;
  geminiConfigured: boolean;
  authRequired: boolean;
  startedAtMs: number;
}): Router {
  const router = Router();

  router.get('/health', (_req, res) => {
    const waStatus = deps.client.getStatus();
    res.json({
      ok: true,
      serverTime: new Date().toISOString(),
      uptimeSeconds: Math.floor((Date.now() - deps.startedAtMs) / 1000),
      version: deps.version,
      whatsappState: waStatus.state,
      mockMode: waStatus.mockMode,
      geminiConfigured: deps.geminiConfigured,
      authRequired: deps.authRequired,
      pendingApprovals: deps.repo.countPendingApprovals(),
      pendingScheduled: deps.repo.countPendingScheduled(),
    });
  });

  router.get('/pairing/status', (_req, res) => {
    res.json(deps.client.getStatus());
  });

  router.post('/pairing/reconnect', async (_req, res, next) => {
    try {
      const status = await deps.client.reconnect();
      res.json({ ok: true, status });
    } catch (err) {
      next(err);
    }
  });

  router.post('/pairing/logout', async (_req, res, next) => {
    try {
      const status = await deps.client.logout();
      res.json({ ok: true, status });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
