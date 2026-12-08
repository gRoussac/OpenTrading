// Copyright (c) 2026 Interchouette-ITC
// SPDX-License-Identifier: BUSL-1.1

import { Injectable, inject, signal, computed, effect } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Observable, throwError, of, from, timer } from 'rxjs';
import { catchError, map, switchMap, tap, retry } from 'rxjs/operators';
import {
  WatchlistStreamService,
  type StreamComputedItem,
} from './watchlist-stream.service';
import { PriceWorkerService } from '../workers/price-worker.service';
import { WATCHLIST_FORCE_REST_MODE } from '../config/watchlist-mode.token';
import {
  API_PREFIX,
  STREAM_RECONNECT_INTERVAL_MS,
} from '../constants/api.constants';
import { DEFAULT_DETAIL_SELECTION } from '../constants/first-load.defaults';
import {
  DETAIL_SELECTION_STORAGE_KEY,
  WATCHLIST_ACTIVE_LIST_STORAGE_KEY,
} from '../constants/storage-keys';
import { ChartSelectionService } from '../chart/load/chart-selection.service';
import { bootDiagnostics } from '../shell/boot-diagnostics';
import {
  DEFAULT_MARKET_TYPE,
  normalizeMarketType,
  type MarketType,
} from './market-type.util';
import type { RawPriceItem } from '../workers/price-worker.types';

export interface WatchlistItem {
  symbol: string;
  exchange_id: number;
  exchange: string;
  market_type?: MarketType;
  list_id?: number;
  price: number;
  /** Exchange-provided price string when API sends it; used for display instead of formatting number. */
  priceDisplay?: string;
  /** Previous price before last update; used for character-level diff coloring. */
  previousPrice?: number;
  /** Undefined when price_at_utc_midnight is not yet available. */
  changeMidnight?: number;
  changePercentMidnight?: number;
  /** Undefined when rolling_24h_open is not yet available. */
  changeRolling24h?: number;
  changePercentRolling24h?: number;
  bidPrice?: number;
  askPrice?: number;
  /** Previous bid/ask before last update; used for segment diff coloring in detail. */
  previousBidPrice?: number;
  previousAskPrice?: number;
}

export interface WatchlistList {
  id: number;
  user_id: string;
  name: string;
  color_index: number;
  created_at: string;
}

export interface WatchlistListWithItems extends WatchlistList {
  items: {
    symbol: string;
    exchange_id: number;
    exchange: string;
    market_type?: string;
    list_id?: number;
  }[];
}

export interface WatchlistResponse {
  lists: WatchlistListWithItems[];
}

/** API can return camelCase or snake_case from backend */
export interface MarketData {
  symbol: string;
  price?: number;
  changeMidnight?: number;
  changePercentMidnight?: number;
  last_price?: number;
  price_change?: number;
  price_change_pct?: number;
  /** Price at UTC midnight (fixed). Not rolling 24h ago. */
  price_at_utc_midnight?: number;
  volume?: number;
}

/** Returns stored active list index, or null. */
function readActiveFromStorage(): number | null {
  const raw = localStorage.getItem(WATCHLIST_ACTIVE_LIST_STORAGE_KEY);
  if (raw === null) return null;
  const n = Number.parseInt(raw, 10);
  return Number.isNaN(n) ? null : n;
}

/** Loads watchlist lists/items and applies stream or REST price updates. */
@Injectable({
  providedIn: 'root',
})
export class WatchlistService {
  private readonly http = inject(HttpClient);
  private readonly watchlistStream = inject(WatchlistStreamService);
  private readonly priceWorker = inject(PriceWorkerService);
  private readonly chartSelection = inject(ChartSelectionService);
  private readonly forceRestMode =
    inject(WATCHLIST_FORCE_REST_MODE, {
      optional: true,
    }) ?? false;
  private readonly apiUrl = API_PREFIX;

