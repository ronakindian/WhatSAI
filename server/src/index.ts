import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { ZodError } from 'zod';
import { WhatSAIAgent } from './ai/agent.js';
import { PushNotificationService } from './ai/notifications.js';
import { loadConfig, type AppConfig } from './config.js';
import { openDatabase } from './db/database.js';
import { WhatSAIRepository } from './db/repository.js';
import { createAuthMiddleware } from './middleware/auth.js';
import { createSocketServer, type WhatSAIRealtimeServer } from './realtime/socket.js';
import { createApprovalsRouter } from './routes/approvals.js';
import { createAssistantRouter } from './routes/assistant.js';
import { createChatsRouter } from './routes/chats.js';
import { createHealthRouter } from './routes/health.js';
import { createScheduledRouter } from './routes/scheduled.js';
import { createSettingsRouter } from './routes/settings.js';
import { MessageScheduler } from './scheduler/cron.js';
import { BaileysWhatsAppClient } from './whatsapp/baileys.js';
import { GuardrailService } from './whatsapp/guardrails.js';
import { MockWhatsAppClient } from './whatsapp/mockClient.js';
import type { IWhatsAppClient, WhatsAppClientEvents } from './whatsapp/types.js';

export interface WhatSAIServerInstance {
  app: express.Express;
  httpServer: http.Server;
  io: WhatSAIRealtimeServer;
  repo: WhatSAIRepository;
  guardrails: GuardrailService;
  client: IWhatsAppClient;
  agent: WhatSAIAgent;
  scheduler: MessageScheduler;
  config: AppConfig;
  close: () => Promise<void>;
}

