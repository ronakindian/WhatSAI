import { Router } from 'express';
import { z } from 'zod';
import type { WhatSAIRepository } from '../db/repository.js';
import { GuardrailError, GuardrailService } from '../whatsapp/guardrails.js';
import type { IWhatsAppClient } from '../whatsapp/types.js';

const sendBodySchema = z.object({
  contact: z.string().min(1),
  text: z.string().min(1).max(4000),
});

export function createChatsRouter(deps: {
  repo: WhatSAIRepository;
  guardrails: GuardrailService;
  client: IWhatsAppClient;
}): Router {
  const router = Router();

  router.get('/chats', (req, res) => {
    const query = typeof req.query.query === 'string' ? req.query.query : '';
    const limit = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 30;
    const chats = deps.repo.searchChats(query, Number.isFinite(limit) ? limit : 30);
    res.json({ chats });
  });

  router.get('/chats/:jid/messages', (req, res) => {
    const jid = decodeURIComponent(req.params.jid);
    const limit = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 30;
    const chat = deps.repo.getChat(jid);
    const messages = deps.repo.getRecentMessages(jid, Number.isFinite(limit) ? limit : 30);
    res.json({ chat, messages });
  });

  router.post('/messages/send', async (req, res, next) => {
    try {
      const parsed = sendBodySchema.parse(req.body);
      const chat = deps.repo.resolveContact(parsed.contact);
      const targetJid = chat?.jid ?? parsed.contact;
      const result = await deps.guardrails.sendWithGuardrails(deps.client, {
        chatJid: targetJid,
        text: parsed.text,
        source: 'manual',
      });
      res.json(result);
    } catch (err) {
      if (err instanceof GuardrailError) {
        const status = err.code === 'RATE_LIMITED' ? 429 : 400;
        res.status(status).json({ error: err.message, code: err.code });
        return;
      }
      next(err);
    }
  });

  return router;
}