  private readonly lists = signal<WatchlistList[]>([]);
  private readonly itemsByList = signal<Map<number, WatchlistItem[]>>(
    new Map(),
  );
  private readonly loading = signal(false);
  private readonly error = signal<string | null>(null);
  private readonly activeListId = signal<number | null>(null);
  /** Keys "symbol|exchange_id|market_type" received from the stream; used to gate detail GET. */
  private readonly symbolsReceivedFromStream = signal<Set<string>>(new Set());
  /** True after the first bootstrap getWatchlist subscription has been started. */
  private bootstrapStarted = false;

  /** Subscribes to stream results and connection-driven refresh mode. */
  constructor() {
    this.watchlistStream.results$.subscribe((computedItems) =>
      this.applyStreamResults(computedItems),
    );
    effect(() => {
      const c = this.watchlistStream.connected();
      if (c) {
        this.streamWasConnected = true;
        this.clearStreamFallback();
        this.stopPriceRefresh();
      } else if (this.streamWasConnected) {
        this.startPriceRefresh();
      }
    });
    this.ensureInitialized();
  }

  /** Loads watchlist data and starts the quote feed once per session (idempotent). */
  ensureInitialized(): void {
    if (this.bootstrapStarted || this.loading()) {
      return;
    }
    this.bootstrapStarted = true;
    this.getWatchlist().subscribe({
      error: () => {
        this.bootstrapStarted = false;
      },
    });
  }

  private clearStreamFallback(): void {
    if (this.streamFallbackTimeout != null) {
      clearTimeout(this.streamFallbackTimeout);
      this.streamFallbackTimeout = undefined;
    }
  }

  /** Schedule HTTP fallback if stream does not connect within STREAM_FALLBACK_DELAY_MS. */
  private scheduleStreamFallback(): void {
    this.clearStreamFallback();
    this.streamFallbackTimeout = setTimeout(() => {
      this.streamFallbackTimeout = undefined;
      if (!this.watchlistStream.connected()) {
        this.startPriceRefresh();
      }
    }, WatchlistService.STREAM_FALLBACK_DELAY_MS);
  }

  readonly watchlistLists = this.lists.asReadonly();
  readonly isLoading = this.loading.asReadonly();
  readonly errorState = this.error.asReadonly();
  readonly currentActiveListId = this.activeListId.asReadonly();

  readonly currentListItems = computed(() => {
    const activeId = this.activeListId();
    if (activeId === null) {
      return [];
    }
    return this.itemsByList().get(activeId) || [];
  });

  /** Items for the given list id, or []. */
  listItemsFor(listId: number): WatchlistItem[] {
    return this.itemsByList().get(listId) ?? [];
  }

  readonly isEmpty = computed(() => this.currentListItems().length === 0);

  readonly canAddList = computed(() => this.lists().length < 5);

  /** True when running in REST-only mode (no exchange WS feeds / watchlist stream). */
  isForceRestMode(): boolean {
    return this.forceRestMode;
  }

  /** True when the watchlist stream WebSocket is currently connected. */
  isStreamConnected(): boolean {
    return this.watchlistStream.connected();
  }

  /** True if we have received at least one stream update for this instrument; used to gate detail GET. */
  isSymbolReceivedFromStream(
    symbol: string,
    exchangeId: number,
    marketType?: MarketType,
  ): boolean {
    const type = normalizeMarketType(marketType);
    return this.symbolsReceivedFromStream().has(
      `${symbol}|${exchangeId}|${type}`,
    );
  }

  private static streamInstrumentKey(
    symbol: string,
    exchangeId: number,
    marketType?: MarketType,
  ): string {
    return `${symbol}|${exchangeId}|${normalizeMarketType(marketType)}`;
  }

  private refreshInterval?: ReturnType<typeof setInterval>;
  /** Reconnect timer to restore WebSocket when server is available. */
  private reconnectInterval?: ReturnType<typeof setInterval>;
  /** Scheduled fallback to HTTP when stream does not connect in time; cleared when stream connects or stopPriceRefresh. */
  private streamFallbackTimeout?: ReturnType<typeof setTimeout>;
  /** True after stream has been connected at least once; used to start HTTP fallback only on disconnect. */
  private streamWasConnected = false;

