// Copyright (c) 2026 Interchouette-ITC
// SPDX-License-Identifier: BUSL-1.1

import {
  Component,
  ChangeDetectionStrategy,
  DestroyRef,
  input,
  output,
  signal,
  computed,
  effect,
  inject,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { interval, Subscription } from 'rxjs';
import { skip, mergeMap } from 'rxjs/operators';
import {
  DetailService,
  type DetailSelection,
  type DetailTicker,
} from '../../core/market/detail.service';
import { WatchlistService } from '../../core/market/watchlist.service';
import {
  formatPrice,
  formatChange,
  formatVolume,
  formatPercentage,
  formatSmallPercentage,
  formatInteger,
} from '../../core/shell/number-format.util';
import {
  getPriceSegments,
  computePriceDirection,
  type PriceDirection,
  type PriceSegment,
} from '../../core/chart/indicators/price-segments.util';
import { PriceSegmentsComponent } from '../price-segments/price-segments.component';
import { AssetIconComponent } from '../asset-icon/asset-icon.component';
import { ExchangeLogoComponent } from '../exchange-logo/exchange-logo.component';
import {
  symbolToBase,
  symbolToPair,
  symbolToQuote,
} from '../../core/market/asset-name.util';
import { AssetDisplayNameCacheService } from '../../core/market/asset-display-name-cache.service';
import { armSectionHeaderGesture } from '../../core/shell/section-header-gesture.util';
import { bootDiagnostics } from '../../core/shell/boot-diagnostics';
import {
  INTERVAL_1D,
  INTERVAL_4H,
  INTERVAL_1H,
  INTERVAL_15M,
  TREND_1D_LIMIT,
  TREND_WEEK_4H_LIMIT,
} from '../../core/constants/chart.constants';
import { getExchangeTradeUrl } from '../../core/market/exchange-url.util';
import { ExchangeService } from '../../core/market/exchange.service';
import { TrendChartComponent } from '../trend-chart/trend-chart.component';
import { SeasonalChartComponent } from '../seasonal-chart/seasonal-chart.component';
import { PerformancePanelComponent } from '../performance-panel/performance-panel.component';
import { DEFAULT_DETAIL_CHART_TAB } from '../../core/constants/first-load.defaults';
import { DETAIL_CHART_TAB_STORAGE_KEY } from '../../core/constants/storage-keys';
import {
  marketTypeLabel,
  MarketType,
  normalizeMarketType,
} from '../../core/market/market-type.util';
import {
  exchangeSpecificDisplayEntries,
  exchangeSpecificDisplayRows,
  type ExchangeSpecificDisplayEntry,
} from '../../core/market/exchange-specific-fields.util';

/** Interval in ms for refreshing detail ticker so stats (volume, low, high, trades, prev close) stay current. */
const DETAIL_REFRESH_MS = 5 * 60 * 1000;

/**
 * Detail panel for the current chart selection (ticker, tabs, charts).
 */
@Component({
  selector: 'app-detail',
  standalone: true,
  imports: [
    CommonModule,
    TrendChartComponent,
    SeasonalChartComponent,
    PerformancePanelComponent,
    PriceSegmentsComponent,
    AssetIconComponent,
    ExchangeLogoComponent,
  ],
  templateUrl: './detail.component.html',
  styleUrl: './detail.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DetailComponent {
  private readonly detailService = inject(DetailService);
  private readonly watchlistService = inject(WatchlistService);
  private readonly exchangeService = inject(ExchangeService);
  private readonly assetDisplayNames = inject(AssetDisplayNameCacheService);
  private readonly destroyRef = inject(DestroyRef);

  /** Current selection from sidebar (symbol + exchange). When null, show empty state. */
  readonly selection = input<DetailSelection | null>(null);

  /** Whether the information body is expanded. */
  readonly expanded = input(true);

  /** Emits when the information expand toggle is clicked. */
  readonly expandedChange = output<boolean>();

  /** Emits when the section header drag passes the click threshold. */
  readonly sectionDragStart = output<MouseEvent>();

  protected readonly headerBaseSymbol = computed(() => {
    const sel = this.selection();
    return sel ? symbolToBase(sel.symbol) : '';
  });

  /**
   * Section chrome pair label from cached display names (empty until both
   * base and quote names are known — never a ticker-code stand-in).
   */
  protected readonly chromeAssetLabel = computed(() => {
    this.assetDisplayNames.updates();
    const sel = this.selection();
    if (!sel) return '';
    return this.assetDisplayNames.pairLabel(sel.symbol) ?? '';
  });

  private readonly ticker = signal<DetailTicker | null>(null);
  private readonly loading = signal(false);
  protected readonly errorMessage = signal<string | null>(null);
  private readonly lastSeenPrice = signal<number | undefined>(undefined);
  protected readonly previousLastPrice = signal<number | undefined>(undefined);
  private readonly lastSeenBid = signal<number | undefined>(undefined);
  private readonly lastSeenAsk = signal<number | undefined>(undefined);
  private readonly previousBidPrice = signal<number | undefined>(undefined);
  private readonly previousAskPrice = signal<number | undefined>(undefined);

  private static readonly CHART_TAB_STORAGE_KEY = DETAIL_CHART_TAB_STORAGE_KEY;

  /** Last symbol|exchange|marketType key we started a getTicker subscription for. */
  private lastSubscribedKey: string | null = null;
  /** In-flight detail ticker GET; owned outside effect cleanup so stream signals do not abort it. */
  private tickerLoadSub: Subscription | null = null;
  private detailFirstDataLogged = false;

  private static selectionLoadKey(sel: DetailSelection): string {
    return `${sel.symbol}|${sel.exchangeId}|${sel.marketType}`;
  }

  /** Maps HTTP / unknown ticker failures to a short panel message. */
  private static formatTickerError(err: unknown): string {
    if (err instanceof HttpErrorResponse) {
      const body = err.error;
      if (body && typeof body === 'object') {
        const message =
          'message' in body && typeof body.message === 'string'
            ? body.message
            : 'error' in body && typeof body.error === 'string'
              ? body.error
              : null;
        if (message) return message;
      }
      if (err.status === 404) return 'Market not found for this exchange';
      if (err.status === 502 || err.status === 503) {
        return 'Exchange data temporarily unavailable';
      }
      if (err.status === 504) return 'Exchange request timed out';
      if (err.status > 0) return `Failed to load details (${err.status})`;
    }
    if (err instanceof Error && err.message) return err.message;
    return 'Failed to load details';
  }

  private static matchesWatchlistSelection(
    item: { symbol: string; exchange_id: number; market_type?: MarketType },
    sel: DetailSelection,
  ): boolean {
    return (
      item.symbol === sel.symbol &&
      item.exchange_id === sel.exchangeId &&
      normalizeMarketType(item.market_type) ===
        normalizeMarketType(sel.marketType)
    );
  }

  /** Active chart tab index (0 = 24d 1D, 1 = week 4h, 2 = day 1h, 3 = 6h 15m, 4 = Yearly). */
  protected readonly activeChartTab = signal(
    DetailComponent.getStoredChartTab(),
  );

  protected readonly interval1d = INTERVAL_1D;
  protected readonly interval4h = INTERVAL_4H;
  protected readonly interval1h = INTERVAL_1H;
  protected readonly interval15m = INTERVAL_15M;
  protected readonly trend1dLimit = TREND_1D_LIMIT;
  protected readonly trendWeek4hLimit = TREND_WEEK_4H_LIMIT;
  protected readonly normalizeMarketType = normalizeMarketType;

  protected readonly chartTabs = [
    { index: 0, label: 'Last 24 days (1D)' },
    { index: 1, label: 'Last week (4h)' },
    { index: 2, label: 'Last day (1h)' },
    { index: 3, label: 'Last 6h (15m)' },
    { index: 4, label: 'Yearly' },
  ] as const;

  /**
   * Ticker for display: when selection matches a watchlist item, overrides
   * last_price, changeMidnight, changePercentMidnight with live list data.
   */
  protected readonly data = computed(() => {
    const t = this.ticker();
    const sel = this.selection();
    if (!t || !sel) return t;
    const items = this.watchlistService.currentListItems();
    const item = items.find((i) =>
      DetailComponent.matchesWatchlistSelection(i, sel),
    );
    if (!item) return t;
    return {
      ...t,
      last_price: item.price,
      last_price_display: item.priceDisplay ?? t.last_price_display,
      bid_price: item.bidPrice ?? t.bid_price,
      ask_price: item.askPrice ?? t.ask_price,
      changeMidnight: item.changeMidnight,
      changePercentMidnight: item.changePercentMidnight,
    } as DetailTicker;
  });

  /** Watchlist item for current selection when present; used for previousPrice and live data. */
  private readonly selectedWatchlistItem = computed(() => {
    const sel = this.selection();
    if (!sel) return null;
    return (
      this.watchlistService
        .currentListItems()
        .find((i) => DetailComponent.matchesWatchlistSelection(i, sel)) ?? null
    );
  });

  /** Previous price for segment diff: from watchlist item when available, else effect-tracked. */
  protected readonly detailPreviousPrice = computed(() => {
    const item = this.selectedWatchlistItem();
    const fromEffect = this.previousLastPrice();
    return item?.previousPrice ?? fromEffect;
  });

  /** Previous bid for segment diff: same pattern as detailPreviousPrice. */
  private readonly detailPreviousBidPrice = computed(() => {
    const item = this.selectedWatchlistItem();
    return item?.previousBidPrice ?? this.previousBidPrice();
  });

  /** Previous ask for segment diff: same pattern as detailPreviousPrice. */
  private readonly detailPreviousAskPrice = computed(() => {
    const item = this.selectedWatchlistItem();
    return item?.previousAskPrice ?? this.previousAskPrice();
  });

  protected readonly isLoading = computed(() => this.loading());
  protected readonly hasError = computed(() => this.errorMessage() != null);
  protected readonly hasSelection = computed(() => this.selection() != null);
  protected readonly isEmpty = computed(
    () =>
      this.hasSelection() &&
      !this.isLoading() &&
      !this.data() &&
      !this.hasError(),
  );

  /** Direction for main price: shared helper. */
  protected readonly priceDirection = computed((): PriceDirection => {
    const t = this.data();
    if (!t) return 'neutral';
    const ch = t.changePercentMidnight ?? t.changeMidnight;
    return computePriceDirection(
      t.last_price,
      this.detailPreviousPrice(),
      ch ?? undefined,
    );
  });

  /** Segments for main price: only changed digits colored; rest white. When price is 0 (loading), single dash. */
  protected readonly detailPriceSegments = computed((): PriceSegment[] => {
    const t = this.data();
    if (!t) return [];
    if (t.last_price === 0 && !t.last_price_display)
      return [{ text: '–', changed: false }];
    return getPriceSegments(
      t.last_price,
      this.detailPreviousPrice(),
      this.priceDirection(),
      t.last_price_display,
    );
  });

  private bidDirection(): PriceDirection {
    const t = this.data();
    const prev = this.detailPreviousBidPrice();
    if (!t || t.bid_price == null) return 'neutral';
    if (prev != null && Number.isFinite(prev) && t.bid_price !== prev)
      return t.bid_price > prev ? 'up' : 'down';
    return this.priceDirection();
  }

  private askDirection(): PriceDirection {
    const t = this.data();
    const prev = this.detailPreviousAskPrice();
    if (!t || t.ask_price == null) return 'neutral';
    if (prev != null && Number.isFinite(prev) && t.ask_price !== prev)
      return t.ask_price > prev ? 'up' : 'down';
    return this.priceDirection();
  }

  /** Same getPriceSegments as main price: bid with detailPreviousBidPrice + direction. */
  protected readonly bidPriceSegments = computed((): PriceSegment[] => {
    const t = this.data();
    if (!t || t.bid_price == null) return [{ text: '—', changed: false }];
    return getPriceSegments(
      Number(t.bid_price),
      this.detailPreviousBidPrice(),
      this.bidDirection(),
    );
  });

  /** Same getPriceSegments as main price: ask with detailPreviousAskPrice + direction. */
  protected readonly askPriceSegments = computed((): PriceSegment[] => {
    const t = this.data();
    if (!t || t.ask_price == null) return [{ text: '—', changed: false }];
    return getPriceSegments(
      Number(t.ask_price),
      this.detailPreviousAskPrice(),
      this.askDirection(),
    );
  });

  /** Loads exchanges and binds ticker effects to `selection`. */
  constructor() {
    void this.exchangeService.load();
    this.destroyRef.onDestroy(() => {
      this.tickerLoadSub?.unsubscribe();
      this.tickerLoadSub = null;
    });
    effect(() => {
      const sel = this.selection();
      if (!sel) {
        this.tickerLoadSub?.unsubscribe();
        this.tickerLoadSub = null;
        this.ticker.set(null);
        this.errorMessage.set(null);
        this.lastSeenPrice.set(undefined);
        this.previousLastPrice.set(undefined);
        this.lastSeenBid.set(undefined);
        this.lastSeenAsk.set(undefined);
        this.previousBidPrice.set(undefined);
        this.previousAskPrice.set(undefined);
        this.lastSubscribedKey = null;
        this.loading.set(false);
        return;
      }

      const key = DetailComponent.selectionLoadKey(sel);
      // Always REST-fetch detail ticker. Gating on watchlist stream receipt left
      // the panel blank after symbol switches when the stream tick lagged or missed.
      if (
        this.lastSubscribedKey === key &&
        this.tickerLoadSub &&
        !this.tickerLoadSub.closed
      ) {
        return;
      }
      if (
        this.lastSubscribedKey === key &&
        this.ticker() !== null &&
        !this.loading()
      ) {
        return;
      }

      this.tickerLoadSub?.unsubscribe();
      this.lastSubscribedKey = key;
      this.ticker.set(null);
      this.errorMessage.set(null);
      this.lastSeenPrice.set(undefined);
      this.previousLastPrice.set(undefined);
      this.lastSeenBid.set(undefined);
      this.lastSeenAsk.set(undefined);
      this.previousBidPrice.set(undefined);
      this.previousAskPrice.set(undefined);
      this.loading.set(true);
      this.tickerLoadSub = this.detailService
        .getTicker(sel.symbol, sel.exchangeId, sel.marketType)
        .subscribe({
          next: (t) => {
            this.loading.set(false);
            this.ticker.set(t);
            if (t) {
              this.registerTickerAssetNames(t);
            }
            if (!this.detailFirstDataLogged) {
              this.detailFirstDataLogged = true;
              bootDiagnostics.mark('detail_first_data');
            }
          },
          error: (err: unknown) => {
            this.loading.set(false);
            this.ticker.set(null);
            this.errorMessage.set(DetailComponent.formatTickerError(err));
          },
        });
    });
    effect(() => {
      const d = this.data();
      if (!d) return;
      this.previousLastPrice.set(this.lastSeenPrice());
      this.lastSeenPrice.set(d.last_price);
      const bid =
        d.bid_price != null && Number.isFinite(Number(d.bid_price))
          ? Number(d.bid_price)
          : undefined;
      const ask =
        d.ask_price != null && Number.isFinite(Number(d.ask_price))
          ? Number(d.ask_price)
          : undefined;
      this.previousBidPrice.set(this.lastSeenBid());
      this.lastSeenBid.set(bid);
      this.previousAskPrice.set(this.lastSeenAsk());
      this.lastSeenAsk.set(ask);
    });
    effect((onCleanup) => {
      const sel = this.selection();
      if (!sel) return;
      let cancelled = false;
      onCleanup(() => {
        cancelled = true;
      });
      const sub = interval(DETAIL_REFRESH_MS)
        .pipe(
          skip(1),
          mergeMap(() =>
            this.detailService.getTicker(
              sel.symbol,
              sel.exchangeId,
              sel.marketType,
            ),
          ),
          takeUntilDestroyed(this.destroyRef),
        )
        .subscribe({
          next: (fresh) => {
            if (cancelled || !fresh) return;
            this.ticker.set(fresh);
          },
        });
      onCleanup(() => sub.unsubscribe());
    });
  }

  protected setActiveChartTab(index: number): void {
    this.activeChartTab.set(index);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(
        DetailComponent.CHART_TAB_STORAGE_KEY,
        String(index),
      );
    }
  }

  protected toggleExpanded(): void {
    this.expandedChange.emit(!this.expanded());
  }

  /**
   * Header chrome: click toggles expand; drag past threshold starts section
   * move (does not toggle).
   */
  protected onChromeMouseDown(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    armSectionHeaderGesture({
      startEvent: event,
      onDragStart: (start) => this.sectionDragStart.emit(start),
      onClick: () => this.toggleExpanded(),
    });
  }

  private registerTickerAssetNames(ticker: DetailTicker): void {
    const baseSym = symbolToBase(ticker.symbol);
    const quoteSym = symbolToQuote(ticker.symbol);
    if (ticker.base_asset_name?.trim()) {
      this.assetDisplayNames.register(baseSym, ticker.base_asset_name);
    }
    if (ticker.quote_asset_name?.trim()) {
      this.assetDisplayNames.register(quoteSym, ticker.quote_asset_name);
    }
  }

  private static getStoredChartTab(): number {
    if (typeof localStorage === 'undefined') return DEFAULT_DETAIL_CHART_TAB;
    const raw = localStorage.getItem(DetailComponent.CHART_TAB_STORAGE_KEY);
    if (raw === null) {
      try {
        localStorage.setItem(
          DetailComponent.CHART_TAB_STORAGE_KEY,
          String(DEFAULT_DETAIL_CHART_TAB),
        );
      } catch {
        // localStorage unavailable; use default without persisting.
      }
      return DEFAULT_DETAIL_CHART_TAB;
    }
    const n = parseInt(raw, 10);
    return n >= 0 && n <= 4 ? n : DEFAULT_DETAIL_CHART_TAB;
  }

  protected formatPrice = formatPrice;
  protected formatChange = formatChange;
  protected formatVolume = formatVolume;
  protected formatPercentage = formatPercentage;
  protected formatInteger = formatInteger;

  protected selectionMarketLabel(): string {
    const sel = this.selection();
    const ticker = this.data();
    const fromTicker = normalizeMarketType(ticker?.market_type);
    const fromSelection = normalizeMarketType(sel?.marketType);
    return `${marketTypeLabel(fromTicker ?? fromSelection)} · Crypto`;
  }

  protected isPerpetualSelection(): boolean {
    const sel = this.selection();
    const ticker = this.data();
    return (
      normalizeMarketType(ticker?.market_type ?? sel?.marketType) ===
      MarketType.Perpetual
    );
  }

  protected formatFundingRate(value: number | null | undefined): string {
    if (value == null || !Number.isFinite(value)) {
      return '—';
    }
    return formatSmallPercentage(value * 100);
  }

  protected formatBasis(value: number | null | undefined): string {
    if (value == null || !Number.isFinite(value)) {
      return '—';
    }
    return formatSmallPercentage(value * 100);
  }

  protected hasPerpetualField(value: number | null | undefined): boolean {
    return value != null && Number.isFinite(value);
  }

  protected formatOpenInterestDelta(value: number | null | undefined): string {
    if (value == null || !Number.isFinite(value)) {
      return '—';
    }
    const sign = value > 0 ? '+' : '';
    return `${sign}${formatVolume(value)}`;
  }

  protected formatLongShortRatio(value: number | null | undefined): string {
    if (value == null || !Number.isFinite(value)) {
      return '—';
    }
    return value.toLocaleString(undefined, { maximumFractionDigits: 2 });
  }

  protected hasLiquidationStats(
    stats: Record<string, unknown> | null | undefined,
  ): boolean {
    if (!stats) return false;
    const count = stats['recent_count'];
    return typeof count === 'number' && Number.isFinite(count) && count > 0;
  }

  protected formatLiquidationSummary(
    stats: Record<string, unknown> | null | undefined,
  ): string {
    if (!stats) return '—';
    const recent = stats['recent_count'];
    const longCount = stats['long_liquidations'];
    const shortCount = stats['short_liquidations'];
    if (typeof recent !== 'number' || !Number.isFinite(recent)) {
      return '—';
    }
    const parts = [`${formatInteger(recent)} recent`];
    if (typeof longCount === 'number' && Number.isFinite(longCount)) {
      parts.push(`${formatInteger(longCount)} long`);
    }
    if (typeof shortCount === 'number' && Number.isFinite(shortCount)) {
      parts.push(`${formatInteger(shortCount)} short`);
    }
    return parts.join(' · ');
  }

  protected exchangeSpecificEntries(
    exchangeId: number,
    data: Record<string, unknown> | null | undefined,
  ): ExchangeSpecificDisplayEntry[] {
    return exchangeSpecificDisplayEntries(exchangeId, data);
  }

  protected exchangeSpecificRows(
    exchangeId: number,
    data: Record<string, unknown> | null | undefined,
  ): ExchangeSpecificDisplayEntry[][] {
    return exchangeSpecificDisplayRows(
      this.exchangeSpecificEntries(exchangeId, data),
    );
  }

  protected hasExchangeSpecific(
    data: Record<string, unknown> | null | undefined,
  ): boolean {
    const sel = this.selection();
    if (!sel || !data) return false;
    return this.exchangeSpecificEntries(sel.exchangeId, data).length > 0;
  }

  protected tradeUrlFor(exchangeId: number, symbol: string): string | null {
    return getExchangeTradeUrl(
      exchangeId,
      symbol,
      this.exchangeService.entryFor(exchangeId),
    );
  }

  /** Quote symbol from pair (e.g. USDT from BTCUSDT). */
  protected getQuoteSymbol(ticker: DetailTicker): string {
    const pair = symbolToPair(ticker.symbol);
    return pair.includes('-') ? pair.split('-')[1] : '';
  }

  /** Base symbol from pair (e.g. BTC from BTCUSDT). */
  protected getBaseSymbol(ticker: DetailTicker): string {
    return symbolToBase(ticker.symbol);
  }

  /** Display name: "Base / Quote" (e.g. Monero / Tether). */
  protected getAssetDisplayName(ticker: DetailTicker): string {
    const base = ticker.base_asset_name?.trim() || symbolToBase(ticker.symbol);
    const pair = symbolToPair(ticker.symbol);
    const quoteSymbol = pair.includes('-') ? pair.split('-')[1] : '';
    const quote = ticker.quote_asset_name?.trim() || quoteSymbol;
    return quote ? `${base} / ${quote}` : base;
  }

  protected priceClass(ticker: DetailTicker): string {
    const ch = ticker.changePercentMidnight ?? ticker.changeMidnight;
    if (ch == null || !Number.isFinite(ch)) return 'detail__value--neutral';
    const rounded = Math.round(ch * 100) / 100;
    if (rounded === 0) return 'detail__value--neutral';
    return rounded > 0 ? 'detail__value--up' : 'detail__value--down';
  }
}
