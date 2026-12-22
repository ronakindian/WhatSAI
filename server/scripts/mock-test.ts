import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { io as createSocketClient, type Socket } from 'socket.io-client';
import type {
  ApprovalsListResponse,
  ApproveDraftResponse,
  AssistantChatResponse,
  AssistantVoiceResponse,
  BusyModeUpdateResponse,
  ChatMessagesResponse,
  ChatsListResponse,
  GuardrailsUpdateResponse,
  HealthResponse,
  PairingActionResponse,
  PendingApproval,
  QrEventPayload,
  ScheduledItemResponse,
  ScheduledListResponse,
  ScheduledMessage,
  ServerToClientEvents,
  SettingsResponse,
} from '../src/contracts/api.js';
import { createWhatSAIServer } from '../src/index.js';
import { pickRandomDelayMs } from '../src/whatsapp/guardrails.js';
import { MockWhatsAppClient } from '../src/whatsapp/mockClient.js';

const TEST_TOKEN = 'whatsai-mock-test-token';

function waitForEvent<K extends keyof ServerToClientEvents>(
  socket: Socket<ServerToClientEvents>,
  event: K,
  predicate?: (payload: Parameters<ServerToClientEvents[K]>[0]) => boolean,
  timeoutMs = 4000,
): Promise<Parameters<ServerToClientEvents[K]>[0]> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, listener as never);
      reject(new Error(`Timed out waiting for socket event "${String(event)}"`));
    }, timeoutMs);

    const listener = (payload: Parameters<ServerToClientEvents[K]>[0]) => {
      if (predicate && !predicate(payload)) return;
      clearTimeout(timer);
      socket.off(event, listener as never);
      resolve(payload);
    };

    socket.on(event, listener as never);
  });
}