  /** Delay before starting HTTP fallback when stream is not yet connected (ms). */
  private static readonly STREAM_FALLBACK_DELAY_MS = 2500;
  /** Interval for reconnecting the stream while on HTTP fallback (ms). */
  private static readonly STREAM_RECONNECT_INTERVAL_MS =
    STREAM_RECONNECT_INTERVAL_MS;
  /** Polling interval for price refresh when not using stream (ms). */
  private static readonly PRICE_REFRESH_INTERVAL_MS = 5000;

  /**
   * Fetch watchlist lists and items from API and load market data.
   */
  getWatchlist(): Observable<WatchlistListWithItems[]> {
    this.loading.set(true);
    this.error.set(null);

    return this.http.get<WatchlistResponse>(`${this.apiUrl}/watchlist`).pipe(
      retry({
        count: 3,
        delay: (error, retryCount) => {
          if (error instanceof HttpErrorResponse && error.status === 0) {
            return timer(500 * 2 ** (retryCount - 1));
          }
          return throwError(() => error);
        },
      }),
      switchMap((response) => {
        const lists = response?.lists || [];

        if (lists.length === 0) {
          this.lists.set([]);
          this.itemsByList.set(new Map());
          this.loading.set(false);
          return of([]);
        }

        // Update lists
        this.lists.set(
          lists.map((l) => ({
            id: l.id,
            user_id: l.user_id,
            name: l.name,
            color_index: l.color_index,
            created_at: l.created_at,
          })),
        );

        if (this.activeListId() === null) {
          const saved = readActiveFromStorage();
          if (saved !== null && lists.length > 0) {
            if (saved >= 0 && saved < lists.length) {
              this.activeListId.set(lists[saved].id);
              localStorage.setItem(
                WATCHLIST_ACTIVE_LIST_STORAGE_KEY,
                String(saved),
              );
            } else {
              const list = lists.find((l) => l.id === saved);
              if (list) {
                const idx = lists.indexOf(list);
                this.activeListId.set(list.id);
                localStorage.setItem(
                  WATCHLIST_ACTIVE_LIST_STORAGE_KEY,
                  String(idx),
                );
              } else {
                this.setDefaultActiveList(lists);
              }
            }
          } else {
            this.setDefaultActiveList(lists);
          }
        }

        // Build itemsByList with stub prices; real prices come from refreshPrices() (active list only) or WebSocket.
        const itemsMap = new Map<number, WatchlistItem[]>();
        for (const list of lists) {
          const items: WatchlistItem[] = list.items.map((item) => ({
            symbol: item.symbol,
            exchange_id: item.exchange_id,
            exchange: item.exchange,
            market_type: normalizeMarketType(item.market_type),
            list_id: list.id,
            price: 0,
          }));
          if (items.length > 0) {
            itemsMap.set(list.id, items);
          }
        }
        this.itemsByList.set(itemsMap);

        const activeStreamItems = this.getActiveListStreamItems();
        const hasAnyItems = this.getAllStreamItems().length > 0;
        if (hasAnyItems) {
          if (this.forceRestMode) {
            this.startPriceRefresh();
          } else {
            this.watchlistStream.connect();
            this.watchlistStream.sendWatchlist(activeStreamItems);
            if (!this.watchlistStream.connected()) {
              this.scheduleStreamFallback();
            }
          }
        }
        this.applyFirstLoadDetailSelection(hasAnyItems);
        this.loading.set(false);
        bootDiagnostics.mark('watchlist_loaded');
        return of(lists);
      }),
      catchError((err: HttpErrorResponse) => {
        this.loading.set(false);
        if (err.status === 404) {
          this.lists.set([]);
          this.itemsByList.set(new Map());
          this.error.set(null);
          return of([]);
        }
        const errorMessage =
          err.error?.message || err.message || 'Failed to fetch watchlist';
        this.error.set(errorMessage);
        return throwError(() => err);
      }),
    );
  }

