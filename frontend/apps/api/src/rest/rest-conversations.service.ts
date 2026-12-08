// Copyright (c) 2026 Interchouette-ITC
// SPDX-License-Identifier: BUSL-1.1

import { Injectable, Logger } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { RestConfigService } from '../config/rest-config.service';
import {
  ACCEPT_JSON_HEADERS,
  JSON_HEADERS,
  RETURN_HEADERS,
} from './rest-headers';

export interface ConversationMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
  llmModel?: string;
  llmTrace?: Array<{ phase: string; model: string }>;
  llmTraceStates?: Array<{
    phase: string;
    model: string;
    state: 'thinking' | 'answered';
    inputTokens?: number;
    usageInputTokens?: number;
  }>;
  hasPlan?: boolean;
  plan?: {
    direction: string;
    entry: string;
    targets: string[];
    invalidation: string;
    timing: string;
  };
  hasPattern?: boolean;
  pattern?: StoredPatternPayload;
  patternScreenshot?: StoredPatternScreenshot;
  patternScreenshotRich?: StoredPatternScreenshot;
  patternScreenshotAi?: StoredPatternScreenshot;
}

export interface Conversation {
  id: number;
  symbol: string;
  user_id: string;
  provider: string;
  model?: string;
  messages: ConversationMessage[];
  created_at: string;
  updated_at: string;
}

export interface ListConversationsResponse {
  conversations: Conversation[];
}

interface StoredPlanPayload {
  direction: string;
  entry: string;
  targets: string[];
  invalidation: string;
  timing: string;
}

interface StoredDetectedPattern {
  id?: string;
  name?: string;
  bias?: string;
  confidence?: number;
  breakout_direction?: string;
  start_time?: number;
  end_time?: number;
  levels?: Array<{ label?: string; price?: number }>;
  targets?: number[];
  invalidation?: number;
  lines?: Array<{
    label?: string;
    fromTime?: number;
    fromPrice?: number;
    toTime?: number;
    toPrice?: number;
  }>;
  comment?: string;
}

interface StoredPatternPayload {
  patterns: StoredDetectedPattern[];
}

interface StoredPatternScreenshot {
  label: string;
  dataUrl: string;
  mimeType?: 'image/png' | 'image/svg+xml';
}

interface ConversationMessageRow {
  id?: number;
  role: string;
  content: string;
  created_at?: string;
  request_plan?: boolean;
  sentiment?: string;
  timeframe?: string;
  has_plan?: boolean;
  plan_json?: StoredPlanPayload | null;
  has_pattern?: boolean;
  pattern_json?: StoredPatternPayload | null;
  pattern_screenshot_json?: StoredPatternScreenshot | null;
  pattern_screenshot_rich_json?: StoredPatternScreenshot | null;
  pattern_screenshot_ai_json?: StoredPatternScreenshot | null;
  llm_model?: string | null;
  llm_trace?: LlmTraceStored | null;
}

interface LlmTraceStored {
  trace?: Array<{ phase: string; model: string }>;
  traceStates?: Array<{
    phase: string;
    model: string;
    state: 'thinking' | 'answered';
    inputTokens?: number;
    usageInputTokens?: number;
  }>;
}

interface ConversationRow {
  id: number;
  symbol: string;
  user_id: string;
  provider: string;
  model?: string;
  created_at: string;
  updated_at: string;
  conversation_messages?: ConversationMessageRow[];
}

function parseLlmTrace(
  raw: LlmTraceStored | null | undefined,
): Pick<ConversationMessage, 'llmTrace' | 'llmTraceStates'> {
  if (!raw || typeof raw !== 'object') {
    return {};
  }
  const out: Pick<ConversationMessage, 'llmTrace' | 'llmTraceStates'> = {};
  if (Array.isArray(raw.traceStates) && raw.traceStates.length > 0) {
    out.llmTraceStates = raw.traceStates;
  }
  if (Array.isArray(raw.trace) && raw.trace.length > 0) {
    out.llmTrace = raw.trace;
  }
  return out;
}

function serializeLlmTrace(
  msg: ConversationMessage,
): LlmTraceStored | undefined {
  const hasTrace = (msg.llmTrace?.length ?? 0) > 0;
  const hasStates = (msg.llmTraceStates?.length ?? 0) > 0;
  if (!hasTrace && !hasStates) {
    return undefined;
  }
  return {
    ...(hasTrace ? { trace: msg.llmTrace } : {}),
    ...(hasStates ? { traceStates: msg.llmTraceStates } : {}),
  };
}

