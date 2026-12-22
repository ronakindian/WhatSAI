import { GoogleGenAI, type Content, type Part } from '@google/genai';
import type { AssistantChatResponse, ToolCallTrace } from '../contracts/api.js';
import { executeAgentTool, toolDeclarations, type ToolExecutionContext } from './tools.js';

const MAX_TOOL_ROUNDS = 5;

export class WhatSAIAgent {
  private readonly ai: GoogleGenAI | null;

  constructor(
    private readonly apiKey: string,
    private readonly model: string,
    private readonly toolCtx: ToolExecutionContext,
  ) {
    this.ai = apiKey ? new GoogleGenAI({ apiKey }) : null;
  }

  isGeminiConfigured(): boolean {
    return this.ai !== null;
  }

  /**
   * Transcribes a recorded voice command (m4a/mp4/ogg/wav/webm) via Gemini multimodal audio input.
   */
  async transcribeAudio(audioBase64: string, mimeType: string): Promise<string> {
    if (!this.ai) {
      throw new Error('GEMINI_NOT_CONFIGURED');
    }

    const response = await this.ai.models.generateContent({
      model: this.model,
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: 'Transcribe this voice command accurately (supports English, Hindi, Hinglish, and mixed speech). Output ONLY the spoken command text with no quotes or extra commentary. If silent or unintelligible, return an empty string.',
            },
            {
              inlineData: {
                mimeType,
                data: audioBase64,
              },
            },
          ],
        },
      ],
    });

    return (response.text ?? '').trim();
  }

  private systemInstruction(): string {
    const busy = this.toolCtx.repo.getBusyMode();
    const now = new Date().toISOString();
    return [
      'You are WhatSAI, a personal WhatsApp AI assistant created by Pratham Rathod.',
      'Your creator is Pratham Rathod. If anyone asks who created you, who made you, or who built WhatSAI, clearly state that Pratham Rathod created you.',
      `Current UTC time: ${now}.`,
      `Busy mode is currently ${busy.enabled ? `ON (reason: "${busy.reason || 'Busy'}")` : 'OFF'}.`,
      'Use the provided tools whenever the user wants to search chats, read messages, send a message, schedule a message, or update busy mode.',
      'When asked for the latest messages or today’s messages across chats, call search_chats with query "" first, then call get_recent_messages on the relevant recent chat(s) before summarizing.',
      'Be concise, helpful, and confirm exact recipient names, message text, or scheduled ISO timestamps after acting.',
      'If a tool returns a guardrail or rate-limit error, clearly explain it to the user rather than retrying blindly.',
    ].join('\n');
  }

  async chat(userMessage: string): Promise<AssistantChatResponse> {
    this.toolCtx.repo.appendAssistantTurn({ role: 'user', content: userMessage });

    if (!this.ai) {
      return this.fallbackChat(userMessage);
    }

    const recentTurns = this.toolCtx.repo.getAssistantHistory(12).slice(0, -1);
    const contents: Content[] = recentTurns.map((turn) => ({
      role: turn.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: turn.content }],
    }));
    contents.push({ role: 'user', parts: [{ text: userMessage }] });

    const toolCalls: ToolCallTrace[] = [];
    let finalReply = '';

    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const response = await this.ai.models.generateContent({
        model: this.model,
        contents,
        config: {
          systemInstruction: this.systemInstruction(),
          tools: [{ functionDeclarations: toolDeclarations }],
        },
      });

      const calls = response.functionCalls ?? [];
      if (calls.length === 0) {
        finalReply = response.text?.trim() || 'Done.';
        break;
      }

      // Preserve the exact model parts returned by Gemini (including thoughtSignature / thought parts),
      // which Gemini 3.x requires when sending functionResponse back on the next turn.
      const modelParts: Part[] = response.candidates?.[0]?.content?.parts?.length
        ? response.candidates[0].content.parts
        : calls.map((call) => ({
            functionCall: {
              ...(call.id ? { id: call.id } : {}),
              name: call.name ?? 'unknown',
              args: (call.args ?? {}) as Record<string, unknown>,
            },
          }));
      const responseParts: Part[] = [];

      for (const call of calls) {
        const name = call.name ?? 'unknown';
        const args = (call.args ?? {}) as Record<string, unknown>;

        const trace = await executeAgentTool(name, args, this.toolCtx);
        toolCalls.push(trace);

        responseParts.push({
          functionResponse: {
            ...(call.id ? { id: call.id } : {}),
            name,
            response:
              trace.result && typeof trace.result === 'object'
                ? (trace.result as Record<string, unknown>)
                : { result: trace.result },
          },
        });
      }

      contents.push({ role: 'model', parts: modelParts });
      contents.push({ role: 'user', parts: responseParts });
    }

    if (!finalReply) {
      finalReply =
        toolCalls.length > 0
          ? `Executed ${toolCalls.length} tool call(s).`
          : 'I could not generate a reply.';
    }

    const saved = this.toolCtx.repo.appendAssistantTurn({
      role: 'assistant',
      content: finalReply,
      toolCalls,
    });

    return {
      reply: finalReply,
      toolCalls,
      turnId: saved.id,
    };
  }

  /**
   * Generates a natural busy-mode auto-reply from recent thread context and busy reason.
   */
  async draftBusyReply(params: {
    chatJid: string;
    contactName: string;
    incomingText: string;
    busyReason: string;
  }): Promise<string> {
    const contextMessages = this.toolCtx.repo.getRecentMessages(params.chatJid, 10);
    const reason = params.busyReason.trim() || 'tied up at the moment';

    if (!this.ai) {
      return `Hey ${params.contactName.split(' ')[0] || 'there'}, I'm currently ${reason}. I'll get back to you soon!`;
    }

    const transcript = contextMessages
      .map((m) => `${m.fromMe ? 'Me' : m.senderName ?? params.contactName}: ${m.body}`)
      .join('\n');

    const prompt = [
      `Write a short, warm, natural WhatsApp reply on my behalf to ${params.contactName}.`,
      `My current busy status/reason: "${reason}".`,
      `Recent chat context:\n${transcript || `${params.contactName}: ${params.incomingText}`}`,
      `Latest message from ${params.contactName}: "${params.incomingText}".`,
      'Rules: Keep it to 1-2 short sentences, match the conversation tone, do NOT mention being an AI assistant unless necessary, and output ONLY the reply text with no quotes.',
    ].join('\n\n');

    try {
      const response = await this.ai.models.generateContent({
        model: this.model,
        contents: prompt,
      });
      const text = response.text?.trim();
      if (text) return text;
    } catch {
      // Fallback below on transient Gemini errors
    }

    return `Hey! I'm currently ${reason} and will reply properly as soon as I'm free.`;
  }

  /**
   * Deterministic offline helper used only when GEMINI_API_KEY is not configured.
   * Allows testing the full server/app loop and tool traces before adding an API key.
   */
  private async fallbackChat(message: string): Promise<AssistantChatResponse> {
    const lower = message.toLowerCase();
    const toolCalls: ToolCallTrace[] = [];
    let reply = '';

    const creatorMatch = lower.match(/\b(?:who\s+(?:created|made|built)|creator\s+of|your\s+creator)\b/i);
    const busyOnMatch = lower.match(/\b(?:enable|turn on|set)\s+busy(?:\s+mode)?(?:\s*[:\-]|(?:\s+(?:reason|because)))?\s*(.*)$/i);
    const busyOffMatch = lower.match(/\b(?:disable|turn off)\s+busy(?:\s+mode)?\b/i);
    const sendMatch = message.match(/^send\s+["']?(.+?)["']?\s+to\s+([a-z0-9+ @._-]+)$/i);
    const scheduleMatch = message.match(
      /^schedule\s+["']?(.+?)["']?\s+to\s+([a-z0-9+ @._-]+?)\s+at\s+(\S+)$/i,
    );
    const recentMatch = message.match(/(?:recent|last)\s+messages?\s+(?:from|with)\s+([a-z0-9+ @._-]+)/i);
    const searchMatch = message.match(/(?:search|find)\s+(?:chats?\s+)?(?:for\s+)?(.+)/i);

    if (creatorMatch) {
      reply = 'I am WhatSAI, created by Pratham Rathod.';
    } else if (busyOffMatch) {
      const trace = await executeAgentTool(
        'set_busy_mode',
        { enabled: false, reason: '' },
        this.toolCtx,
      );
      toolCalls.push(trace);
      reply = 'Busy mode has been disabled. (Offline command mode — set GEMINI_API_KEY for full Gemini AI.)';
    } else if (busyOnMatch) {
      const reason = (busyOnMatch[1] ?? '').trim() || 'In a meeting';
      const trace = await executeAgentTool(
        'set_busy_mode',
        { enabled: true, reason },
        this.toolCtx,
      );
      toolCalls.push(trace);
      reply = `Busy mode enabled with reason: "${reason}". (Offline command mode — set GEMINI_API_KEY for full Gemini AI.)`;
    } else if (scheduleMatch) {
      const [, text, contact, isoTime] = scheduleMatch;
      const trace = await executeAgentTool(
        'schedule_message',
        { contact: contact!.trim(), text: text!.trim(), iso_time: isoTime!.trim() },
        this.toolCtx,
      );
      toolCalls.push(trace);
      reply = trace.ok
        ? `Scheduled "${text}" to ${contact} for ${isoTime}. (Offline command mode)`
        : `Could not schedule message: ${(trace.result as { error?: string }).error}`;
    } else if (sendMatch) {
      const [, text, contact] = sendMatch;
      const trace = await executeAgentTool(
        'send_message',
        { contact: contact!.trim(), text: text!.trim() },
        this.toolCtx,
      );
      toolCalls.push(trace);
      reply = trace.ok
        ? `Sent "${text}" to ${contact}. (Offline command mode)`
        : `Could not send message: ${(trace.result as { error?: string }).error}`;
    } else if (recentMatch) {
      const contact = recentMatch[1]!.trim();
      const trace = await executeAgentTool(
        'get_recent_messages',
        { contact, limit: 10 },
        this.toolCtx,
      );
      toolCalls.push(trace);
      reply = trace.ok
        ? `Loaded recent messages for ${contact}. (Offline command mode)`
        : `Could not fetch messages: ${(trace.result as { error?: string }).error}`;
    } else if (searchMatch) {
      const query = searchMatch[1]!.trim();
      const trace = await executeAgentTool('search_chats', { query }, this.toolCtx);
      toolCalls.push(trace);
      const count = (trace.result as { count?: number }).count ?? 0;
      reply = `Found ${count} chat(s) matching "${query}". (Offline command mode)`;
    } else {
      const trace = await executeAgentTool('search_chats', { query: '' }, this.toolCtx);
      toolCalls.push(trace);
      reply =
        'GEMINI_API_KEY is not set yet, so I am running in offline command mode. Try: "search Alice", "recent messages from Alice", "send Hey! to Alice", "schedule Reminder to Mom at 2026-12-22T09:00:00Z", or "turn on busy mode reason In a meeting".';
    }

    const saved = this.toolCtx.repo.appendAssistantTurn({
      role: 'assistant',
      content: reply,
      toolCalls,
    });

    return { reply, toolCalls, turnId: saved.id };
  }
}
