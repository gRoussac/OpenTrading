// Copyright (c) 2026 Interchouette-ITC
// SPDX-License-Identifier: BUSL-1.1

import { Injectable, Logger } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { RestConfigService } from '../config/rest-config.service';
import { MarketsService } from '../markets/markets.service';
import { ACCEPT_JSON_HEADERS, RETURN_HEADERS } from './rest-headers';
import { COLOR_INDEX_MAX, COLOR_INDEX_MIN } from '../config/constants';

export interface WatchlistItem {
  id: number;
  user_id: string;
  symbol: string;
  exchange_id: number;
  exchange: string;
  market_type?: string;
  list_id?: number;
  created_at: string;
}

export interface WatchlistList {
  id: number;
  user_id: string;
  name: string;
  color_index: number;
  created_at: string;
}

export interface WatchlistListWithItems extends WatchlistList {
  items: WatchlistItem[];
}

export interface WatchlistResponse {
  lists: WatchlistListWithItems[];
}

interface WatchlistListRow {
  id: number;
  user_id: string;
  name: string;
  color_index: number;
  created_at: string;
  watchlists?: WatchlistItemRow[];
}

interface WatchlistItemRow {
  id: number;
  user_id: string;
  symbol: string;
  exchange_id: number;
  market_type?: string;
  list_id: number | null;
  created_at: string;
}

const DEFAULT_MARKET_TYPE = 'spot';

const MAX_LISTS_PER_USER = 5;

const DEFAULT_LIST_NAME = 'Default List';
const DEFAULT_LIST_SYMBOLS = [
  { symbol: 'BTCUSDT', exchange_id: 1 },
  { symbol: 'BTCUSDT', exchange_id: 3 },
  { symbol: 'BTCUSDT', exchange_id: 2 },
  { symbol: 'ETHUSDT', exchange_id: 1 },
  { symbol: 'SOLUSDT', exchange_id: 2 },
] as const;

function normalizeMarketType(value: string | null | undefined): string {
  const normalized = (value || '').trim().toLowerCase();
  if (normalized === 'perpetual' || normalized === 'perp') {
    return 'perpetual';
  }
  return DEFAULT_MARKET_TYPE;
}

function itemRowToWatchlistItem(
  row: WatchlistItemRow,
  getLabel: (id: number) => string,
): WatchlistItem {
  return {
    id: row.id,
    user_id: row.user_id,
    symbol: row.symbol,
    exchange_id: row.exchange_id,
    exchange: getLabel(row.exchange_id),
    market_type: normalizeMarketType(row.market_type),
    list_id: row.list_id ?? undefined,
    created_at: row.created_at,
  };
}

/** RestWatchlistService — public API. */
@Injectable()
export class RestWatchlistService {
  private readonly logger = new Logger(RestWatchlistService.name);
  private readonly restBaseUrl = this.restConfigService.getBaseUrl();

  /** Wires Nest-injected collaborators for this provider. */
  constructor(
    private readonly http: HttpService,
    private readonly restConfigService: RestConfigService,
    private readonly marketsService: MarketsService,
  ) {}

  /** Returns the caller watchlist rows from PostgREST. */
  async getWatchlist(userId: string): Promise<WatchlistResponse> {
    const response = await this.fetchWatchlistRows(userId);
    if (response.lists.length === 0) {
      await this.ensureDefaultWatchlist(userId);
      return this.fetchWatchlistRows(userId);
    }
    return response;
  }

  private async fetchWatchlistRows(userId: string): Promise<WatchlistResponse> {
    await this.marketsService.getExchanges();
    const getLabel = (id: number) => this.marketsService.getExchangeLabel(id);
    const headers = ACCEPT_JSON_HEADERS;
    const params = new URLSearchParams({
      user_id: `eq.${userId}`,
      order: 'created_at.asc',
      select: '*,watchlists(*)',
    }).toString();
    const url = `${this.restBaseUrl}/watchlist_lists?${params}`;
    try {
      const response = await firstValueFrom(
        this.http.get<WatchlistListRow[]>(url, { headers, proxy: false }),
      );
      const rows = Array.isArray(response.data) ? response.data : [];
      const lists: WatchlistListWithItems[] = rows.map((list) => {
        const items = (list.watchlists ?? [])
          .sort(
            (a, b) =>
              new Date(a.created_at).getTime() -
              new Date(b.created_at).getTime(),
          )
          .map((row) => itemRowToWatchlistItem(row, getLabel));
        return {
          id: list.id,
          user_id: list.user_id,
          name: list.name,
          color_index: list.color_index,
          created_at: list.created_at,
          items,
        };
      });
      return { lists };
    } catch (error) {
      this.logger.error(
        'Get watchlist error:',
        (error as { response?: { data?: unknown } })?.response?.data ?? error,
      );
      throw error;
    }
  }

