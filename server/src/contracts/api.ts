/**
 * Canonical REST & Socket.IO API contracts shared between /server and /app.
 * Mirrored to app/src/types/api.ts and checked by scripts/verify-contracts.mjs.
 */

export type WhatsAppConnectionState =
  | 'disconnected'
  | 'connecting'
  | 'qr_ready'
  | 'connected'
  | 'logged_out';

export type ScheduledStatus =
  | 'pending'
  | 'processing'
  | 'sent'
  | 'failed'
  | 'cancelled';

export type ApprovalStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'expired';

export type SafetyRuleType = 'whitelist' | 'blacklist';

export type ListMode = 'off' | 'whitelist' | 'blacklist';

export type SendSource =
  | 'assistant'
  | 'scheduled'
  | 'auto_reply'
  | 'approval'
  | 'manual';

export interface PairingStatus {
  state: WhatsAppConnectionState;
  qr: string | null;
  qrUpdatedAt: string | null;
  phone: string | null;
  displayName: string | null;
  jid: string | null;
  lastDisconnectReason: string | null;
  reconnectAttempts: number;
  connectedAt: string | null;
  mockMode: boolean;
}

export interface HealthResponse {
  ok: boolean;
  serverTime: string;
  uptimeSeconds: number;
  version: string;
  whatsappState: WhatsAppConnectionState;
  mockMode: boolean;
  geminiConfigured: boolean;
  authRequired: boolean;
  pendingApprovals: number;
  pendingScheduled: number;
}

export interface ChatSummary {
  jid: string;
  name: string;
  phone: string | null;
  isGroup: boolean;
  unreadCount: number;
  lastMessagePreview: string | null;
  lastMessageAt: string | null;
  updatedAt: string;
}

export interface MessageRecord {
  id: string;
  chatJid: string;
  senderJid: string;
  senderName: string | null;
  fromMe: boolean;
  body: string;
  messageType: string;
  isAutoReply: boolean;
  timestamp: string;
  createdAt: string;
}

export interface ScheduledMessage {
  id: string;
  contactQuery: string;
  chatJid: string | null;
  body: string;
  scheduledFor: string;
  status: ScheduledStatus;
  error: string | null;
  createdAt: string;
  updatedAt: string;
  sentAt: string | null;
}

export interface PendingApproval {
  id: string;
  chatJid: string;
  contactName: string;
  incomingMessageId: string | null;
  incomingText: string;
  draftText: string;
  busyReason: string;
  status: ApprovalStatus;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SafetyRule {
  id: string;
  jid: string;
  displayName: string;
  ruleType: SafetyRuleType;
  createdAt: string;
}

export interface BusyModeSettings {
  enabled: boolean;
  reason: string;
  draftAndApprove: boolean;
  cooldownMinutes: number;
}

export interface GuardrailSettings {
  maxMessagesPerMinute: number;
  minDelayMs: number;
  maxDelayMs: number;
  listMode: ListMode;
  allowGroupAutoReply: boolean;
}

export interface RateLimitStatus {
  sentLastMinute: number;
  maxPerMinute: number;
  remaining: number;
  windowResetInMs: number;
}

export interface SettingsResponse {
  busyMode: BusyModeSettings;
  guardrails: GuardrailSettings;
  safetyRules: SafetyRule[];
  rateLimitStatus: RateLimitStatus;
}

export interface ToolCallTrace {
  name: string;
  args: Record<string, unknown>;
  result: unknown;
  ok: boolean;
}

export interface AssistantTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  toolCalls: ToolCallTrace[];
  createdAt: string;
}

export interface SendMessageResult {
  ok: boolean;
  chatJid: string;
  messageId: string;
  delayMs: number;
  guardrail: {
    rateLimitRemaining: number;
    typingSimulated: boolean;
    source: SendSource;
  };
}

export interface ApiErrorBody {
  error: string;
  code?: string;
  details?: unknown;
}

/* Request DTOs */
export interface SendMessageRequest {
  contact: string;
  text: string;
}

export interface AssistantChatRequest {
  message: string;
}

export interface AssistantVoiceRequest {
  audioBase64: string;
  mimeType: string;
}

export interface CreateScheduledRequest {
  contact: string;
  text: string;
  scheduledFor: string;
}

export interface UpdateScheduledRequest {
  contact?: string;
  text?: string;
  scheduledFor?: string;
}

export interface ApproveDraftRequest {
  text?: string;
}

export interface CreateSafetyRuleRequest {
  jid: string;
  displayName: string;
  ruleType: SafetyRuleType;
}

export interface RegisterPushTokenRequest {
  token: string;
  platform: string;
  deviceName?: string;
}

/* Response envelopes */
export interface PairingActionResponse {
  ok: boolean;
  status: PairingStatus;
}

export interface ChatsListResponse {
  chats: ChatSummary[];
}

export interface ChatMessagesResponse {
  chat: ChatSummary | null;
  messages: MessageRecord[];
}

export interface AssistantChatResponse {
  reply: string;
  toolCalls: ToolCallTrace[];
  turnId: string;
}

export interface AssistantVoiceResponse extends AssistantChatResponse {
  transcript: string;
}

export interface AssistantHistoryResponse {
  turns: AssistantTurn[];
}

export interface ScheduledListResponse {
  jobs: ScheduledMessage[];
}

export interface ScheduledItemResponse {
  job: ScheduledMessage;
}

export interface ApprovalsListResponse {
  approvals: PendingApproval[];
}

export interface ApproveDraftResponse {
  approval: PendingApproval;
  sendResult: SendMessageResult;
}

export interface ApprovalItemResponse {
  approval: PendingApproval;
}

export interface BusyModeUpdateResponse {
  busyMode: BusyModeSettings;
}

export interface GuardrailsUpdateResponse {
  guardrails: GuardrailSettings;
}

export interface SafetyRuleItemResponse {
  rule: SafetyRule;
}

export interface OkResponse {
  ok: boolean;
}

/* Socket.IO events (Server -> Client) */
export interface QrEventPayload {
  qr: string | null;
  updatedAt: string | null;
}

export interface SettingsUpdatedPayload {
  busyMode: BusyModeSettings;
  guardrails: GuardrailSettings;
  safetyRules: SafetyRule[];
}

export interface ServerToClientEvents {
  'connection:status': (status: PairingStatus) => void;
  'connection:qr': (payload: QrEventPayload) => void;
  'message:new': (message: MessageRecord) => void;
  'approval:created': (approval: PendingApproval) => void;
  'approval:updated': (approval: PendingApproval) => void;
  'scheduled:updated': (job: ScheduledMessage) => void;
  'settings:updated': (payload: SettingsUpdatedPayload) => void;
  'rate:updated': (status: RateLimitStatus) => void;
}