function parseStoredPlan(
  raw: StoredPlanPayload | null | undefined,
): ConversationMessage['plan'] | undefined {
  if (!raw || typeof raw !== 'object') {
    return undefined;
  }
  const { direction, entry, targets, invalidation, timing } = raw;
  if (
    typeof direction !== 'string' ||
    typeof entry !== 'string' ||
    !Array.isArray(targets) ||
    typeof invalidation !== 'string' ||
    typeof timing !== 'string' ||
    !timing.trim()
  ) {
    return undefined;
  }
  return {
    direction,
    entry,
    targets: targets.map(String),
    invalidation,
    timing,
  };
}

function parseStoredPattern(
  raw: StoredPatternPayload | null | undefined,
): ConversationMessage['pattern'] | undefined {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.patterns)) {
    return undefined;
  }
  return { patterns: raw.patterns };
}

function parseStoredPatternScreenshot(
  raw: StoredPatternScreenshot | null | undefined,
): ConversationMessage['patternScreenshot'] | undefined {
  if (!raw || typeof raw !== 'object') {
    return undefined;
  }
  const { label, dataUrl, mimeType } = raw;
  if (
    typeof label !== 'string' ||
    typeof dataUrl !== 'string' ||
    !dataUrl.trim()
  ) {
    return undefined;
  }
  const resolvedMimeType =
    mimeType === 'image/svg+xml' || mimeType === 'image/png'
      ? mimeType
      : dataUrl.startsWith('data:image/svg+xml')
        ? 'image/svg+xml'
        : 'image/png';
  return { label, dataUrl, mimeType: resolvedMimeType };
}

function mapMessageRow(m: ConversationMessageRow): ConversationMessage {
  const traceFields = parseLlmTrace(m.llm_trace);
  const plan = parseStoredPlan(m.plan_json);
  const pattern = parseStoredPattern(m.pattern_json);
  const patternScreenshot = parseStoredPatternScreenshot(
    m.pattern_screenshot_json,
  );
  const patternScreenshotRich = parseStoredPatternScreenshot(
    m.pattern_screenshot_rich_json,
  );
  const patternScreenshotAi = parseStoredPatternScreenshot(
    m.pattern_screenshot_ai_json,
  );
  return {
    role: (m.role as 'system' | 'user' | 'assistant') || 'user',
    content: m.content ?? '',
    ...(m.llm_model?.trim() ? { llmModel: m.llm_model.trim() } : {}),
    ...traceFields,
    ...(plan ? { plan, hasPlan: true } : m.has_plan ? { hasPlan: true } : {}),
    ...(pattern
      ? { pattern, hasPattern: true }
      : m.has_pattern
        ? { hasPattern: true }
        : {}),
    ...(patternScreenshot ? { patternScreenshot } : {}),
    ...(patternScreenshotRich ? { patternScreenshotRich } : {}),
    ...(patternScreenshotAi ? { patternScreenshotAi } : {}),
  };
}