export async function createWhatSAIServer(
  configOverrides: Partial<NodeJS.ProcessEnv> = {},
): Promise<WhatSAIServerInstance> {
  const config = loadConfig(configOverrides);
  const startedAtMs = Date.now();
  const db = openDatabase(config.sqliteDbPath);
  const repo = new WhatSAIRepository(db, config.defaults);
  const notifications = new PushNotificationService(repo, config.expoAccessToken);

  const app = express();
  app.use(cors({ origin: config.corsOrigins }));
  app.use('/api/assistant/voice', express.json({ limit: '12mb' }));
  app.use(express.json({ limit: '1mb' }));

  const httpServer = http.createServer(app);
  const io = createSocketServer(httpServer, {
    corsOrigins: config.corsOrigins,
    apiAuthToken: config.apiAuthToken,
  });

  const emitSettings = () => {
    io.emit('settings:updated', {
      busyMode: repo.getBusyMode(),
      guardrails: repo.getGuardrails(),
      safetyRules: repo.listSafetyRules(),
    });
  };

  const guardrails = new GuardrailService(repo, (rate) => {
    io.emit('rate:updated', rate);
  });

  let client!: IWhatsAppClient;
  let agent!: WhatSAIAgent;

  const events: WhatsAppClientEvents = {
    onStatus: (status) => {
      io.emit('connection:status', status);
    },
    onQr: (qr, updatedAt) => {
      io.emit('connection:qr', { qr, updatedAt });
    },
    onMessageIndexed: (message) => {
      io.emit('message:new', message);
    },
    onIncomingMessage: ({ message, isGroup, contactName }) => {
      void (async () => {
        const busy = repo.getBusyMode();
        if (!busy.enabled) return;

        const decision = guardrails.canAutoReply(message.chatJid, isGroup);
        if (!decision.allowed) {
          if (config.logLevel === 'debug') {
            console.log(`[busy-mode] Skipped ${message.chatJid}: ${decision.reason}`);
          }
          return;
        }

        const draftText = await agent.draftBusyReply({
          chatJid: message.chatJid,
          contactName,
          incomingText: message.body,
          busyReason: busy.reason,
        });

        if (busy.draftAndApprove) {
          const approval = repo.createApproval({
            chatJid: message.chatJid,
            contactName,
            incomingMessageId: message.id,
            incomingText: message.body,
            draftText,
            busyReason: busy.reason,
          });
          io.emit('approval:created', approval);
          await notifications.sendApprovalDraftNotification(approval);
          return;
        }

        try {
          await guardrails.sendWithGuardrails(client, {
            chatJid: message.chatJid,
            text: draftText,
            source: 'auto_reply',
            isAutoReply: true,
          });
        } catch (err) {
          console.warn('[busy-mode] Auto-reply blocked:', err instanceof Error ? err.message : err);
        }
      })();
    },
  };

  client = config.whatsappMock
    ? new MockWhatsAppClient(repo, events)
    : new BaileysWhatsAppClient(config.authStateDir, repo, events, config.logLevel);

  agent = new WhatSAIAgent(config.geminiApiKey, config.geminiModel, {
    repo,
    guardrails,
    client,
    onScheduledUpdated: (job) => io.emit('scheduled:updated', job),
    onBusyUpdated: () => emitSettings(),
  });

  const scheduler = new MessageScheduler(
    repo,
    guardrails,
    client,
    config.schedulerCron,
    (job) => io.emit('scheduled:updated', job),
  );

  // Send immediate live state to newly connected mobile clients
  io.on('connection', (socket) => {
    const status = client.getStatus();
    socket.emit('connection:status', status);
    socket.emit('connection:qr', { qr: status.qr, updatedAt: status.qrUpdatedAt });
    socket.emit('rate:updated', repo.getRateLimitStatus());
  });

  app.use('/api', createAuthMiddleware(config.apiAuthToken));
  app.use(
    '/api',
    createHealthRouter({
      repo,
      client,
      version: config.version,
      geminiConfigured: agent.isGeminiConfigured(),
      authRequired: config.apiAuthToken.length > 0,
      startedAtMs,
    }),
  );
  app.use('/api', createChatsRouter({ repo, guardrails, client }));
  app.use('/api', createAssistantRouter({ repo, agent }));
  app.use(
    '/api',
    createScheduledRouter({
      repo,
      onUpdated: (job) => io.emit('scheduled:updated', job),
    }),
  );
  app.use(
    '/api',
    createApprovalsRouter({
      repo,
      guardrails,
      client,
      onUpdated: (approval) => io.emit('approval:updated', approval),
    }),
  );
  app.use('/api', createSettingsRouter({ repo, onSettingsUpdated: emitSettings }));

  app.use((_req, res) => {
    res.status(404).json({ error: 'Endpoint not found.', code: 'NOT_FOUND' });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ZodError) {
      res.status(400).json({
        error: 'Validation error',
        code: 'VALIDATION_ERROR',
        details: err.issues,
      });
      return;
    }
    const message = err instanceof Error ? err.message : 'Internal server error';
    console.error('[server error]', message);
    res.status(500).json({ error: message, code: 'INTERNAL_ERROR' });
  });

  if (config.whatsappAutoStart) {
    await client.start();
  }
  scheduler.start();

  const close = async () => {
    scheduler.stop();
    await client.stop();
    await new Promise<void>((resolve) => io.close(() => resolve()));
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    db.close();
  };

  return {
    app,
    httpServer,
    io,
    repo,
    guardrails,
    client,
    agent,
    scheduler,
    config,
    close,
  };
}

const isEntrypoint =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntrypoint) {
  createWhatSAIServer()
    .then((server) => {
      server.httpServer.listen(server.config.port, server.config.host, () => {
        console.log(
          `WhatSAI server listening on http://${server.config.host}:${server.config.port} ` +
            `(mock=${server.config.whatsappMock}, gemini=${server.agent.isGeminiConfigured()}, auth=${Boolean(server.config.apiAuthToken)})`,
        );
      });

      const shutdown = async () => {
        console.log('\nShutting down WhatSAI server...');
        await server.close();
        process.exit(0);
      };

      process.on('SIGINT', () => void shutdown());
      process.on('SIGTERM', () => void shutdown());
    })
    .catch((err) => {
      console.error('Failed to start WhatSAI server:', err);
      process.exit(1);
    });
}