  private async ensureDefaultWatchlist(userId: string): Promise<void> {
    const existing = await this.getWatchlistLists(userId);
    if (existing.length > 0) {
      return;
    }
    try {
      const list = await this.createList(userId, DEFAULT_LIST_NAME, 0);
      for (const { symbol, exchange_id } of DEFAULT_LIST_SYMBOLS) {
        await this.addSymbol(userId, symbol, exchange_id, list.id);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (
        message.includes('Color index already in use') ||
        message.includes('unique') ||
        message.includes('duplicate')
      ) {
        return;
      }
      throw error;
    }
  }

  /** Returns watchlist list metadata from PostgREST. */
  async getWatchlistLists(userId: string): Promise<WatchlistList[]> {
    const headers = ACCEPT_JSON_HEADERS;
    const params = new URLSearchParams({
      user_id: `eq.${userId}`,
      order: 'created_at.asc',
    }).toString();
    const url = `${this.restBaseUrl}/watchlist_lists?${params}`;
    try {
      const response = await firstValueFrom(
        this.http.get<WatchlistListRow[]>(url, { headers, proxy: false }),
      );
      const rows = Array.isArray(response.data) ? response.data : [];
      return rows.map((r) => ({
        id: r.id,
        user_id: r.user_id,
        name: r.name,
        color_index: r.color_index,
        created_at: r.created_at,
      }));
    } catch (error) {
      this.logger.error(
        'Get watchlist lists error:',
        (error as { response?: { data?: unknown } })?.response?.data ?? error,
      );
      throw error;
    }
  }

  /** Creates list. */
  async createList(
    userId: string,
    name: string,
    colorIndex: number,
  ): Promise<WatchlistList> {
    if (colorIndex < COLOR_INDEX_MIN || colorIndex > COLOR_INDEX_MAX) {
      throw new Error(
        `color_index must be between ${COLOR_INDEX_MIN} and ${COLOR_INDEX_MAX}`,
      );
    }
    const lists = await this.getWatchlistLists(userId);
    if (lists.length >= MAX_LISTS_PER_USER) {
      throw new Error(`Maximum ${MAX_LISTS_PER_USER} lists per user`);
    }
    const colorInUse = lists.some((l) => l.color_index === colorIndex);
    if (colorInUse) {
      throw new Error('Color index already in use');
    }
    const headers = RETURN_HEADERS;
    const url = `${this.restBaseUrl}/watchlist_lists`;
    const response = await firstValueFrom(
      this.http.post<WatchlistListRow[]>(
        url,
        { user_id: userId, name, color_index: colorIndex },
        { headers, proxy: false },
      ),
    );
    const rows = Array.isArray(response.data) ? response.data : [];
    if (rows.length === 0) throw new Error('PostgREST returned no list');
    const r = rows[0];
    return {
      id: r.id,
      user_id: r.user_id,
      name: r.name,
      color_index: r.color_index,
      created_at: r.created_at,
    };
  }

  /** Deletes list. */
  async deleteList(userId: string, listId: number): Promise<void> {
    const params = new URLSearchParams({
      id: `eq.${listId}`,
      user_id: `eq.${userId}`,
    }).toString();
    const url = `${this.restBaseUrl}/watchlist_lists?${params}`;
    try {
      await firstValueFrom(
        this.http.delete(url, {
          headers: ACCEPT_JSON_HEADERS,
          proxy: false,
        }),
      );
    } catch (error) {
      this.logger.error(
        'Delete list error:',
        (error as { response?: { data?: unknown } })?.response?.data ?? error,
      );
      throw error;
    }
  }

  /** Adds symbol. */
  async addSymbol(
    userId: string,
    symbol: string,
    exchangeId: number,
    listId: number,
    marketType: string = DEFAULT_MARKET_TYPE,
  ): Promise<WatchlistItem> {
    const normalizedMarketType = normalizeMarketType(marketType);
    const lists = await this.getWatchlistLists(userId);
    if (!lists.some((l) => l.id === listId)) {
      throw new Error('List not found');
    }
    const listParams = new URLSearchParams({
      user_id: `eq.${userId}`,
      symbol: `eq.${symbol.toUpperCase()}`,
      exchange_id: `eq.${exchangeId}`,
      list_id: `eq.${listId}`,
      market_type: `eq.${normalizedMarketType}`,
    }).toString();
    const existing = await firstValueFrom(
      this.http.get<WatchlistItemRow[]>(
        `${this.restBaseUrl}/watchlists?${listParams}`,
        { headers: ACCEPT_JSON_HEADERS, proxy: false },
      ),
    ).then((r) => (Array.isArray(r.data) ? r.data : []));
    if (existing.length > 0) {
      throw new Error('Symbol already in watchlist');
    }
    const headers = RETURN_HEADERS;
    const response = await firstValueFrom(
      this.http.post<WatchlistItemRow[]>(
        `${this.restBaseUrl}/watchlists`,
        {
          user_id: userId,
          symbol: symbol.toUpperCase(),
          exchange_id: exchangeId,
          list_id: listId,
          market_type: normalizedMarketType,
        },
        { headers, proxy: false },
      ),
    );
    const rows = Array.isArray(response.data) ? response.data : [];
    if (rows.length === 0) throw new Error('PostgREST returned no item');
    await this.marketsService.getExchanges();
    const getLabel = (id: number) => this.marketsService.getExchangeLabel(id);
    return itemRowToWatchlistItem(rows[0], getLabel);
  }

  /** Removes symbol. */
  async removeSymbol(
    userId: string,
    symbol: string,
    exchangeId: number,
    listId: number,
    marketType: string = DEFAULT_MARKET_TYPE,
  ): Promise<void> {
    const normalizedMarketType = normalizeMarketType(marketType);
    const params = new URLSearchParams({
      user_id: `eq.${userId}`,
      symbol: `eq.${symbol.toUpperCase()}`,
      exchange_id: `eq.${exchangeId}`,
      list_id: `eq.${listId}`,
      market_type: `eq.${normalizedMarketType}`,
    }).toString();
    const url = `${this.restBaseUrl}/watchlists?${params}`;
    try {
      await firstValueFrom(
        this.http.delete(url, {
          headers: ACCEPT_JSON_HEADERS,
          proxy: false,
        }),
      );
    } catch (error) {
      this.logger.error(
        'Remove symbol error:',
        (error as { response?: { data?: unknown } })?.response?.data ?? error,
      );
      throw error;
    }
  }
}
