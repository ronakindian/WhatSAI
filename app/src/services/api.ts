import type { ServerConfig } from '../config/storage';
import type {
  ApiErrorBody,
  ApprovalItemResponse,
  ApprovalsListResponse,
  ApprovalStatus,
  ApproveDraftRequest,
  ApproveDraftResponse,
  AssistantChatRequest,
  AssistantChatResponse,
  AssistantHistoryResponse,
  AssistantVoiceRequest,
  AssistantVoiceResponse,
  BusyModeSettings,
  BusyModeUpdateResponse,
  ChatMessagesResponse,
  ChatsListResponse,
  CreateSafetyRuleRequest,
  CreateScheduledRequest,
  GuardrailSettings,
  GuardrailsUpdateResponse,
  HealthResponse,
  OkResponse,
  PairingActionResponse,
  PairingStatus,
  RegisterPushTokenRequest,
  SafetyRuleItemResponse,
  ScheduledItemResponse,
  ScheduledListResponse,
  ScheduledStatus,
  SendMessageRequest,
  SendMessageResult,
  SettingsResponse,
  UpdateScheduledRequest,
} from '../types/api';

export class ApiClientError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

export class WhatSAIApiClient {
  private serverUrl = '';
  private apiToken = '';

  configure(config: ServerConfig): void {
    this.serverUrl = config.serverUrl.trim().replace(/\/+$/, '');
    this.apiToken = config.apiToken.trim();
  }

  private async request<T>(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    path: string,
    body?: unknown,
    timeoutMs = 15_000,
  ): Promise<T> {
    if (!this.serverUrl) {
      throw new ApiClientError('Server URL is not configured.', 0, 'NO_SERVER_URL');
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (this.apiToken) {
      headers.Authorization = `Bearer ${this.apiToken}`;
    }

    try {
      const response = await fetch(`${this.serverUrl}${path}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });

      const text = await response.text();
      const parsed = text ? (JSON.parse(text) as T & ApiErrorBody) : ({} as T & ApiErrorBody);

      if (!response.ok) {
        throw new ApiClientError(
          parsed.error || `Request failed (${response.status})`,
          response.status,
          parsed.code,
        );
      }

      return parsed;
    } catch (err) {
      if (err instanceof ApiClientError) throw err;
      if (err instanceof Error && err.name === 'AbortError') {
        throw new ApiClientError('Server request timed out.', 408, 'TIMEOUT');
      }
      throw new ApiClientError(
        err instanceof Error ? err.message : 'Network error',
        0,
        'NETWORK_ERROR',
      );
    } finally {
      clearTimeout(timer);
    }
  }

  getHealth(): Promise<HealthResponse> {
    return this.request<HealthResponse>('GET', '/api/health');
  }

  getPairingStatus(): Promise<PairingStatus> {
    return this.request<PairingStatus>('GET', '/api/pairing/status');
  }

  reconnectWhatsApp(): Promise<PairingActionResponse> {
    return this.request<PairingActionResponse>('POST', '/api/pairing/reconnect');
  }

  logoutWhatsApp(): Promise<PairingActionResponse> {
    return this.request<PairingActionResponse>('POST', '/api/pairing/logout');
  }

  searchChats(query = '', limit = 30): Promise<ChatsListResponse> {
    const params = new URLSearchParams({ query, limit: String(limit) });
    return this.request<ChatsListResponse>('GET', `/api/chats?${params.toString()}`);
  }

  getChatMessages(jid: string, limit = 30): Promise<ChatMessagesResponse> {
    const encoded = encodeURIComponent(jid);
    return this.request<ChatMessagesResponse>('GET', `/api/chats/${encoded}/messages?limit=${limit}`);
  }

  sendMessage(payload: SendMessageRequest): Promise<SendMessageResult> {
    return this.request<SendMessageResult>('POST', '/api/messages/send', payload, 25_000);
  }

  sendAssistantMessage(payload: AssistantChatRequest): Promise<AssistantChatResponse> {
    return this.request<AssistantChatResponse>('POST', '/api/assistant/chat', payload, 45_000);
  }

  sendAssistantVoice(payload: AssistantVoiceRequest): Promise<AssistantVoiceResponse> {
    return this.request<AssistantVoiceResponse>('POST', '/api/assistant/voice', payload, 60_000);
  }

  getAssistantHistory(limit = 50): Promise<AssistantHistoryResponse> {
    return this.request<AssistantHistoryResponse>('GET', `/api/assistant/history?limit=${limit}`);
  }

  clearAssistantHistory(): Promise<OkResponse> {
    return this.request<OkResponse>('DELETE', '/api/assistant/history');
  }

  listScheduled(status?: ScheduledStatus): Promise<ScheduledListResponse> {
    const suffix = status ? `?status=${encodeURIComponent(status)}` : '';
    return this.request<ScheduledListResponse>('GET', `/api/scheduled${suffix}`);
  }

  createScheduled(payload: CreateScheduledRequest): Promise<ScheduledItemResponse> {
    return this.request<ScheduledItemResponse>('POST', '/api/scheduled', payload);
  }

  updateScheduled(id: string, payload: UpdateScheduledRequest): Promise<ScheduledItemResponse> {
    return this.request<ScheduledItemResponse>(
      'PATCH',
      `/api/scheduled/${encodeURIComponent(id)}`,
      payload,
    );
  }

  cancelScheduled(id: string): Promise<ScheduledItemResponse> {
    return this.request<ScheduledItemResponse>(
      'DELETE',
      `/api/scheduled/${encodeURIComponent(id)}`,
    );
  }

  listApprovals(status?: ApprovalStatus): Promise<ApprovalsListResponse> {
    const suffix = status ? `?status=${encodeURIComponent(status)}` : '';
    return this.request<ApprovalsListResponse>('GET', `/api/approvals${suffix}`);
  }

  approveDraft(id: string, payload: ApproveDraftRequest = {}): Promise<ApproveDraftResponse> {
    return this.request<ApproveDraftResponse>(
      'POST',
      `/api/approvals/${encodeURIComponent(id)}/approve`,
      payload,
      25_000,
    );
  }

  rejectDraft(id: string): Promise<ApprovalItemResponse> {
    return this.request<ApprovalItemResponse>(
      'POST',
      `/api/approvals/${encodeURIComponent(id)}/reject`,
    );
  }

  getSettings(): Promise<SettingsResponse> {
    return this.request<SettingsResponse>('GET', '/api/settings');
  }

  updateBusyMode(patch: Partial<BusyModeSettings>): Promise<BusyModeUpdateResponse> {
    return this.request<BusyModeUpdateResponse>('PUT', '/api/settings/busy', patch);
  }

  updateGuardrails(patch: Partial<GuardrailSettings>): Promise<GuardrailsUpdateResponse> {
    return this.request<GuardrailsUpdateResponse>('PUT', '/api/settings/guardrails', patch);
  }

  createSafetyRule(payload: CreateSafetyRuleRequest): Promise<SafetyRuleItemResponse> {
    return this.request<SafetyRuleItemResponse>('POST', '/api/settings/rules', payload);
  }

  deleteSafetyRule(id: string): Promise<OkResponse> {
    return this.request<OkResponse>('DELETE', `/api/settings/rules/${encodeURIComponent(id)}`);
  }

  registerPushToken(payload: RegisterPushTokenRequest): Promise<OkResponse> {
    return this.request<OkResponse>('POST', '/api/devices/push-token', payload);
  }
}

export const apiClient = new WhatSAIApiClient();
