// Copyright (c) 2026 Interchouette-ITC
// SPDX-License-Identifier: BUSL-1.1

import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom, Observable, of } from 'rxjs';
import { catchError, map, tap } from 'rxjs/operators';
import { MarketSearchService } from './market-search.service';
import { MarketPickerPopularCacheService } from './market-picker-popular-cache.service';
import { MarketPickerRecentsService } from './market-picker-recents.service';
import { MIN_SYMBOL_SEARCH_LENGTH } from '../constants/api.constants';
import {
  ASSET_ICON_WARMUP_POPULAR_LIMIT,
  MARKET_PICKER_DEFAULT_SPOT_QUOTE,
} from '../constants/market-picker.constants';
import { DEFAULT_MARKET_TYPE, MarketType } from './market-type.util';
import {
  QuoteCurrency,
  MARKET_PICKER_PRIMARY_QUOTES,
} from '../enums/quote-currency.enum';
import { symbolToBase } from './asset-name.util';
import type { MarketSearchHit } from '../types/market-search.types';
import { bootDiagnostics } from '../shell/boot-diagnostics';
import { ASSET_IMAGE_URLS_STORAGE_KEY } from '../constants/storage-keys';
import { normalizeCoinGeckoImageUrl } from './coingecko-image-url.util';

/** In-memory + localStorage cache of base symbol → CoinGecko image URL (null when unknown). */
@Injectable({
  providedIn: 'root',
})
export class AssetImageCacheService {
  private readonly marketSearch = inject(MarketSearchService);
  private readonly popularCache = inject(MarketPickerPopularCacheService);
  private readonly recentsService = inject(MarketPickerRecentsService);
  private readonly cache = new Map<string, string | null>();
  private readonly pending = new Map<string, Observable<string | null>>();
  private readonly revision = signal(0);

  /** Bumps when cache contents change; read in computed() for reactive image URLs. */
  readonly updates = this.revision.asReadonly();

  /** Hydrates from localStorage, seeds from picker caches, listens for storage events. */
  constructor() {
    this.loadFromStorage();
    this.seedFromMarketPickerCaches();
    this.rewriteCachedCoinGeckoUrls();
    this.listenForCrossWindowUpdates();
  }

  /** Cached URL, or undefined when not yet resolved. */
  getUrl(base: string): string | null | undefined {
    this.revision();
    const key = normalizeBase(base);
    if (!key) return null;
    if (!this.cache.has(key)) return undefined;
    return normalizeCoinGeckoImageUrl(this.cache.get(key) ?? null);
  }

  /** Stores a known image URL for a base symbol (e.g. from market search hits). */
  register(base: string, imageUrl: string | null | undefined): void {
    const key = normalizeBase(base);
    if (!key) return;
    const url = normalizeCoinGeckoImageUrl(imageUrl?.trim() || null);
    if (this.cache.get(key) === url) return;
    this.cache.set(key, url);
    this.revision.update((v) => v + 1);
    this.persistToStorage();
  }

  /** Registers image URLs from market search hits. */
  registerHits(hits: readonly MarketSearchHit[]): void {
    let changed = false;
    for (const hit of hits) {
      const base = normalizeBase(hit.base ?? symbolToBase(hit.symbol));
      if (!base) continue;
      const url = normalizeCoinGeckoImageUrl(
        hit.base_image_url?.trim() || null,
      );
      if (this.cache.get(base) === url) continue;
      this.cache.set(base, url);
      changed = true;
    }
    if (changed) {
      this.revision.update((v) => v + 1);
      this.persistToStorage();
    }
  }

  /** Starts a lazy lookup when the base is not cached yet. */
  ensure(base: string): void {
    const key = normalizeBase(base);
    if (!key || this.cache.has(key) || this.pending.has(key)) {
      return;
    }
    const request$ = this.fetchImageUrl(key).pipe(
      tap((url) => {
        this.cache.set(key, url);
        this.pending.delete(key);
        this.revision.update((v) => v + 1);
        this.persistToStorage();
      }),
    );
    this.pending.set(key, request$);
    request$.subscribe();
  }

  /** Fetches popular markets and registers their asset image URLs (background). */
  async warmUp(): Promise<void> {
    bootDiagnostics.mark('init_asset_warmup_start');
    try {
      const hits = await firstValueFrom(
        this.marketSearch
          .popular({
            quote: MARKET_PICKER_DEFAULT_SPOT_QUOTE,
            marketType: MarketType.Spot,
            limit: ASSET_ICON_WARMUP_POPULAR_LIMIT,
          })
          .pipe(catchError(() => of([]))),
      );
      if (hits.length > 0) {
        this.registerHits(hits);
        this.popularCache.save(MARKET_PICKER_DEFAULT_SPOT_QUOTE, hits);
      }
    } catch {
      // Background warmup must not fail the app.
    } finally {
      bootDiagnostics.mark('init_asset_warmup_done');
    }
  }