  /**
   * Get lists only (without items).
   */
  getLists(): Observable<WatchlistList[]> {
    return this.http
      .get<WatchlistList[]>(`${this.apiUrl}/watchlist/lists`)
      .pipe(
        tap((lists) => {
          this.lists.set(lists);
          // Ensure active list still exists
          const activeId = this.activeListId();
          if (activeId !== null && !lists.some((l) => l.id === activeId)) {
            if (lists.length > 0) {
              this.setActiveListId(lists[0].id);
            } else {
              this.activeListId.set(null);
              localStorage.removeItem(WATCHLIST_ACTIVE_LIST_STORAGE_KEY);
            }
          }
        }),
        catchError((err: HttpErrorResponse) => {
          this.error.set(err.error?.message || 'Failed to fetch lists');
          return throwError(() => err);
        }),
      );
  }

  /**
   * Sets active list to list with smallest id among those with color_index 0, else smallest id.
   */
  private setDefaultActiveList(
    lists: Array<{ id: number; color_index: number }>,
  ): void {
    if (lists.length === 0) return;
    const withColor0 = lists.filter((l) => l.color_index === 0);
    const pool = withColor0.length > 0 ? withColor0 : lists;
    const byId = [...pool].sort((a, b) => a.id - b.id);
    this.setActiveListId(byId[0].id);
  }

  /** Persists default detail selection when localStorage has no prior selection. */
  private applyFirstLoadDetailSelection(hasAnyItems: boolean): void {
    if (!hasAnyItems) return;
    if (localStorage.getItem(DETAIL_SELECTION_STORAGE_KEY) !== null) return;
    try {
      localStorage.setItem(
        DETAIL_SELECTION_STORAGE_KEY,
        JSON.stringify(DEFAULT_DETAIL_SELECTION),
      );
      this.chartSelection.setSelection(DEFAULT_DETAIL_SELECTION);
    } catch {
      // localStorage unavailable; selection not persisted.
    }
  }

  /**
   * Sets active list by id and persists its index (0–4) to localStorage.
   * Fetches prices for the new list once if not from WebSocket (e.g. list was stubs).
   */
  setActiveListId(listId: number | null): void {
    this.activeListId.set(listId);
    if (listId !== null) {
      const idx = this.lists().findIndex((l) => l.id === listId);
      if (idx >= 0) {
        localStorage.setItem(WATCHLIST_ACTIVE_LIST_STORAGE_KEY, String(idx));
      } else {
        localStorage.removeItem(WATCHLIST_ACTIVE_LIST_STORAGE_KEY);
      }
      this.watchlistStream.sendWatchlist(this.getActiveListStreamItems());
      if (this.getActiveListStreamItems().length > 0) {
        if (this.forceRestMode) {
          this.startPriceRefresh();
        } else {
          if (!this.watchlistStream.connected()) {
            this.watchlistStream.connect();
            this.scheduleStreamFallback();
          }
          this.refreshPrices(true);
        }
      }
    } else {
      localStorage.removeItem(WATCHLIST_ACTIVE_LIST_STORAGE_KEY);
      this.watchlistStream.sendWatchlist([]);
    }
  }

  /**
   * Get the active list ID.
   */
  getActiveListId(): number | null {
    return this.activeListId();
  }

  /**
   * Create a new watchlist list.
   */
  createList(name: string, colorIndex: number): Observable<WatchlistList> {
    this.error.set(null);

    return this.http
      .post<WatchlistList>(`${this.apiUrl}/watchlist/lists`, {
        name,
        color_index: colorIndex,
      })
      .pipe(
        tap((list) => {
          this.lists.update((lists) => [...lists, list]);
          // Set as active if it's the first list
          if (this.lists().length === 1) {
            this.setActiveListId(list.id);
          }
        }),
        catchError((err: HttpErrorResponse) => {
          const errorMessage =
            err.error?.message || `Failed to create list ${name}`;
          this.error.set(errorMessage);
          return throwError(() => err);
        }),
      );
  }