async function run(): Promise<void> {
  console.log('Starting WhatSAI mock integration tests...');

  const server = await createWhatSAIServer({
    HOST: '127.0.0.1',
    PORT: '0',
    SQLITE_DB_PATH: ':memory:',
    WHATSAPP_MOCK: 'true',
    API_AUTH_TOKEN: TEST_TOKEN,
    GEMINI_API_KEY: '',
    MIN_TYPING_DELAY_MS: '0',
    MAX_TYPING_DELAY_MS: '5',
    MAX_MESSAGES_PER_MINUTE: '10',
    ALLOW_GROUP_AUTO_REPLY: 'false',
    BUSY_REPLY_COOLDOWN_MINUTES: '10',
    SCHEDULER_CRON: '0 0 1 1 *',
  });

  await new Promise<void>((resolve) => {
    server.httpServer.listen(0, '127.0.0.1', () => resolve());
  });

  const { port } = server.httpServer.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;
  const authHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${TEST_TOKEN}`,
  };

  let socket: Socket<ServerToClientEvents> | null = null;
  let badSocket: Socket<ServerToClientEvents> | null = null;

  try {
    // 1. Health endpoint works unauthenticated
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = (await healthRes.json()) as HealthResponse;
    assert.equal(health.ok, true);
    assert.equal(health.mockMode, true);
    assert.equal(health.whatsappState, 'connected');
    assert.equal(health.authRequired, true);
    console.log('PASS 1: Health endpoint');

    // 2. Auth middleware enforces bearer token on REST & Socket.IO
    const unauthRes = await fetch(`${baseUrl}/api/chats`);
    assert.equal(unauthRes.status, 401);

    badSocket = createSocketClient(baseUrl, { autoConnect: true, reconnection: false });
    const badConnectErr = await new Promise<Error>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Expected auth rejection')), 3000);
      badSocket!.once('connect', () => {
        clearTimeout(t);
        reject(new Error('Socket should not connect without token'));
      });
      badSocket!.once('connect_error', (err) => {
        clearTimeout(t);
        resolve(err);
      });
    });
    assert.match(badConnectErr.message, /UNAUTHORIZED/);
    badSocket.close();
    badSocket = null;

    socket = createSocketClient(baseUrl, {
      auth: { token: TEST_TOKEN },
      reconnection: false,
    });
    const initialStatus = await waitForEvent(socket, 'connection:status');
    assert.equal(initialStatus.state, 'connected');
    console.log('PASS 2: REST & Socket.IO auth guard');

    // 3. Random typing delay range helper
    for (let i = 0; i < 30; i++) {
      const d = pickRandomDelayMs(2000, 6000);
      assert.ok(d >= 2000 && d <= 6000, `Delay out of range: ${d}`);
    }
    console.log('PASS 3: Human typing delay bounds (2-6s)');

    // 4. Chats & recent messages
    const chatsRes = await fetch(`${baseUrl}/api/chats?query=Alice`, { headers: authHeaders });
    assert.equal(chatsRes.status, 200);
    const { chats } = (await chatsRes.json()) as ChatsListResponse;
    assert.equal(chats.length, 1);
    const alice = chats[0]!;

    const msgRes = await fetch(
      `${baseUrl}/api/chats/${encodeURIComponent(alice.jid)}/messages?limit=10`,
      { headers: authHeaders },
    );
    assert.equal(msgRes.status, 200);
    const msgData = (await msgRes.json()) as ChatMessagesResponse;
    assert.ok(msgData.messages.length >= 2);
    console.log('PASS 4: Chat search & message history');

    // 5. All 5 AI agent tools via offline command router
    const sendCmd = await fetch(`${baseUrl}/api/assistant/chat`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ message: 'send On my way! to Alice' }),
    });
    assert.equal(sendCmd.status, 200);
    const sendTrace = (await sendCmd.json()) as AssistantChatResponse;
    assert.equal(sendTrace.toolCalls[0]?.name, 'send_message');
    assert.equal(sendTrace.toolCalls[0]?.ok, true);

    const mockClient = server.client as MockWhatsAppClient;
    assert.ok(mockClient.presenceEvents.some((e) => e.presence === 'composing'));
    assert.ok(mockClient.presenceEvents.some((e) => e.presence === 'paused'));
    assert.ok(mockClient.sentMessages.some((m) => m.text === 'On my way!'));

    const searchCmd = await fetch(`${baseUrl}/api/assistant/chat`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ message: 'search Mom' }),
    });
    const searchTrace = (await searchCmd.json()) as AssistantChatResponse;
    assert.equal(searchTrace.toolCalls[0]?.name, 'search_chats');
    assert.equal(searchTrace.toolCalls[0]?.ok, true);

    const recentCmd = await fetch(`${baseUrl}/api/assistant/chat`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ message: 'recent messages from Alice' }),
    });
    const recentTrace = (await recentCmd.json()) as AssistantChatResponse;
    assert.equal(recentTrace.toolCalls[0]?.name, 'get_recent_messages');
    assert.equal(recentTrace.toolCalls[0]?.ok, true);

    const futureIso = new Date(Date.now() + 3_600_000).toISOString();
    const schedCmd = await fetch(`${baseUrl}/api/assistant/chat`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ message: `schedule Good morning to Mom at ${futureIso}` }),
    });
    const schedTrace = (await schedCmd.json()) as AssistantChatResponse;
    assert.equal(schedTrace.toolCalls[0]?.name, 'schedule_message');
    assert.equal(schedTrace.toolCalls[0]?.ok, true);

    const busyCmd = await fetch(`${baseUrl}/api/assistant/chat`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ message: 'turn on busy mode reason in a workshop' }),
    });
    const busyTrace = (await busyCmd.json()) as AssistantChatResponse;
    assert.equal(busyTrace.toolCalls[0]?.name, 'set_busy_mode');
    assert.equal(busyTrace.toolCalls[0]?.ok, true);
    console.log('PASS 5: All 5 AI tool executors & typing indicators');

    // 6. Scheduled queue CRUD + cron execution
    const listSched = (await (
      await fetch(`${baseUrl}/api/scheduled`, { headers: authHeaders })
    ).json()) as ScheduledListResponse;
    assert.equal(listSched.jobs.length, 1);
    const jobId = listSched.jobs[0]!.id;

    const patchRes = (await (
      await fetch(`${baseUrl}/api/scheduled/${jobId}`, {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({ text: 'Good morning Mom!' }),
      })
    ).json()) as ScheduledItemResponse;
    assert.equal(patchRes.job.body, 'Good morning Mom!');

    const dueJobRes = (await (
      await fetch(`${baseUrl}/api/scheduled`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          contact: 'Alice',
          text: 'Due scheduled ping',
          scheduledFor: new Date(Date.now() - 5_000).toISOString(),
        }),
      })
    ).json()) as ScheduledItemResponse;

    const sentEventPromise = waitForEvent(
      socket,
      'scheduled:updated',
      (j: ScheduledMessage) => j.id === dueJobRes.job.id && j.status === 'sent',
    );
    const processed = await server.scheduler.processDueJobs();
    assert.equal(processed.length, 1);
    assert.equal(processed[0]?.status, 'sent');
    await sentEventPromise;

    const delRes = (await (
      await fetch(`${baseUrl}/api/scheduled/${jobId}`, {
        method: 'DELETE',
        headers: authHeaders,
      })
    ).json()) as ScheduledItemResponse;
    assert.equal(delRes.job.status, 'cancelled');
    console.log('PASS 6: Scheduled queue CRUD & due-job dispatch');

    // 7. Smart busy mode: group blocked, DM creates Draft & Approve + approves + cooldown
    const busyUpdate = (await (
      await fetch(`${baseUrl}/api/settings/busy`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({ enabled: true, reason: 'in a deep focus session', draftAndApprove: true }),
      })
    ).json()) as BusyModeUpdateResponse;
    assert.equal(busyUpdate.busyMode.enabled, true);

    const approvalPromise = waitForEvent(socket, 'approval:created');

    // Group chat should be ignored
    mockClient.simulateIncoming({
      chatJid: '120363000000001@g.us',
      contactName: 'Weekend Trip',
      body: 'Anyone free now?',
      isGroup: true,
    });

    // Direct message should trigger draft approval
    mockClient.simulateIncoming({
      chatJid: '919811112222@s.whatsapp.net',
      contactName: 'Mom',
      body: 'Can we talk quickly?',
    });

    const createdApproval = (await approvalPromise) as PendingApproval;
    assert.equal(createdApproval.contactName, 'Mom');
    assert.equal(createdApproval.status, 'pending');

    const pendingList = (await (
      await fetch(`${baseUrl}/api/approvals?status=pending`, { headers: authHeaders })
    ).json()) as ApprovalsListResponse;
    assert.equal(pendingList.approvals.length, 1);

    const approveRes = (await (
      await fetch(`${baseUrl}/api/approvals/${createdApproval.id}/approve`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ text: 'Hey Mom, in focus mode — calling in 30m!' }),
      })
    ).json()) as ApproveDraftResponse;
    assert.equal(approveRes.approval.status, 'approved');
    assert.equal(approveRes.sendResult.ok, true);
    assert.ok(
      mockClient.sentMessages.some((m) => m.text === 'Hey Mom, in focus mode — calling in 30m!'),
    );

    // Ensure group never generated an approval
    const allApprovals = (await (
      await fetch(`${baseUrl}/api/approvals`, { headers: authHeaders })
    ).json()) as ApprovalsListResponse;
    assert.equal(allApprovals.approvals.length, 1);
    console.log('PASS 7: Busy mode draft & approve + group block');

    // 8. Guardrails: blacklist, whitelist, and rate limit
    await fetch(`${baseUrl}/api/settings/rules`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        jid: '919811112222',
        displayName: 'Mom',
        ruleType: 'blacklist',
      }),
    });
    await fetch(`${baseUrl}/api/settings/guardrails`, {
      method: 'PUT',
      headers: authHeaders,
      body: JSON.stringify({ listMode: 'blacklist' }),
    });

    const blockedRes = await fetch(`${baseUrl}/api/messages/send`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ contact: 'Mom', text: 'Should be blocked' }),
    });
    assert.equal(blockedRes.status, 400);

    await fetch(`${baseUrl}/api/settings/guardrails`, {
      method: 'PUT',
      headers: authHeaders,
      body: JSON.stringify({ listMode: 'whitelist', maxMessagesPerMinute: 3 }),
    });
    const nonWhitelisted = await fetch(`${baseUrl}/api/messages/send`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ contact: 'Alice', text: 'Not whitelisted' }),
    });
    assert.equal(nonWhitelisted.status, 400);

    const rateLimited = await fetch(`${baseUrl}/api/settings/guardrails`, {
      method: 'PUT',
      headers: authHeaders,
      body: JSON.stringify({ listMode: 'off', maxMessagesPerMinute: 2 }),
    });
    assert.equal(rateLimited.status, 200);
    const guardData = (await rateLimited.json()) as GuardrailsUpdateResponse;
    assert.equal(guardData.guardrails.maxMessagesPerMinute, 2);

    const overLimit = await fetch(`${baseUrl}/api/messages/send`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ contact: 'Alice', text: 'Exceeds rate limit' }),
    });
    assert.equal(overLimit.status, 429);

    const settings = (await (
      await fetch(`${baseUrl}/api/settings`, { headers: authHeaders })
    ).json()) as SettingsResponse;
    assert.equal(settings.rateLimitStatus.remaining, 0);
    console.log('PASS 8: Whitelist, blacklist, and per-minute rate limit');

    // 9. QR pairing logout & reconnect flow + push token registration
    const qrPromise = waitForEvent(
      socket,
      'connection:qr',
      (payload: QrEventPayload) => Boolean(payload.qr),
    );
    const logoutData = (await (
      await fetch(`${baseUrl}/api/pairing/logout`, { method: 'POST', headers: authHeaders })
    ).json()) as PairingActionResponse;
    assert.equal(logoutData.status.state, 'qr_ready');
    const qrEvent = await qrPromise;
    assert.ok(qrEvent.qr?.startsWith('2@MOCK-WHATSAI-PAIRING-'));

    const reconnectData = (await (
      await fetch(`${baseUrl}/api/pairing/reconnect`, { method: 'POST', headers: authHeaders })
    ).json()) as PairingActionResponse;
    assert.equal(reconnectData.status.state, 'connected');

    const pushRes = await fetch(`${baseUrl}/api/devices/push-token`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        token: 'ExponentPushToken[mock-token-123]',
        platform: 'android',
        deviceName: 'Test Phone',
      }),
    });
    assert.equal(pushRes.status, 200);
    console.log('PASS 9: QR pairing lifecycle & push token registration');

    // 10. Gemini 3.x thoughtSignature preservation across tool-call rounds
    let round = 0;
    const origAi = (server.agent as unknown as { ai: unknown }).ai;
    (server.agent as unknown as { ai: unknown }).ai = {
      models: {
        generateContent: async (req: {
          contents: Array<{ role: string; parts: Array<Record<string, unknown>> }>;
        }) => {
          round += 1;
          if (round === 1) {
            return {
              functionCalls: [{ id: 'call_1', name: 'search_chats', args: { query: 'Alice' } }],
              candidates: [
                {
                  content: {
                    role: 'model',
                    parts: [
                      {
                        functionCall: { id: 'call_1', name: 'search_chats', args: { query: 'Alice' } },
                        thoughtSignature: 'sig_test_xyz',
                      },
                    ],
                  },
                },
              ],
            };
          }
          const modelTurn = req.contents.find((c) => c.role === 'model' && c.parts.some((p) => 'functionCall' in p));
          assert.equal(modelTurn?.parts[0]?.thoughtSignature, 'sig_test_xyz');
          const fnRespTurn = req.contents.find((c) => c.role === 'user' && c.parts.some((p) => 'functionResponse' in p));
          assert.equal((fnRespTurn?.parts[0]?.functionResponse as { id?: string } | undefined)?.id, 'call_1');
          return { functionCalls: [], text: 'Found Alice chat.' };
        },
      },
    };
    try {
      const sigReply = await server.agent.chat('find Alice');
      assert.equal(sigReply.reply, 'Found Alice chat.');
      assert.equal(sigReply.toolCalls[0]?.name, 'search_chats');
      assert.equal(round, 2);
      console.log('PASS 10: Gemini thoughtSignature & call.id preserved on tool rounds');
    } finally {
      (server.agent as unknown as { ai: unknown }).ai = origAi;
    }

    // 11. Voice command endpoint: transcribes inline audio via Gemini & executes tool loop
    let voiceCalls = 0;
    (server.agent as unknown as { ai: unknown }).ai = {
      models: {
        generateContent: async (req: {
          contents: Array<{ role?: string; parts?: Array<Record<string, unknown>> }> | string;
        }) => {
          voiceCalls += 1;
          if (voiceCalls === 1) {
            const parts = Array.isArray(req.contents) ? req.contents[0]?.parts ?? [] : [];
            const audioPart = parts.find((p) => 'inlineData' in p) as
              | { inlineData: { mimeType: string; data: string } }
              | undefined;
            assert.equal(audioPart?.inlineData.mimeType, 'audio/m4a');
            return { text: 'search Alice' };
          }
          if (voiceCalls === 2) {
            return {
              functionCalls: [{ id: 'v_call_1', name: 'search_chats', args: { query: 'Alice' } }],
              candidates: [
                {
                  content: {
                    role: 'model',
                    parts: [
                      {
                        functionCall: { id: 'v_call_1', name: 'search_chats', args: { query: 'Alice' } },
                        thoughtSignature: 'sig_voice_1',
                      },
                    ],
                  },
                },
              ],
            };
          }
          return { functionCalls: [], text: 'Found Alice from your voice command.' };
        },
      },
    };
    try {
      const voiceRes = await fetch(`${baseUrl}/api/assistant/voice`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          audioBase64: Buffer.from('fake-m4a-audio-bytes-for-test').toString('base64'),
          mimeType: 'audio/m4a',
        }),
      });
      assert.equal(voiceRes.status, 200);
      const voiceData = (await voiceRes.json()) as AssistantVoiceResponse;
      assert.equal(voiceData.transcript, 'search Alice');
      assert.equal(voiceData.reply, 'Found Alice from your voice command.');
      assert.equal(voiceData.toolCalls[0]?.name, 'search_chats');
      console.log('PASS 11: Voice command endpoint (transcribe + tool call)');
    } finally {
      (server.agent as unknown as { ai: unknown }).ai = origAi;
    }

    // 12. @lid contact cleanup: no fake phone, merges messages cleanly, preserves saved name
    const lidJid = '194827364512345@lid';
    const pnJid = '919999888877@s.whatsapp.net';
    const lidChat = server.repo.upsertChat({ jid: lidJid, name: lidJid });
    assert.equal(lidChat.phone, null);
    server.repo.insertMessage({
      id: 'lid_msg_1',
      chatJid: lidJid,
      senderJid: lidJid,
      fromMe: false,
      body: 'Hey from LID chat',
    });
    const merged = server.repo.mergeChatJid(lidJid, pnJid, { name: 'Ankit Bhai' });
    assert.equal(merged?.jid, pnJid);
    assert.equal(merged?.name, 'Ankit Bhai');
    assert.equal(merged?.phone, '919999888877');
    assert.equal(server.repo.getChat(lidJid), null);
    assert.equal(server.repo.getRecentMessages(pnJid, 5).some((m) => m.body === 'Hey from LID chat'), true);
    // Subsequent raw phone/JID upsert must not overwrite saved name
    const kept = server.repo.upsertChat({ jid: pnJid, name: '919999888877' });
    assert.equal(kept.name, 'Ankit Bhai');
    console.log('PASS 12: @lid chat merge, real phone extraction, and saved name preservation');

    // 13. Noise filtering (status@broadcast / @newsletter) + creator core memory
    server.repo.upsertChat({ jid: 'status@broadcast', name: 'status@broadcast' });
    server.repo.upsertChat({ jid: '120363185263872091@newsletter', name: '120363185263872091@newsletter' });
    const filteredChats = server.repo.searchChats('', 100);
    assert.equal(filteredChats.some((c) => c.jid === 'status@broadcast'), false);
    assert.equal(filteredChats.some((c) => c.jid.endsWith('@newsletter')), false);
    const creatorReply = await server.agent.chat('who created you?');
    assert.match(creatorReply.reply, /Pratham Rathod/);
    console.log('PASS 13: Noise chats filtered & creator core memory (Pratham Rathod)');

    console.log('\nAll 13 WhatSAI mock integration tests PASSED.');
  } finally {
    if (badSocket) badSocket.close();
    if (socket) socket.close();
    await server.close();
  }
}

run().catch((err) => {
  console.error('MOCK TEST FAILED:', err);
  process.exit(1);
});