  /** Schedules icon cache warmup after first paint; never blocks bootstrap. */
  scheduleWarmUp(): void {
    const run = () => {
      void this.warmUp();
    };
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(run, { timeout: 5_000 });
    } else {
      setTimeout(run, 0);
    }
  }

  /** Resolves image URLs for bases not yet in the cache (e.g. watchlist symbols). */
  warmUpBases(bases: readonly string[]): void {
    const seen = new Set<string>();
    for (const raw of bases) {
      const key = normalizeBase(raw);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      this.ensure(key);
    }
  }

  private fetchImageUrl(base: string): Observable<string | null> {
    const source$ =
      base.length >= MIN_SYMBOL_SEARCH_LENGTH
        ? this.marketSearch.search({
            q: base,
            marketType: DEFAULT_MARKET_TYPE,
            limit: 8,
          })
        : this.marketSearch.browse({
            marketType: DEFAULT_MARKET_TYPE,
            quote: QuoteCurrency.Usdt,
            q: base,
            limit: 12,
          });

    return source$.pipe(
      map((hits) => normalizeCoinGeckoImageUrl(pickImageUrl(base, hits))),
    );
  }

  private loadFromStorage(): void {
    if (typeof localStorage === 'undefined') return;
    try {
      const raw = localStorage.getItem(ASSET_IMAGE_URLS_STORAGE_KEY);
      if (!raw) return;
      this.mergeStoragePayload(raw);
    } catch {
      // Ignore corrupt cache payload.
    }
  }

  private seedFromMarketPickerCaches(): void {
    this.registerHits(this.recentsService.load());
    for (const quote of MARKET_PICKER_PRIMARY_QUOTES) {
      this.registerHits(this.popularCache.load(quote));
    }
  }

  private listenForCrossWindowUpdates(): void {
    if (typeof window === 'undefined') return;
    window.addEventListener('storage', (event) => {
      if (event.key !== ASSET_IMAGE_URLS_STORAGE_KEY || !event.newValue) return;
      this.mergeStoragePayload(event.newValue);
      this.revision.update((v) => v + 1);
    });
  }

  private mergeStoragePayload(raw: string): void {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return;
    for (const [key, value] of Object.entries(
      parsed as Record<string, unknown>,
    )) {
      const normalized = normalizeBase(key);
      if (!normalized) continue;
      if (value === null) {
        this.cache.set(normalized, null);
      } else if (typeof value === 'string') {
        this.cache.set(
          normalized,
          normalizeCoinGeckoImageUrl(value.trim() || null),
        );
      }
    }
  }

  /** Rewrites in-memory coin-images URLs and persists so later loads stay clean. */
  private rewriteCachedCoinGeckoUrls(): void {
    let changed = false;
    for (const [key, value] of this.cache.entries()) {
      const next = normalizeCoinGeckoImageUrl(value);
      if (next !== value) {
        this.cache.set(key, next);
        changed = true;
      }
    }
    if (changed) {
      this.revision.update((v) => v + 1);
      this.persistToStorage();
    }
  }

  private persistToStorage(): void {
    if (typeof localStorage === 'undefined') return;
    try {
      const payload: Record<string, string | null> = {};
      for (const [key, value] of this.cache.entries()) {
        payload[key] = value;
      }
      localStorage.setItem(
        ASSET_IMAGE_URLS_STORAGE_KEY,
        JSON.stringify(payload),
      );
    } catch {
      // Ignore quota / private-mode errors.
    }
  }
}

function normalizeBase(base: string): string {
  const trimmed = symbolToBase((base || '').trim().toUpperCase());
  if (trimmed) return trimmed;
  return '';
}

function pickImageUrl(base: string, hits: MarketSearchHit[]): string | null {
  const key = normalizeBase(base);
  for (const hit of hits) {
    const hitBase = normalizeBase(hit.base ?? symbolToBase(hit.symbol));
    if (hitBase !== key && !hit.symbol.toUpperCase().startsWith(key)) {
      continue;
    }
    const url = hit.base_image_url?.trim();
    if (url) {
      return url;
    }
  }
  return null;
}
