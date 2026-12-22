import { Router } from 'express';
import { z } from 'zod';
import type { WhatSAIAgent } from '../ai/agent.js';
import type { WhatSAIRepository } from '../db/repository.js';

const chatBodySchema = z.object({
  message: z.string().min(1).max(4000),
});

const voiceBodySchema = z.object({
  audioBase64: z.string().min(16).max(12_000_000),
  mimeType: z
    .string()
    .regex(/^audio\/[a-z0-9.+-]+$/i, 'Invalid audio MIME type')
    .default('audio/m4a'),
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

  router.post('/assistant/voice', async (req, res, next) => {
    try {
      const { audioBase64, mimeType } = voiceBodySchema.parse(req.body);
      if (!deps.agent.isGeminiConfigured()) {
        res.status(400).json({
          error: 'GEMINI_API_KEY is required for voice commands.',
          code: 'GEMINI_NOT_CONFIGURED',
        });
        return;
      }

      const transcript = await deps.agent.transcribeAudio(audioBase64, mimeType);
      if (!transcript) {
        res.status(400).json({
          error: 'Could not hear any speech. Please try recording again.',
          code: 'EMPTY_TRANSCRIPT',
        });
        return;
      }

      const chatResult = await deps.agent.chat(transcript);
      res.json({ transcript, ...chatResult });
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
