import dotenv from 'dotenv';
import path from 'node:path';
import { z } from 'zod';

dotenv.config();

const booleanString = (fallback: boolean) =>
  z
    .string()
    .optional()
    .transform((v) => {
      if (v === undefined || v === '') return fallback;
      return ['1', 'true', 'yes', 'on'].includes(v.toLowerCase());
    });

const intString = (fallback: number, min: number, max: number) =>
  z
    .string()
    .optional()
    .transform((v) => {
      if (v === undefined || v === '') return fallback;
      const parsed = Number.parseInt(v, 10);
      return Number.isFinite(parsed) ? parsed : fallback;
    })
    .pipe(z.number().int().min(min).max(max));

const envSchema = z.object({
  HOST: z.string().default('0.0.0.0'),
  PORT: intString(3001, 0, 65535),
  CORS_ORIGINS: z.string().default('*'),
  API_AUTH_TOKEN: z.string().optional().default(''),
  GEMINI_API_KEY: z.string().optional().default(''),
  GEMINI_MODEL: z.string().default('gemini-3.5-flash-lite'),
  SQLITE_DB_PATH: z.string().default('./data/whatsai.db'),
  AUTH_STATE_DIR: z.string().default('./auth_state'),
  WHATSAPP_MOCK: booleanString(false),
  WHATSAPP_AUTO_START: booleanString(true),
  MAX_MESSAGES_PER_MINUTE: intString(10, 1, 120),
  MIN_TYPING_DELAY_MS: intString(2000, 0, 30000),
  MAX_TYPING_DELAY_MS: intString(6000, 0, 60000),
  ALLOW_GROUP_AUTO_REPLY: booleanString(false),
  BUSY_REPLY_COOLDOWN_MINUTES: intString(10, 0, 1440),
  SCHEDULER_CRON: z.string().default('*/15 * * * * *'),
  EXPO_ACCESS_TOKEN: z.string().optional().default(''),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
});

export interface AppConfig {
  host: string;
  port: number;
  corsOrigins: string[] | '*';
  apiAuthToken: string;
  geminiApiKey: string;
  geminiModel: string;
  sqliteDbPath: string;
  authStateDir: string;
  whatsappMock: boolean;
  whatsappAutoStart: boolean;
  defaults: {
    maxMessagesPerMinute: number;
    minDelayMs: number;
    maxDelayMs: number;
    allowGroupAutoReply: boolean;
    busyReplyCooldownMinutes: number;
  };
  schedulerCron: string;
  expoAccessToken: string;
  logLevel: 'debug' | 'info' | 'warn' | 'error';
  version: string;
}

export function loadConfig(overrides: Partial<NodeJS.ProcessEnv> = {}): AppConfig {
  const parsed = envSchema.parse({ ...process.env, ...overrides });
  const minDelayMs = parsed.MIN_TYPING_DELAY_MS;
  const maxDelayMs = Math.max(parsed.MAX_TYPING_DELAY_MS, minDelayMs);

  const corsOrigins =
    parsed.CORS_ORIGINS.trim() === '*'
      ? '*'
      : parsed.CORS_ORIGINS.split(',')
          .map((s) => s.trim())
          .filter(Boolean);

  return {
    host: parsed.HOST,
    port: parsed.PORT,
    corsOrigins,
    apiAuthToken: parsed.API_AUTH_TOKEN.trim(),
    geminiApiKey: parsed.GEMINI_API_KEY.trim(),
    geminiModel: parsed.GEMINI_MODEL.trim(),
    sqliteDbPath:
      parsed.SQLITE_DB_PATH === ':memory:'
        ? ':memory:'
        : path.resolve(process.cwd(), parsed.SQLITE_DB_PATH),
    authStateDir: path.resolve(process.cwd(), parsed.AUTH_STATE_DIR),
    whatsappMock: parsed.WHATSAPP_MOCK,
    whatsappAutoStart: parsed.WHATSAPP_AUTO_START,
    defaults: {
      maxMessagesPerMinute: parsed.MAX_MESSAGES_PER_MINUTE,
      minDelayMs,
      maxDelayMs,
      allowGroupAutoReply: parsed.ALLOW_GROUP_AUTO_REPLY,
      busyReplyCooldownMinutes: parsed.BUSY_REPLY_COOLDOWN_MINUTES,
    },
    schedulerCron: parsed.SCHEDULER_CRON,
    expoAccessToken: parsed.EXPO_ACCESS_TOKEN.trim(),
    logLevel: parsed.LOG_LEVEL,
    version: '0.1.0',
  };
}