  /**
   * Delete a watchlist list.
   */
  deleteList(listId: number): Observable<void> {
    this.error.set(null);

    return this.http
      .delete<void>(`${this.apiUrl}/watchlist/lists/${listId}`)
      .pipe(
        tap(() => {
          this.lists.update((lists) => lists.filter((l) => l.id !== listId));
          this.itemsByList.update((map) => {
            const newMap = new Map(map);
            newMap.delete(listId);
            return newMap;
          });
          // If deleted list was active, set default active list
          if (this.activeListId() === listId) {
            const remaining = this.lists();
            if (remaining.length > 0) {
              this.setDefaultActiveList(remaining);
            } else {
              this.setActiveListId(null);
            }
          }
        }),
        catchError((err: HttpErrorResponse) => {
          const errorMessage =
            err.error?.message || `Failed to delete list ${listId}`;
          this.error.set(errorMessage);
          return throwError(() => err);
        }),
      );
  }

  /**
   * Add a symbol (and exchange) to a specific list.
   */
  addSymbol(
    listId: number,
    symbol: string,
    exchangeId: number,
    marketType: MarketType = DEFAULT_MARKET_TYPE,
  ): Observable<void> {
    this.error.set(null);

    return this.http
      .post<void>(`${this.apiUrl}/watchlist`, {
        symbol,
        exchange_id: exchangeId,
        list_id: listId,
        market_type: marketType,
      })
      .pipe(
        catchError((err: HttpErrorResponse) => {
          if (err.status === 409) {
            return of(undefined);
          }
          const errorMessage =
            err.error?.message || `Failed to add symbol ${symbol}`;
          this.error.set(errorMessage);
          return throwError(() => err);
        }),
      );
  }

  /**
   * Remove a symbol (and exchange) from a specific list.
   */
  removeSymbol(
    listId: number,
    symbol: string,
    exchangeId: number,
    marketType: MarketType = DEFAULT_MARKET_TYPE,
  ): Observable<void> {
    this.error.set(null);

    const params = new URLSearchParams({
      symbol,
      exchange_id: String(exchangeId),
      list_id: String(listId),
      market_type: marketType,
    });

    return this.http
      .delete<void>(`${this.apiUrl}/watchlist?${params.toString()}`)
      .pipe(
        tap(() => {
          this.itemsByList.update((map) => {
            const newMap = new Map(map);
            const items = newMap.get(listId) || [];
            newMap.set(
              listId,
              items.filter(
                (item) =>
                  !(item.symbol === symbol && item.exchange_id === exchangeId),
              ),
            );
            return newMap;
          });
          this.watchlistStream.sendWatchlist(this.getActiveListStreamItems());
        }),
        catchError((err: HttpErrorResponse) => {
          const errorMessage =
            err.error?.message || `Failed to remove symbol ${symbol}`;
          this.error.set(errorMessage);
          return throwError(() => err);
        }),
      );
  }

  /**
   * Start polling for latest prices at PRICE_REFRESH_INTERVAL_MS. No-op when stream is connected.
   * Idempotent: if interval already running, does not trigger an immediate refresh again.
   * Starts a reconnect timer to restore the stream when the server is available.
   */
  startPriceRefresh(): void {
    if (!this.forceRestMode && this.watchlistStream.connected()) return;
    if (this.refreshInterval != null) return;

    this.refreshInterval = setInterval(() => {
      this.refreshPrices();
    }, WatchlistService.PRICE_REFRESH_INTERVAL_MS);

    if (!this.forceRestMode) {
      this.reconnectInterval = setInterval(() => {
        if (this.watchlistStream.connected()) return;
        const items = this.getActiveListStreamItems();
        if (items.length > 0) {
          this.watchlistStream.connect();
          this.watchlistStream.sendWatchlist(items);
        }
      }, WatchlistService.STREAM_RECONNECT_INTERVAL_MS);
    }

    this.refreshPrices();
  }

