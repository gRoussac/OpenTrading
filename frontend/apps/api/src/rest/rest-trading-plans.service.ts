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

export interface TradingPlan {
  id: number;
  symbol: string;
  user_id: string;
  direction: string;
  entry: string;
  targets: string[];
  invalidation: string;
  timing: string;
  content: string;
  screenshot_json?: PatternScreenshotPayload | null;
  created_at: string;
}

export interface CreateTradingPlanPayload {
  symbol: string;
  direction: string;
  entry: string;
  targets: string[];
  invalidation: string;
  timing: string;
  screenshot_json?: PatternScreenshotPayload | null;
}

export interface ListTradingPlansResponse {
  trading_plans: TradingPlan[];
}

/** RestTradingPlansService — public API. */
@Injectable()
export class RestTradingPlansService {
  private readonly logger = new Logger(RestTradingPlansService.name);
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
  ): Promise<ListTradingPlansResponse> {
    const headers = ACCEPT_JSON_HEADERS;
    const params: Record<string, string> = {
      user_id: `eq.${userId}`,
      order: 'created_at.desc',
    };
    if (symbol) {
      params.symbol = `eq.${symbol}`;
    }
    const query = new URLSearchParams(params).toString();
    const url = `${this.restBaseUrl}/trading_plans?${query}`;
    try {
      const response = await firstValueFrom(
        this.http.get<Record<string, unknown>[]>(url, {
          headers,
          proxy: false,
        }),
      );
      const list = Array.isArray(response.data) ? response.data : [];
      return {
        trading_plans: list.map((row) => this.normalizePlan(row)),
      };
    } catch (error) {
      this.logger.error(
        'List trading plans error:',
        (error as { response?: { data?: unknown } })?.response?.data ?? error,
      );
      throw error;
    }
  }

  /** Returns . */
  async get(id: number, userId: string): Promise<TradingPlan | null> {
    const headers = ACCEPT_JSON_HEADERS;
    const params = new URLSearchParams({
      id: `eq.${id}`,
      user_id: `eq.${userId}`,
    }).toString();
    const url = `${this.restBaseUrl}/trading_plans?${params}`;
    try {
      const response = await firstValueFrom(
        this.http.get<Record<string, unknown>[]>(url, {
          headers,
          proxy: false,
        }),
      );
      const list = Array.isArray(response.data) ? response.data : [];
      return list.length > 0 ? this.normalizePlan(list[0]) : null;
    } catch (error) {
      this.logger.error(
        `Get trading plan ${id} error:`,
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
    const url = `${this.restBaseUrl}/trading_plans?${params}`;
    try {
      await firstValueFrom(this.http.delete(url, { headers, proxy: false }));
    } catch (error) {
      this.logger.error(
        `Delete trading plan ${id} error:`,
        (error as { response?: { data?: unknown } })?.response?.data ?? error,
      );
      throw error;
    }
  }

  private normalizePlan(row: Record<string, unknown>): TradingPlan {
    const screenshot_json = normalizePatternScreenshot(row.screenshot_json);
    return {
      id: Number(row.id),
      symbol: String(row.symbol ?? ''),
      user_id: String(row.user_id ?? ''),
      direction: String(row.direction ?? ''),
      entry: String(row.entry ?? ''),
      targets: Array.isArray(row.targets) ? (row.targets as string[]) : [],
      invalidation: String(row.invalidation ?? ''),
      timing: String(row.timing ?? ''),
      content: String(row.content ?? ''),
      screenshot_json,
      created_at: String(row.created_at ?? ''),
    };
  }

  private formatContent(p: CreateTradingPlanPayload): string {
    const payload = {
      direction: p.direction.trim(),
      entry: p.entry.trim(),
      targets: p.targets,
      invalidation: p.invalidation.trim(),
      timing: p.timing.trim(),
    };
    return `\`\`\`json\n${JSON.stringify(payload, null, 2)}\n\`\`\``;
  }

  /** Creates . */
  async create(
    userId: string,
    payload: CreateTradingPlanPayload,
  ): Promise<TradingPlan> {
    const headers = RETURN_HEADERS;
    const url = `${this.restBaseUrl}/trading_plans`;
    const body: Record<string, unknown> = {
      symbol: payload.symbol,
      user_id: userId,
      direction: payload.direction,
      entry: payload.entry,
      targets: payload.targets,
      invalidation: payload.invalidation,
      timing: payload.timing,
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
        throw new Error('PostgREST did not return created trading plan');
      }
      return this.normalizePlan(list[0]);
    } catch (error) {
      this.logger.error(
        'Create trading plan error:',
        (error as { response?: { data?: unknown } })?.response?.data ?? error,
      );
      throw error;
    }
  }
}
