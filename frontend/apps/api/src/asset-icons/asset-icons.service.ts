// Copyright (c) 2026 Interchouette-ITC
// SPDX-License-Identifier: BUSL-1.1

import { HttpService } from '@nestjs/axios';
import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { firstValueFrom } from 'rxjs';
import { RustBackendConfigService } from '../config/rust-backend-config.service';

const ALLOWED_HOSTS = new Set([
  'assets.coingecko.com',
  'coin-images.coingecko.com',
]);

const MIN_SEARCH_LEN = 3;
/** Rust search/browse often take ~2s; sub-2s timeouts poison every icon into placeholders. */
const RESOLVE_TIMEOUT_MS = 5000;
const FETCH_TIMEOUT_MS = 10_000;

/** Longest-first quote suffixes for stripping pair symbols to a base. */
const QUOTE_SUFFIXES = [
  'USDT',
  'USDC',
  'BUSD',
  'FDUSD',
  'TUSD',
  'USDD',
  'USDP',
  'DAI',
  'FRAX',
  'BTC',
  'ETH',
  'BNB',
  'EUR',
  'GBP',
  'AUD',
  'TRY',
  'BRL',
  'IDR',
  'USD',
] as const;

interface MarketHit {
  base?: string;
  symbol?: string;
  base_image_url?: string | null;
}

interface IconPayload {
  body: Buffer;
  contentType: string;
  /** False for soft-fail placeholders — must not be CDN/browser cached as final. */
  cacheable: boolean;
}

/** Fetches CoinGecko icons server-side for same-origin browser display. */
@Injectable()
export class AssetIconsService {
  private readonly logger = new Logger(AssetIconsService.name);
  private readonly memory = new Map<string, IconPayload>();
  private readonly inFlight = new Map<string, Promise<IconPayload>>();
  private readonly baseUrl: string;

  /** Constructs the instance. */
  constructor(
    private readonly http: HttpService,
    rustConfig: RustBackendConfigService,
  ) {
    this.baseUrl = rustConfig.getBaseUrl();
  }

  /**
   * Resolves a base symbol to icon bytes (cached in-memory).
   * Always returns an image for a valid key — placeholder SVG when remote is missing.
   */
  async fetchByBase(base: string): Promise<IconPayload> {
    const key = this.normalizeBaseKey(base);
    if (!key) {
      throw new BadRequestException('base is invalid');
    }
    const cached = this.memory.get(key);
    if (cached) {
      return cached;
    }
    const pending = this.inFlight.get(key);
    if (pending) {
      return pending;
    }
    const work = this.loadIcon(key).finally(() => {
      this.inFlight.delete(key);
    });
    this.inFlight.set(key, work);
    return work;
  }

  private async loadIcon(key: string): Promise<IconPayload> {
    try {
      const remote = await this.resolveRemoteUrl(key);
      const icon = await this.fetchRemote(remote);
      this.memory.set(key, icon);
      return icon;
    } catch (err) {
      this.logger.warn(
        `Asset icon unavailable for ${key}, using placeholder: ${String(err)}`,
      );
      // Do not cache failures — a cold/slow Rust would permanently gray every icon.
      return this.placeholderSvg(key);
    }
  }

  private normalizeBaseKey(raw: string): string | null {
    let key = (raw || '').trim().toUpperCase();
    if (!key || key.length > 32 || !/^[A-Z0-9]+$/.test(key)) {
      return null;
    }
    for (const suffix of QUOTE_SUFFIXES) {
      if (key.length > suffix.length && key.endsWith(suffix)) {
        const stripped = key.slice(0, -suffix.length);
        if (stripped && /^[A-Z0-9]+$/.test(stripped)) {
          key = stripped;
          break;
        }
      }
    }
    return key;
  }

  private async resolveRemoteUrl(base: string): Promise<string> {
    const lookups: Promise<string | null>[] = [];
    if (base.length >= MIN_SEARCH_LEN) {
      lookups.push(
        this.getHits('/markets/search', {
          q: base,
          market_type: 'spot',
          limit: '8',
        }).then((hits) => this.pickImageUrl(base, hits)),
      );
    }
    lookups.push(
      this.getHits('/markets/browse', {
        quote: 'USDT',
        q: base,
        market_type: 'spot',
        limit: '12',
      }).then((hits) => this.pickImageUrl(base, hits)),
    );
    const urls = await Promise.all(lookups);
    for (const url of urls) {
      if (url) {
        return this.normalizeAllowedUrl(url);
      }
    }
    throw new Error('Asset icon unavailable');
  }

  private async getHits(
    path: string,
    params: Record<string, string>,
  ): Promise<MarketHit[]> {
    try {
      const res = await firstValueFrom(
        this.http.get<MarketHit[]>(`${this.baseUrl}${path}`, {
          params,
          timeout: RESOLVE_TIMEOUT_MS,
          proxy: false,
        }),
      );
      return res.data ?? [];
    } catch (err) {
      this.logger.warn(`Asset icon resolve failed (${path}): ${String(err)}`);
      return [];
    }
  }

  private pickImageUrl(base: string, hits: MarketHit[]): string | null {
    for (const hit of hits) {
      const hitBase = (hit.base || '').trim().toUpperCase();
      const sym = (hit.symbol || '').trim().toUpperCase();
      if (hitBase !== base && !sym.startsWith(base)) {
        continue;
      }
      const url = hit.base_image_url?.trim();
      if (url) {
        return url;
      }
    }
    return null;
  }

  private async fetchRemote(url: string): Promise<IconPayload> {
    try {
      const response = await firstValueFrom(
        this.http.get<ArrayBuffer>(url, {
          responseType: 'arraybuffer',
          proxy: false,
          timeout: FETCH_TIMEOUT_MS,
          headers: { 'User-Agent': 'OpenTrading/1.0' },
          validateStatus: (status) => status >= 200 && status < 300,
        }),
      );
      const contentType =
        (response.headers['content-type'] as string | undefined)?.split(
          ';',
        )[0] || 'image/png';
      return {
        body: Buffer.from(response.data),
        contentType,
        cacheable: true,
      };
    } catch (err) {
      this.logger.warn(`Asset icon fetch failed for ${url}: ${String(err)}`);
      throw err instanceof Error ? err : new Error(String(err));
    }
  }

  private normalizeAllowedUrl(rawUrl: string): string {
    const trimmed = (rawUrl || '').trim();
    if (!trimmed) {
      throw new BadRequestException('url is required');
    }
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new BadRequestException('url is invalid');
    }
    if (parsed.protocol !== 'https:') {
      throw new BadRequestException('url must be https');
    }
    if (!ALLOWED_HOSTS.has(parsed.hostname)) {
      throw new BadRequestException('url host not allowed');
    }
    parsed.search = '';
    if (parsed.pathname.includes('/large/')) {
      parsed.pathname = parsed.pathname.replace('/large/', '/small/');
    }
    if (parsed.hostname === 'coin-images.coingecko.com') {
      parsed.hostname = 'assets.coingecko.com';
    }
    return parsed.toString();
  }

  private placeholderSvg(base: string): IconPayload {
    const letter = (base.charAt(0) || '?').toUpperCase();
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32" role="img" aria-label="${letter}"><rect width="32" height="32" rx="16" fill="#6b7280"/><text x="16" y="21" text-anchor="middle" font-family="system-ui,sans-serif" font-size="14" font-weight="700" fill="#fff">${letter}</text></svg>`;
    return {
      body: Buffer.from(svg, 'utf8'),
      contentType: 'image/svg+xml',
      cacheable: false,
    };
  }
}