  /**
   * Stop polling for prices and stop reconnect attempts.
   */
  stopPriceRefresh(): void {
    this.clearStreamFallback();
    if (this.refreshInterval) {
      clearInterval(this.refreshInterval);
      this.refreshInterval = undefined;
    }
    if (this.reconnectInterval) {
      clearInterval(this.reconnectInterval);
      this.reconnectInterval = undefined;
    }
  }

  /**
   * Refresh prices for all symbols in the current list.
   * When force is true, runs even if stream is connected (e.g. on list change for immediate XHR).
   */
  refreshPrices(force = false): void {
    if (!force && this.watchlistStream.connected()) return;
    const currentItems = this.currentListItems();

    if (currentItems.length === 0) {
      return;
    }

    const items = currentItems.map((item) => ({
      symbol: item.symbol,
      exchange_id: item.exchange_id,
    }));

    /** Response from POST watchlist/prices: has extended.rolling_24h_open when present. */
    interface WatchlistPriceEntry {
      symbol: string;
      exchange_id: number;
      last_price: number;
      price_at_utc_midnight?: number;
      volume: number;
      extended?: { rolling_24h_open?: number | null } | null;
    }

    this.http
      .post<WatchlistPriceEntry[]>(`${this.apiUrl}/watchlist/prices`, {
        items,
      })
      .pipe(
        map((entries): RawPriceItem[] =>
          entries.map((e) => ({
            symbol: e.symbol,
            exchange_id: e.exchange_id,
            last_price: e.last_price,
            last_price_display: (e as { last_price_display?: string })
              .last_price_display,
            price_at_utc_midnight: e.price_at_utc_midnight,
            rolling_24h_open:
              e.extended?.rolling_24h_open != null &&
              e.extended.rolling_24h_open !== 0
                ? e.extended.rolling_24h_open
                : undefined,
            volume: e.volume,
          })),
        ),
        switchMap((rawItems) => {
          if (rawItems.length === 0) {
            return of({ rawItems: [] as RawPriceItem[], computedItems: [] });
          }
          return from(this.priceWorker.compute24hFromRaw(rawItems)).pipe(
            map((computedItems) => ({ rawItems, computedItems })),
          );
        }),
        map(({ rawItems, computedItems }) => {
          return currentItems.map((item) => {
            const i = computedItems.findIndex(
              (x) =>
                x.symbol === item.symbol && x.exchange_id === item.exchange_id,
            );
            if (i === -1) return item;
            const c = computedItems[i];
            const raw = rawItems[i];
            const hasMidnight =
              raw?.last_price != null &&
              raw.last_price > 0 &&
              raw?.price_at_utc_midnight != null &&
              raw.price_at_utc_midnight !== 0;
            const hasRolling =
              raw?.last_price != null &&
              raw.last_price > 0 &&
              raw?.rolling_24h_open != null &&
              raw.rolling_24h_open !== 0;
            const previousPrice =
              item.price !== c.price && item.price !== 0
                ? item.price
                : item.previousPrice;
            return {
              ...item,
              price: c.price,
              priceDisplay: raw?.last_price_display,
              previousPrice,
              changeMidnight: hasMidnight ? c.changeMidnight : undefined,
              changePercentMidnight: hasMidnight
                ? c.changePercentMidnight
                : undefined,
              changeRolling24h: hasRolling ? c.changeRolling24h : undefined,
              changePercentRolling24h: hasRolling
                ? c.changePercentRolling24h
                : undefined,
            };
          });
        }),
      )
      .subscribe({
        next: (updatedItems) => {
          const activeId = this.activeListId();
          if (activeId !== null) {
            this.itemsByList.update((map) => {
              const newMap = new Map(map);
              newMap.set(activeId, updatedItems);
              return newMap;
            });
          }
        },
        error: () => {
          /* ignore stream update failure */
        },
      });
  }