function mapRowToConversation(row: ConversationRow): Conversation {
  const messages: ConversationMessage[] = Array.isArray(
    row.conversation_messages,
  )
    ? row.conversation_messages
        .sort(
          (a, b) =>
            new Date(a.created_at ?? 0).getTime() -
            new Date(b.created_at ?? 0).getTime(),
        )
        .map(mapMessageRow)
    : [];
  return {
    id: row.id,
    symbol: row.symbol,
    user_id: row.user_id,
    provider: row.provider,
    model: row.model ?? undefined,
    messages,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

const SELECT_CONV =
  '*,conversation_messages(id,role,content,created_at,request_plan,sentiment,timeframe,has_plan,plan_json,has_pattern,pattern_json,pattern_screenshot_json,pattern_screenshot_rich_json,pattern_screenshot_ai_json,llm_model,llm_trace)';

/** RestConversationsService — public API. */
@Injectable()
export class RestConversationsService {
  private readonly logger = new Logger(RestConversationsService.name);
  private readonly restBaseUrl = this.restConfigService.getBaseUrl();

  /** Wires Nest-injected collaborators for this provider. */
  constructor(
    private readonly http: HttpService,
    private readonly restConfigService: RestConfigService,
  ) {}

  /** Lists . */
  async list(
    userId: string,
    symbol?: string,
  ): Promise<ListConversationsResponse> {
    const headers = ACCEPT_JSON_HEADERS;
    const params: Record<string, string> = {
      user_id: `eq.${userId}`,
      order: 'updated_at.desc',
      select: SELECT_CONV,
    };
    if (symbol) params.symbol = `eq.${symbol}`;
    const query = new URLSearchParams(params).toString();
    const url = `${this.restBaseUrl}/conversations?${query}`;
    try {
      const response = await firstValueFrom(
        this.http.get<ConversationRow[]>(url, { headers, proxy: false }),
      );
      const rows = Array.isArray(response.data) ? response.data : [];
      return {
        conversations: rows.map(mapRowToConversation),
      };
    } catch (error) {
      this.logger.error(
        'List conversations error:',
        (error as { response?: { data?: unknown } })?.response?.data ?? error,
      );
      throw error;
    }
  }

  /** Returns . */
  async get(id: number, userId: string): Promise<Conversation | null> {
    const headers = ACCEPT_JSON_HEADERS;
    const params = new URLSearchParams({
      id: `eq.${id}`,
      user_id: `eq.${userId}`,
      select: SELECT_CONV,
    }).toString();
    const url = `${this.restBaseUrl}/conversations?${params}`;
    try {
      const response = await firstValueFrom(
        this.http.get<ConversationRow[]>(url, { headers, proxy: false }),
      );
      const rows = Array.isArray(response.data) ? response.data : [];
      return rows.length > 0 ? mapRowToConversation(rows[0]) : null;
    } catch (error) {
      this.logger.error(
        `Get conversation ${id} error:`,
        (error as { response?: { data?: unknown } })?.response?.data ?? error,
      );
      throw error;
    }
  }

  /** Creates . */
  async create(
    userId: string,
    symbol: string,
    messages: ConversationMessage[] = [],
    provider?: string,
    model?: string,
  ): Promise<Conversation> {
    const trimmedSymbol = symbol.trim();
    const existing = await this.list(userId, trimmedSymbol);
    if (existing.conversations.length > 0) {
      return existing.conversations[0];
    }
    const headers = RETURN_HEADERS;
    const body: Record<string, unknown> = {
      symbol: trimmedSymbol,
      user_id: userId,
      provider: provider?.trim() || 'ollama',
    };
    if (model?.trim()) body.model = model.trim();
    const url = `${this.restBaseUrl}/conversations`;
    let convId: number;
    try {
      const response = await firstValueFrom(
        this.http.post<ConversationRow[]>(url, body, {
          headers,
          proxy: false,
        }),
      );
      const rows = Array.isArray(response.data) ? response.data : [];
      if (rows.length === 0) {
        throw new Error('PostgREST returned no conversation');
      }
      convId = rows[0].id;
    } catch (error) {
      const err = error as {
        response?: { status?: number; data?: { code?: string } };
      };
      if (
        err.response?.status === 409 &&
        err.response?.data?.code === '23505'
      ) {
        const raced = await this.list(userId, trimmedSymbol);
        if (raced.conversations.length > 0) {
          return raced.conversations[0];
        }
      }
      this.logger.error(
        'Create conversation error:',
        (error as { response?: { data?: unknown } })?.response?.data ?? error,
      );
      throw error;
    }
    for (const msg of messages) {
      await this.insertMessage(convId, msg);
    }
    const created = await this.get(convId, userId);
    if (!created) throw new Error('Conversation not found after create');
    return created;
  }

  private async insertMessage(
    conversationId: number,
    msg: ConversationMessage,
  ): Promise<void> {
    const headers = JSON_HEADERS;
    const url = `${this.restBaseUrl}/conversation_messages`;
    const llm_trace = serializeLlmTrace(msg);
    const body: Record<string, unknown> = {
      conversation_id: conversationId,
      role: msg.role,
      content: msg.content ?? '',
    };
    if (msg.llmModel?.trim()) {
      body.llm_model = msg.llmModel.trim();
    }
    if (llm_trace) {
      body.llm_trace = llm_trace;
    }
    if (msg.plan) {
      body.plan_json = msg.plan;
      body.has_plan = true;
    } else if (msg.hasPlan) {
      body.has_plan = true;
    }
    if (msg.pattern) {
      body.pattern_json = msg.pattern;
      body.has_pattern = true;
    } else if (msg.hasPattern) {
      body.has_pattern = true;
    }
    if (msg.patternScreenshot) {
      body.pattern_screenshot_json = msg.patternScreenshot;
    }
    if (msg.patternScreenshotRich) {
      body.pattern_screenshot_rich_json = msg.patternScreenshotRich;
    }
    if (msg.patternScreenshotAi) {
      body.pattern_screenshot_ai_json = msg.patternScreenshotAi;
    }
    await firstValueFrom(this.http.post(url, body, { headers, proxy: false }));
  }

  /** Append message. */
  async appendMessage(
    id: number,
    userId: string,
    msg: ConversationMessage,
    provider?: string,
    model?: string,
  ): Promise<Conversation> {
    const existing = await this.get(id, userId);
    if (!existing) {
      throw new Error('Conversation not found');
    }
    await this.patchConversationMetadata(id, userId, provider, model);
    await this.insertMessage(id, msg);
    const updated = await this.get(id, userId);
    if (!updated) throw new Error('Conversation not found after append');
    return updated;
  }

  /** Updates . */
  async update(
    id: number,
    userId: string,
    messages: ConversationMessage[] | undefined,
    provider?: string,
    model?: string,
  ): Promise<Conversation> {
    const existing = await this.get(id, userId);
    if (!existing) {
      throw new Error('Conversation not found');
    }
    await this.patchConversationMetadata(id, userId, provider, model);
    if (messages === undefined) {
      return (await this.get(id, userId)) ?? existing;
    }
    return this.replaceAllMessages(id, userId, messages);
  }

  private async patchConversationMetadata(
    id: number,
    userId: string,
    provider?: string,
    model?: string,
  ): Promise<void> {
    const patchBody: Record<string, unknown> = {};
    if (provider !== undefined) patchBody.provider = provider;
    if (model !== undefined) patchBody.model = model;
    if (Object.keys(patchBody).length === 0) {
      return;
    }
    const headers = JSON_HEADERS;
    const params = new URLSearchParams({
      id: `eq.${id}`,
      user_id: `eq.${userId}`,
    }).toString();
    await firstValueFrom(
      this.http.patch(
        `${this.restBaseUrl}/conversations?${params}`,
        patchBody,
        {
          headers,
          proxy: false,
        },
      ),
    );
  }

  private async fetchMessageIds(conversationId: number): Promise<number[]> {
    const headers = ACCEPT_JSON_HEADERS;
    const params = new URLSearchParams({
      conversation_id: `eq.${conversationId}`,
      select: 'id',
    }).toString();
    const url = `${this.restBaseUrl}/conversation_messages?${params}`;
    const response = await firstValueFrom(
      this.http.get<Array<{ id: number }>>(url, { headers, proxy: false }),
    );
    const rows = Array.isArray(response.data) ? response.data : [];
    return rows
      .map((row) => row.id)
      .filter((messageId): messageId is number => Number.isFinite(messageId));
  }

  private async replaceAllMessages(
    id: number,
    userId: string,
    messages: ConversationMessage[],
  ): Promise<Conversation> {
    const oldMessageIds = await this.fetchMessageIds(id);
    for (const msg of messages) {
      await this.insertMessage(id, msg);
    }
    if (oldMessageIds.length > 0) {
      const delParams = new URLSearchParams({
        id: `in.(${oldMessageIds.join(',')})`,
      }).toString();
      await firstValueFrom(
        this.http.delete(
          `${this.restBaseUrl}/conversation_messages?${delParams}`,
          {
            headers: ACCEPT_JSON_HEADERS,
            proxy: false,
          },
        ),
      );
    }
    const updated = await this.get(id, userId);
    if (!updated) throw new Error('Conversation not found after update');
    return updated;
  }

  /** Deletes . */
  async delete(id: number, userId: string): Promise<void> {
    const params = new URLSearchParams({
      id: `eq.${id}`,
      user_id: `eq.${userId}`,
    }).toString();
    const url = `${this.restBaseUrl}/conversations?${params}`;
    try {
      await firstValueFrom(
        this.http.delete(url, {
          headers: ACCEPT_JSON_HEADERS,
          proxy: false,
        }),
      );
    } catch (error) {
      this.logger.error(
        `Delete conversation ${id} error:`,
        (error as { response?: { data?: unknown } })?.response?.data ?? error,
      );
      throw error;
    }
  }
}
