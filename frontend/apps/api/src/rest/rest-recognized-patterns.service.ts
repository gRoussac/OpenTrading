// Copyright (c) 2026 Interchouette-ITC
// SPDX-License-Identifier: BUSL-1.1

import { Injectable, Logger } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { RestConfigService } from '../config/rest-config.service';
import {
  normalizePatternScreenshot,
  type PatternScreenshotPayload,
} from './pattern-screenshot';
import { ACCEPT_JSON_HEADERS, RETURN_HEADERS } from './rest-headers';

export interface DetectedPatternPayload {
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

export interface PatternPayload {
  patterns: DetectedPatternPayload[];
}

export interface RecognizedPattern {
  id: number;
  symbol: string;
  user_id: string;
  pattern_name: string;
  bias: string;
  patterns_json: PatternPayload;
  screenshot_json?: PatternScreenshotPayload | null;
  content: string;
  created_at: string;
}

export interface CreateRecognizedPatternPayload {
  symbol: string;
  pattern_name: string;
  bias: string;
  patterns_json: PatternPayload;
  screenshot_json?: PatternScreenshotPayload | null;
}

export interface ListRecognizedPatternsResponse {
  recognized_patterns: RecognizedPattern[];
}

/** RestRecognizedPatternsService — public API. */
@Injectable()
export class RestRecognizedPatternsService {
  private readonly logger = new Logger(RestRecognizedPatternsService.name);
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
  ): Promise<ListRecognizedPatternsResponse> {
    const headers = ACCEPT_JSON_HEADERS;
    const params: Record<string, string> = {
      user_id: `eq.${userId}`,
      order: 'created_at.desc',
    };
    if (symbol) {
      params.symbol = `eq.${symbol}`;
    }
    const query = new URLSearchParams(params).toString();
    const url = `${this.restBaseUrl}/recognized_patterns?${query}`;
    try {
      const response = await firstValueFrom(
        this.http.get<Record<string, unknown>[]>(url, {
          headers,
          proxy: false,
        }),
      );
      const list = Array.isArray(response.data) ? response.data : [];
      return {
        recognized_patterns: list.map((row) => this.normalizePattern(row)),
      };
    } catch (error) {
      this.logger.error(
        'List recognized patterns error:',
        (error as { response?: { data?: unknown } })?.response?.data ?? error,
      );
      throw error;
    }
  }

  /** Returns . */
  async get(id: number, userId: string): Promise<RecognizedPattern | null> {
    const headers = ACCEPT_JSON_HEADERS;
    const params = new URLSearchParams({
      id: `eq.${id}`,
      user_id: `eq.${userId}`,
    }).toString();
    const url = `${this.restBaseUrl}/recognized_patterns?${params}`;
    try {
      const response = await firstValueFrom(
        this.http.get<Record<string, unknown>[]>(url, {
          headers,
          proxy: false,
        }),
      );
      const list = Array.isArray(response.data) ? response.data : [];
      return list.length > 0 ? this.normalizePattern(list[0]) : null;
    } catch (error) {
      this.logger.error(
        `Get recognized pattern ${id} error:`,
        (error as { response?: { data?: unknown } })?.response?.data ?? error,
      );
      throw error;
    }
  }

  /** Deletes . */
  async delete(id: number, userId: string): Promise<void> {
    const headers = ACCEPT_JSON_HEADERS;
    const params = new URLSearchParams({
      id: `eq.${id}`,
      user_id: `eq.${userId}`,
    }).toString();
    const url = `${this.restBaseUrl}/recognized_patterns?${params}`;
    try {
      await firstValueFrom(this.http.delete(url, { headers, proxy: false }));
    } catch (error) {
      this.logger.error(
        `Delete recognized pattern ${id} error:`,
        (error as { response?: { data?: unknown } })?.response?.data ?? error,
      );
      throw error;
    }
  }

  private normalizePattern(row: Record<string, unknown>): RecognizedPattern {
    const patternsRaw = row.patterns_json;
    const patterns_json: PatternPayload =
      patternsRaw &&
      typeof patternsRaw === 'object' &&
      Array.isArray((patternsRaw as PatternPayload).patterns)
        ? (patternsRaw as PatternPayload)
        : { patterns: [] };
    const screenshot_json = normalizePatternScreenshot(row.screenshot_json);
    return {
      id: Number(row.id),
      symbol: String(row.symbol ?? ''),
      user_id: String(row.user_id ?? ''),
      pattern_name: String(row.pattern_name ?? ''),
      bias: String(row.bias ?? ''),
      patterns_json,
      screenshot_json,
      content: String(row.content ?? ''),
      created_at: String(row.created_at ?? ''),
    };
  }

  private formatContent(p: CreateRecognizedPatternPayload): string {
    const first = p.patterns_json.patterns[0];
    const lines = [`Pattern: ${p.pattern_name}`, `Bias: ${p.bias}`];
    if (first?.comment?.trim()) {
      lines.push(first.comment.trim());
    }
    return lines.join('\n');
  }

  /** Creates . */
  async create(
    userId: string,
    payload: CreateRecognizedPatternPayload,
  ): Promise<RecognizedPattern> {
    const headers = RETURN_HEADERS;
    const url = `${this.restBaseUrl}/recognized_patterns`;
    const body: Record<string, unknown> = {
      symbol: payload.symbol,
      user_id: userId,
      pattern_name: payload.pattern_name,
      bias: payload.bias,
      patterns_json: payload.patterns_json,
      content: this.formatContent(payload),
    };
    if (payload.screenshot_json) {
      body.screenshot_json = payload.screenshot_json;
    }
    try {
      const response = await firstValueFrom(
        this.http.post<Record<string, unknown>[]>(url, body, {
          headers,
          proxy: false,
        }),
      );
      const list = Array.isArray(response.data) ? response.data : [];
      if (list.length === 0) {
        throw new Error('PostgREST did not return created recognized pattern');
      }
      return this.normalizePattern(list[0]);
    } catch (error) {
      this.logger.error(
        'Create recognized pattern error:',
        (error as { response?: { data?: unknown } })?.response?.data ?? error,
      );
      throw error;
    }
  }
}