  private applyStreamResults(computedItems: StreamComputedItem[]): void {
    if (computedItems.length === 0) return;
    const activeItems = this.currentListItems();
    this.symbolsReceivedFromStream.update((set) => {
      let changed = false;
      const next = new Set(set);
      for (const c of computedItems) {
        const item = activeItems.find(
          (row) => row.symbol === c.symbol && row.exchange_id === c.exchange_id,
        );
        const key = WatchlistService.streamInstrumentKey(
          c.symbol,
          c.exchange_id,
          item?.market_type,
        );
        if (!next.has(key)) {
          next.add(key);
          changed = true;
        }
      }
      return changed ? next : set;
    });
    this.itemsByList.update((map) => {
      const next = new Map<number, WatchlistItem[]>();
      map.forEach((items, listId) => {
        next.set(
          listId,
          items.map((item) => {
            const c = computedItems.find(
              (x) =>
                x.symbol === item.symbol && x.exchange_id === item.exchange_id,
            );
            if (c) {
              const previousPrice =
                item.price !== c.price && item.price !== 0
                  ? item.price
                  : item.previousPrice;
              const previousBidPrice =
                c.bidPrice != null &&
                item.bidPrice !== c.bidPrice &&
                item.bidPrice != null
                  ? item.bidPrice
                  : item.previousBidPrice;
              const previousAskPrice =
                c.askPrice != null &&
                item.askPrice !== c.askPrice &&
                item.askPrice != null
                  ? item.askPrice
                  : item.previousAskPrice;
              return {
                ...item,
                price: c.price,
                priceDisplay: c.priceDisplay,
                previousPrice,
                changeMidnight: c.changeMidnight,
                changePercentMidnight: c.changePercentMidnight,
                changeRolling24h: c.changeRolling24h,
                changePercentRolling24h: c.changePercentRolling24h,
                bidPrice: c.bidPrice,
                askPrice: c.askPrice,
                previousBidPrice,
                previousAskPrice,
              };
            }
            return item;
          }),
        );
      });
      return next;
    });
  }

  /** Items from all lists (deduplicated). Used only to decide if we have any symbols to connect the stream. */
  private getAllStreamItems(): { symbol: string; exchange_id: number }[] {
    const seen = new Set<string>();
    const out: { symbol: string; exchange_id: number }[] = [];
    this.itemsByList().forEach((items) =>
      items.forEach((item) => {
        const key = `${item.symbol}:${item.exchange_id}`;
        if (!seen.has(key)) {
          seen.add(key);
          out.push({ symbol: item.symbol, exchange_id: item.exchange_id });
        }
      }),
    );
    return out;
  }

  /** Stream subscription items for the active list only. */
  private getActiveListStreamItems(): {
    symbol: string;
    exchange_id: number;
    market_type?: string;
  }[] {
    const activeId = this.activeListId();
    if (activeId === null) return [];
    const items = this.itemsByList().get(activeId) ?? [];
    return items.map((item) => ({
      symbol: item.symbol,
      exchange_id: item.exchange_id,
      market_type: item.market_type,
    }));
  }

  /**
   * Fetch raw market data for one symbol. Used by refreshPrices() so 24h change is computed in WASM (worker).
   */
  private getMarketDataRaw(
    symbol: string,
    exchangeId: number,
  ): Observable<RawPriceItem | null> {
    return this.http
      .get<MarketData>(`${this.apiUrl}/markets/${encodeURIComponent(symbol)}`, {
        params: { exchange_id: exchangeId },
      })
      .pipe(
        map((data) => {
          const last = data.last_price ?? data.price ?? 0;
          const priceAtUtcMidnight = data.price_at_utc_midnight ?? 0;
          return {
            symbol: data.symbol,
            exchange_id: exchangeId,
            last_price: last,
            price_at_utc_midnight: priceAtUtcMidnight,
            volume: data.volume ?? 0,
          };
        }),
        catchError(() => of(null)),
      );
  }
}
