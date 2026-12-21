import { Type, type FunctionDeclaration } from '@google/genai';
import { z } from 'zod';
import type {
  BusyModeSettings,
  ScheduledMessage,
  SendMessageResult,
  ToolCallTrace,
} from '../contracts/api.js';
import type { WhatSAIRepository } from '../db/repository.js';
import { GuardrailError, GuardrailService } from '../whatsapp/guardrails.js';
import type { IWhatsAppClient } from '../whatsapp/types.js';

export const toolDeclarations: FunctionDeclaration[] = [
  {
    name: 'search_chats',
    description:
      'Search indexed WhatsApp chats by contact name, phone number, JID, or recent message preview.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Search text (name, phone digits, or keyword). Leave empty to list most recent chats.',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'get_recent_messages',
    description: 'Fetch recent messages from a WhatsApp chat thread for a given contact or JID.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        contact: {
          type: Type.STRING,
          description: 'Contact display name, phone number, or WhatsApp JID.',
        },
        limit: {
          type: Type.INTEGER,
          description: 'Number of recent messages to return (1-50, default 15).',
        },
      },
      required: ['contact'],
    },
  },
  {
    name: 'send_message',
    description:
      'Send a WhatsApp message immediately through anti-ban guardrails (typing delay, rate limit, safety rules).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        contact: {
          type: Type.STRING,
          description: 'Contact display name, phone number, or WhatsApp JID.',
        },
        text: {
          type: Type.STRING,
          description: 'Message text to send.',
        },
      },
      required: ['contact', 'text'],
    },
  },
  {
    name: 'schedule_message',
    description: 'Schedule a WhatsApp message to be sent automatically at a future ISO-8601 timestamp.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        contact: {
          type: Type.STRING,
          description: 'Contact display name, phone number, or WhatsApp JID.',
        },
        text: {
          type: Type.STRING,
          description: 'Message text to send later.',
        },
        iso_time: {
          type: Type.STRING,
          description: 'ISO-8601 date-time string (e.g. 2026-12-22T09:00:00Z).',
        },
      },
      required: ['contact', 'text', 'iso_time'],
    },
  },
  {
    name: 'set_busy_mode',
    description: 'Enable or disable Smart Busy-Mode auto-replies and set the busy reason context.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        enabled: {
          type: Type.BOOLEAN,
          description: 'Whether busy mode should be enabled.',
        },
        reason: {
          type: Type.STRING,
          description: 'Current status/reason used when drafting or sending busy auto-replies.',
        },
      },
      required: ['enabled', 'reason'],
    },
  },
];

const searchChatsSchema = z.object({
  query: z.string().default(''),
});

const getRecentMessagesSchema = z.object({
  contact: z.string().min(1),
  limit: z.number().int().min(1).max(50).optional().default(15),
});

const sendMessageSchema = z.object({
  contact: z.string().min(1),
  text: z.string().min(1),
});

const scheduleMessageSchema = z.object({
  contact: z.string().min(1),
  text: z.string().min(1),
  iso_time: z.string().refine((s) => !Number.isNaN(Date.parse(s)), {
    message: 'iso_time must be a valid ISO-8601 date-time string.',
  }),
});

const setBusyModeSchema = z.object({
  enabled: z.boolean(),
  reason: z.string().default(''),
});

export interface ToolExecutionContext {
  repo: WhatSAIRepository;
  guardrails: GuardrailService;
  client: IWhatsAppClient;
  onScheduledUpdated?: (job: ScheduledMessage) => void;
  onBusyUpdated?: (busyMode: BusyModeSettings) => void;
}

export async function executeAgentTool(
  name: string,
  rawArgs: Record<string, unknown>,
  ctx: ToolExecutionContext,
): Promise<ToolCallTrace> {
  try {
    switch (name) {
      case 'search_chats': {
        const args = searchChatsSchema.parse(rawArgs);
        const chats = ctx.repo.searchChats(args.query, 15).map((c) => ({
          jid: c.jid,
          name: c.name,
          phone: c.phone,
          isGroup: c.isGroup,
          lastMessagePreview: c.lastMessagePreview,
          lastMessageAt: c.lastMessageAt,
        }));
        return { name, args: rawArgs, ok: true, result: { count: chats.length, chats } };
      }

      case 'get_recent_messages': {
        const args = getRecentMessagesSchema.parse(rawArgs);
        const chat = ctx.repo.resolveContact(args.contact);
        if (!chat) {
          return {
            name,
            args: rawArgs,
            ok: false,
            result: { error: `No indexed chat found matching "${args.contact}".` },
          };
        }
        const messages = ctx.repo.getRecentMessages(chat.jid, args.limit).map((m) => ({
          id: m.id,
          fromMe: m.fromMe,
          sender: m.fromMe ? 'Me' : m.senderName ?? chat.name,
          body: m.body,
          timestamp: m.timestamp,
        }));
        return {
          name,
          args: rawArgs,
          ok: true,
          result: { chat: { jid: chat.jid, name: chat.name, isGroup: chat.isGroup }, messages },
        };
      }

      case 'send_message': {
        const args = sendMessageSchema.parse(rawArgs);
        const chat = ctx.repo.resolveContact(args.contact);
        const targetJid = chat?.jid ?? args.contact;
        const sendResult: SendMessageResult = await ctx.guardrails.sendWithGuardrails(ctx.client, {
          chatJid: targetJid,
          text: args.text,
          source: 'assistant',
        });
        return {
          name,
          args: rawArgs,
          ok: true,
          result: {
            ...sendResult,
            contactName: chat?.name ?? targetJid,
          },
        };
      }

      case 'schedule_message': {
        const args = scheduleMessageSchema.parse(rawArgs);
        const chat = ctx.repo.resolveContact(args.contact);
        const job = ctx.repo.createScheduledMessage({
          contactQuery: args.contact,
          chatJid: chat?.jid ?? null,
          body: args.text,
          scheduledFor: args.iso_time,
        });
        ctx.onScheduledUpdated?.(job);
        return { name, args: rawArgs, ok: true, result: { job } };
      }

      case 'set_busy_mode': {
        const args = setBusyModeSchema.parse(rawArgs);
        const busyMode = ctx.repo.updateBusyMode({
          enabled: args.enabled,
          reason: args.reason,
        });
        ctx.onBusyUpdated?.(busyMode);
        return { name, args: rawArgs, ok: true, result: { busyMode } };
      }

      default:
        return {
          name,
          args: rawArgs,
          ok: false,
          result: { error: `Unknown tool: ${name}` },
        };
    }
  } catch (err) {
    const message =
      err instanceof GuardrailError
        ? `${err.code}: ${err.message}`
        : err instanceof Error
          ? err.message
          : String(err);
    return {
      name,
      args: rawArgs,
      ok: false,
      result: { error: message },
    };
  }
}
