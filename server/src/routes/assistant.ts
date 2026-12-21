import { Router } from 'express';
import { z } from 'zod';
import type { WhatSAIAgent } from '../ai/agent.js';
import type { WhatSAIRepository } from '../db/repository.js';

const chatBodySchema = z.object({
  message: z.string().min(1).max(4000),
});

export function createAssistantRouter(deps: {
  repo: WhatSAIRepository;
  agent: WhatSAIAgent;
}): Router {
  const router = Router();

  router.post('/assistant/chat', async (req, res, next) => {
    try {
      const { message } = chatBodySchema.parse(req.body);
      const result = await deps.agent.chat(message);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/assistant/history', (req, res) => {
    const limit = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 50;
    const turns = deps.repo.getAssistantHistory(Number.isFinite(limit) ? limit : 50);
    res.json({ turns });
  });

  router.delete('/assistant/history', (_req, res) => {
    deps.repo.clearAssistantHistory();
    res.json({ ok: true });
  });

  return router;
}
