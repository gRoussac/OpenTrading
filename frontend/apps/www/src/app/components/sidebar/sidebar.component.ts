// Copyright (c) 2026 Interchouette-ITC
// SPDX-License-Identifier: BUSL-1.1

import {
  Component,
  ChangeDetectionStrategy,
  signal,
  computed,
  input,
  inject,
  viewChild,
  OnInit,
  OnDestroy,
  AfterViewInit,
  ElementRef,
  HostListener,
  NgZone,
  output,
  effect,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { CssVarsDirective } from '../../core/directives/css-vars.directive';
import { WatchlistComponent } from '../watchlist/watchlist.component';
import { WatchlistListSelectorComponent } from '../watchlist/watchlist-list-selector/watchlist-list-selector.component';
import { DetailComponent } from '../detail/detail.component';
import { OrderBookPanelComponent } from '../order-book-panel/order-book-panel.component';
import { AlertPanelComponent } from '../alert-panel/alert-panel.component';
import { AlertChromeHeaderComponent } from '../alert-chrome-header/alert-chrome-header.component';
import {
  WidgetbarLayoutService,
  type WidgetbarActiveTab,
} from '../../core/shell/widgetbar-layout.service';
import { WatchlistService } from '../../core/market/watchlist.service';
import type { DetailSelection } from '../../core/market/detail.service';
import { ChartSelectionService } from '../../core/chart/load/chart-selection.service';
import { ExchangeService } from '../../core/market/exchange.service';
import { ElectronMainMenuActionsService } from '../../core/shell/electron-main-menu-actions.service';
import { normalizeMarketType } from '../../core/market/market-type.util';
import type { SymbolSelectedEvent } from '../watchlist/watchlist.component';
import { WATCHLIST_COLORS } from '../../core/constants/colors';
import { getWatchlistColorIndex } from '../../core/market/watchlist-color.util';
import {
  loadSortFromStorage,
  sortItems,
} from '../../core/market/watchlist-sort.util';
import {
  DEFAULT_DETAIL_ORDER_BOOK_EXPANDED,
  DEFAULT_DETAIL_PANEL_EXPANDED,
  DEFAULT_DETAIL_PANEL_HEIGHT_REM,
  DETAIL_PANEL_COLLAPSED_HEIGHT_REM,
  DETAIL_PANEL_MIN_HEIGHT_REM,
  LAYOUT_REM_BASE_PX,
  ORDERBOOK_COLLAPSED_HEIGHT_REM,
  ORDERBOOK_EXPANDED_BODY_MIN_HEIGHT_REM,
  ORDERBOOK_EXPANDED_MIN_HEIGHT_REM,
  WATCHLIST_MIN_HEIGHT_REM,
} from '../../core/constants/first-load.defaults';
import {
  DETAIL_ORDER_BOOK_EXPANDED_STORAGE_KEY,
  DETAIL_PANEL_EXPANDED_STORAGE_KEY,
} from '../../core/constants/storage-keys';
import {
  readOrientationFlag,
  writeOrientationFlag,
} from '../../core/shell/orientation-expand-storage.util';
import {
  type ViewportOrientation,
  viewportOrientation,
} from '../../core/shell/viewport-orientation.util';
import {
  CSS_DETAIL_HEIGHT,
  CSS_INFO_LEFTOVER,
  CSS_LIST_COMPRESS,
  CSS_LIST_CONTENT,
  CSS_LIST_LEFTOVER,
  CSS_OB_LEFTOVER,
  CSS_ORDERBOOK_SLOT,
  DETAIL_MIN_EPSILON,
  INFO_COLLAPSED_DRAG_LOG_THROTTLE_MS,
  INFO_DRAG_LOG_THROTTLE_MS,
  LAYOUT_FLOOR_SLACK_REM,
  LAYOUT_NEAR_ZERO_REM,
  OB_DRAG_BLOCKED_LOG_THROTTLE_MS,
  OB_DRAG_LOG_THROTTLE_MS,
  OB_EXPANDED_EPSILON,
  SEL_DETAIL_HEADER,
  SEL_DETAIL_LOADING_BLOCK,
  SEL_ORDERBOOK_MOVE_HANDLE,
  SEL_WIDGET_DETAIL,
  SEL_WIDGET_OB,
  SEL_WIDGET_WATCHLIST,
  SEL_WIDGETBAR_INFO_LEFTOVER,
  SEL_WIDGETBAR_OB_LEFTOVER,
} from './layout/sidebar-layout.constants';
import {
  remAboveFloor,
  remNearZero,
  remRound2,
} from './layout/sidebar-layout-rem';
import {
  buildInfoLayoutDebug as buildInfoLayoutDebugFromHost,
  buildObLayoutDebug as buildObLayoutDebugFromHost,
  clearOtSidebarProbe,
  collectSidebarDump as collectSidebarDumpFromHost,
  installOtSidebarProbe,
  isInfoLayoutDebugEnabled as readInfoLayoutDebugEnabled,
  isObLayoutDebugEnabled as readObLayoutDebugEnabled,
  layoutLogTiming,
  sidebarProbeHelpText,
  writeInfoLayoutLine,
  writeInfoLayoutSnapshot,
  writeObLayoutLine,
  writeObLayoutSnapshot,
  type SidebarDumpHost,
  type SidebarDumpPayload,
} from './layout/sidebar-layout-debug';
import {
  paintOrderbookDragCss as writeOrderbookDragCss,
  paintOrderbookSlotCss as writeOrderbookSlotCss,
} from './layout/sidebar-layout-paint';
import {
  isOrderbookFoldParked as foldParkedFromRems,
  isOrderbookWallsFloorHeld as wallsFloorHeldFromRems,
  planExpandOrderBookInPlace,
  planFoldOrderBookDown,
  planListLeftoverCompressDelta,
  planMaxExpandRem,
  planSyncListContentRem,
  planUnfoldFromListLeftover as planUnfoldListLeftover,
  type OrderbookDragBaselines,
} from './layout/sidebar-layout-ob-drag';
import {
  planClampExpandedOrderbookHeight,
  planFitStackToPage,
} from './layout/sidebar-layout-fit-stack';
import {
  planContentFitRem,
  planHealOverstatedContentFitCeiling,
} from './layout/sidebar-layout-content-fit';

/** Active widgetbar tab id (`base` | `alerts`). */
export type WidgetbarTab = WidgetbarActiveTab;

type WidgetbarResizeTarget = 'watchlist-orderbook' | 'orderbook-detail';

/**
 * Widgetbar host: watchlist, detail, order book, and alerts tab.
 */
@Component({
  selector: 'app-sidebar',
  imports: [
    CommonModule,
    WatchlistComponent,
    WatchlistListSelectorComponent,
    DetailComponent,
    OrderBookPanelComponent,
    AlertPanelComponent,
    AlertChromeHeaderComponent,
    CssVarsDirective,
  ],
  templateUrl: './sidebar.component.html',
  styleUrl: './sidebar.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SidebarComponent implements OnInit, AfterViewInit, OnDestroy {
  readonly collapsed = input<boolean>(false);
  readonly toggleSidebar = output<void>();
  readonly expandSidebar = output<void>();

  private readonly watchlistRef = viewChild(WatchlistComponent);
  private readonly watchlistListSelectorRef = viewChild(
    WatchlistListSelectorComponent,
  );
  private readonly widgetbarPageRef =
    viewChild<ElementRef<HTMLElement>>('widgetbarPage');
  private readonly watchlistService = inject(WatchlistService);
  private readonly chartSelectionService = inject(ChartSelectionService);
  private readonly exchangeService = inject(ExchangeService);
  private readonly mainMenuActions = inject(ElectronMainMenuActionsService);

  protected readonly activeTab = signal<WidgetbarTab>('base');
  protected readonly detailHeightRem = signal(1000);
  protected readonly detailMinHeightRem = DETAIL_PANEL_MIN_HEIGHT_REM;
  protected readonly detailCollapsedHeightRem =
    DETAIL_PANEL_COLLAPSED_HEIGHT_REM;
  protected readonly detailExpanded = signal(
    SidebarComponent.getStoredDetailExpanded(),
  );
  protected readonly orderbookHeightRem = signal(
    ORDERBOOK_COLLAPSED_HEIGHT_REM,
  );
  /** Extra rem under list rows; moves the order book header down. */
  protected readonly listLeftoverRem = signal(0);
  /** Shrinks list max-height; moves the order book header up. */
  protected readonly listCompressRem = signal(0);
  /** Rem row between order book bottom and detail handle. */
  protected readonly obLeftoverRem = signal(0);
  /**
   * Rem row below collapsed detail. Holds freed body height so collapse
   * keeps the same detail top edge (detail is the last docked row).
   */
  protected readonly infoLeftoverRem = signal(0);
  /** Natural watchlist content height (rows + chrome) for compress math/CSS. */
  protected readonly listContentRem = signal(1000);
  protected readonly orderBookExpanded = signal(
    SidebarComponent.getStoredOrderBookExpanded(),
  );
  protected readonly chartSelection = this.chartSelectionService.selection;
  protected readonly WATCHLIST_COLORS = WATCHLIST_COLORS;
  protected readonly watchlistLists = this.watchlistService.watchlistLists;
  protected readonly activeListId = this.watchlistService.currentActiveListId;

  /** Maps a watchlist entry to its display color index. */
  protected getListColorIndex(list: { color_index?: number }): number {
    return getWatchlistColorIndex(list);
  }

  private readonly widgetbarLayout = inject(WidgetbarLayoutService);
  private readonly ngZone = inject(NgZone);

  private detailResizing = false;
  /** True while a widgetbar handle drag is active (blocks list hover). */
  protected readonly layoutResizing = signal(false);
  private resizeTarget: WidgetbarResizeTarget | null = null;
  private resizePageEl: HTMLElement | null = null;
  /** Drag-start snapshot of all rem/px values — reset on each drag-start. */
  private resizeStartClientY = 0;
  private resizeStartOrderbookRem = 0;
  private resizeStartListLeftoverRem = 0;
  private resizeStartListCompressRem = 0;
  private resizeStartObLeftoverRem = 0;
  private resizeStartInfoLeftoverRem = 0;
  private resizeStartListContentRem = 0;
  /**
   * Natural watchlist content at OB/detail drag start (may exceed the frozen
   * `--list-content-rem` CSS baseline). Used only for compress room caps.
   */
  private resizeStartListContentMeasuredRem = 0;
  private resizeStartDetailRem = 0;
  private resizeStartDetailPaintedRem = 0;
  private resizeStartInfoTopPx = 0;
  private resizeStartMaxInfoTopPx: number | null = null;
  private resizeStartObTopPx = 0;
  private resizeStartMaxObTopPx: number | null = null;
  private detailResizeMoveListener: ((e: MouseEvent) => void) | null = null;
  private detailResizeUpListener: (() => void) | null = null;
  /** Throttle for collapsed detail drag-move console logs. */
  private infoLayoutDragLogAtMs = 0;
  /** Drag gesture start timestamp for detail layout debug timing. */
  private infoLayoutDragStartedAtMs: number | null = null;
  /** Last detail layout debug log timestamp for delta timing. */
  private infoLayoutLastLogAtMs: number | null = null;
  /** Throttle for OB drag-move console logs. */
  private obLayoutDragLogAtMs = 0;
  /** Drag gesture start timestamp for OB debug timing. */
  private obLayoutDragStartedAtMs: number | null = null;
  /** Last OB debug log timestamp for delta timing. */
  private obLayoutLastLogAtMs: number | null = null;
  /**
   * Prior move-frame painted OB top + absolute deltaRem. Used to detect
   * real no-motion (pointer advanced, top unchanged) — same-frame
   * before/after tops match under absolute rem recompute and are not a signal.
   */
  private obLayoutPrevObTopPx: number | null = null;
  private obLayoutPrevDeltaRem: number | null = null;
  /** Last applied viewport orientation for layout buckets. */
  private lastOrientation: ViewportOrientation = viewportOrientation();
  /** Debounce handle for orientation-cross resize flip. */
  private orientationResizeTimer: ReturnType<typeof setTimeout> | null = null;
  /** Flip deferred because a handle drag was active across the cross. */
  private orientationFlipDeferred = false;

  /** detail panel row height (expanded body or collapsed header). */
  protected readonly detailSlotRem = computed(() =>
    this.detailExpanded()
      ? this.detailHeightRem()
      : DETAIL_PANEL_COLLAPSED_HEIGHT_REM,
  );

  /**
   * Watchlist row count only — skip normalize on same-length array replacement.
   */
  private readonly watchlistLen = computed(
    () => this.watchlistService.currentListItems().length,
  );

  /** Height reserved for the order book section (collapsed or expanded). */
  private orderbookHeightBeforeCollapseRem: number | null = null;
  /** Expanded detail height remembered across collapse. */
  private detailHeightBeforeCollapseRem: number | null = null;
  /**
   * Content-fit ceiling for collapsed drag-up. From measured content only —
   * not from slot/gap rem (those can exceed content).
   */
  private detailContentFitCeilingRem: number | null = null;
  /** Last scrollHeight measure while the detail body was painted. */
  private detailContentNaturalRem: number | null = null;
  /**
   * Preferred expanded OB body height. Fit/clamp may shed below this; normalize
   * grows back when room returns.
   */
  private orderbookHeightTargetRem: number | null = null;

  /** Order book section height — collapsed = header only; expanded may shrink under detail. */
  protected readonly orderbookSlotRem = computed(() => {
    if (!this.chartSelection()) {
      return 0;
    }
    if (!this.orderBookExpanded()) {
      return ORDERBOOK_COLLAPSED_HEIGHT_REM;
    }
    return Math.max(ORDERBOOK_COLLAPSED_HEIGHT_REM, this.orderbookHeightRem());
  });

  /** CSS custom properties for the resizable widgetbar page. */
  protected readonly pageCssVars = computed(() => ({
    [CSS_DETAIL_HEIGHT]: `${this.detailSlotRem()}rem`,
    '--detail-min-height-rem': `${
      this.detailExpanded()
        ? this.detailMinHeightRem
        : this.detailCollapsedHeightRem
    }rem`,
    [CSS_ORDERBOOK_SLOT]: `${this.orderbookSlotRem()}rem`,
    [CSS_LIST_LEFTOVER]: `${this.listLeftoverRem()}rem`,
    [CSS_LIST_COMPRESS]: `${this.listCompressRem()}rem`,
    [CSS_LIST_CONTENT]: `${this.listContentRem()}rem`,
    [CSS_OB_LEFTOVER]: `${this.obLeftoverRem()}rem`,
    [CSS_INFO_LEFTOVER]: `${this.infoLeftoverRem()}rem`,
  }));

  /** True when the middle order book block is in the layout. */
  protected readonly showOrderBookSection = computed(
    () => !!this.chartSelection(),
  );

  protected readonly orderBookSupportedForSelection = computed(() => {
    const sel = this.chartSelection();
    if (!sel) return true;
    this.exchangeService.exchanges();
    return this.exchangeService.orderBookSupported(sel.exchangeId);
  });

  protected readonly orderBookFallbackBid = computed(
    () => this.bidAskForSelection().bid,
  );
  protected readonly orderBookFallbackAsk = computed(
    () => this.bidAskForSelection().ask,
  );

  /** Returns the current bid and ask for the selected market, or null when unavailable. */
  private bidAskForSelection(): { bid: number | null; ask: number | null } {
    const sel = this.chartSelection();
    if (!sel) return { bid: null, ask: null };
    const item = this.watchlistService
      .currentListItems()
      .find(
        (row) =>
          row.symbol === sel.symbol &&
          row.exchange_id === sel.exchangeId &&
          normalizeMarketType(row.market_type) ===
            normalizeMarketType(sel.marketType),
      );
    return {
      bid:
        item?.bidPrice != null && Number.isFinite(item.bidPrice)
          ? item.bidPrice
          : null,
      ask:
        item?.askPrice != null && Number.isFinite(item.askPrice)
          ? item.askPrice
          : null,
    };
  }

  /** Wires menu add-symbol requests, default selection, and layout normalize. */
  constructor() {
    effect(() => {
      if (this.mainMenuActions.addSymbolRequest() > 0) {
        this.openAddSymbol();
      }
    });
    effect(() => {
      if (this.activeTab() !== 'base') return;
      const items = this.watchlistService.currentListItems();
      if (items.length === 0) return;
      if (!items.some((i) => i.price > 0)) return;
      const current = this.chartSelectionService.selection();
      const inList = (s: DetailSelection) =>
        items.some(
          (i) =>
            i.symbol === s.symbol &&
            i.exchange_id === s.exchangeId &&
            normalizeMarketType(i.market_type) ===
              normalizeMarketType(s.marketType),
        );
      if (current && inList(current)) return;
      const sort = loadSortFromStorage();
      const sorted = sortItems(items, sort.column, sort.direction);
      const first = sorted[0];
      const selection: DetailSelection = {
        symbol: first.symbol,
        exchangeId: first.exchange_id,
        exchange: first.exchange,
        marketType: normalizeMarketType(first.market_type),
      };
      this.chartSelectionService.setSelection(selection);
    });
    effect(() => {
      this.chartSelection();
      this.orderBookExpanded();
      this.detailExpanded();
      // Length only — price ticks replace the items array without changing count.
      this.watchlistLen();
      queueMicrotask(() => this.normalizeLayoutRems());
    });
  }

  /** Loads exchanges and hydrates panel heights and active tab from storage. */
  ngOnInit(): void {
    void this.exchangeService.load();
    this.lastOrientation = viewportOrientation();
    this.hydrateLayoutFromBucket(this.lastOrientation, 'hydrate');
    if (!this.orderBookExpanded()) {
      this.orderbookHeightBeforeCollapseRem = this.orderbookHeightRem();
      this.noteOrderbookHeightTarget(this.orderbookHeightRem());
      this.orderbookHeightRem.set(ORDERBOOK_COLLAPSED_HEIGHT_REM);
    } else if (this.orderbookHeightRem() <= OB_EXPANDED_EPSILON) {
      // Expand flag without body height (missing/stale height key) — grow once
      // the page is measurable.
      queueMicrotask(() => {
        const page = this.pageEl();
        if (!page || !this.orderBookExpanded()) {
          return;
        }
        if (this.orderbookHeightRem() > OB_EXPANDED_EPSILON) {
          return;
        }
        this.expandOrderBookInPlace(page, this.measureMaxExpandRem(page));
        this.noteOrderbookHeightTarget(this.orderbookHeightRem());
        this.paintOrderbookSlotCss(page);
        this.normalizeLayoutRems();
      });
    } else {
      this.noteOrderbookHeightTarget(this.orderbookHeightRem());
      if (this.obLeftoverRem() > LAYOUT_NEAR_ZERO_REM) {
        queueMicrotask(() => {
          const page = this.pageEl();
          if (!page || !this.orderBookExpanded()) {
            return;
          }
          const storedObLeftover = this.obLeftoverRem();
          if (storedObLeftover <= LAYOUT_NEAR_ZERO_REM) {
            return;
          }
          // Expanded + stored ob-leftover: fold leftover rem into height.
          this.orderbookHeightRem.set(
            this.orderbookHeightRem() + storedObLeftover,
          );
          this.obLeftoverRem.set(0);
          page.style.setProperty(CSS_OB_LEFTOVER, '0rem');
          this.paintOrderbookSlotCss(page);
          this.normalizeLayoutRems();
        });
      }
    }
    this.activeTab.set(this.widgetbarLayout.getActiveTab());
  }

  /** Normalizes panel heights after the view is ready. */
  ngAfterViewInit(): void {
    this.installSidebarProbe();
    queueMicrotask(() => {
      this.normalizeLayoutRems();
      // Post-paint snapshot (debug on) — after view, not ngOnInit null geometry.
      this.logObLayoutState('ready');
    });
  }

  /** Stops an in-progress detail-panel resize. */
  ngOnDestroy(): void {
    if (this.orientationResizeTimer != null) {
      clearTimeout(this.orientationResizeTimer);
      this.orientationResizeTimer = null;
    }
    this.clearDetailResizeListeners();
    this.clearSidebarProbe();
  }

  /** Keeps order book + information within the page under the list minimum. */
  private normalizeLayoutRems(): void {
    if (this.detailResizing) {
      return;
    }
    const page = this.widgetbarPageRef()?.nativeElement ?? this.resizePageEl;
    if (!page) {
      return;
    }
    const pageHeightPx = this.pageHeightPx(page);
    if (pageHeightPx <= 0) {
      return;
    }

    // Resolve list content before clamping the order book — the 1000rem
    // placeholder must not be treated as a real list height.
    this.syncListContentRem(page);

    if (this.showOrderBookSection() && this.orderBookExpanded()) {
      const atFloor = this.orderbookHeightRem() <= OB_EXPANDED_EPSILON;
      const target = this.orderbookHeightTargetRem;
      // Expanded flag with collapsed body (stale height key, or failed hydrate):
      // grow when the target is missing or still above the floor.
      if (atFloor && (target == null || target > OB_EXPANDED_EPSILON)) {
        const floor = ORDERBOOK_COLLAPSED_HEIGHT_REM;
        const compress = this.listCompressRem();
        if (compress > LAYOUT_NEAR_ZERO_REM) {
          // Undo stale grow-up: compress remains after height was wiped to floor.
          // Never leave expanded height between collapsed and walls (5.8125 bug).
          const converted = floor + compress;
          this.listCompressRem.set(0);
          this.orderbookHeightRem.set(converted);
          const want = Math.max(ORDERBOOK_EXPANDED_MIN_HEIGHT_REM, converted);
          this.noteOrderbookHeightTarget(want);
          this.expandOrderBookInPlace(page, want, {
            allowListCompress: true,
          });
          this.paintOrderbookSlotCss(page);
        } else {
          const desired =
            target != null && target > floor + 0.01
              ? target
              : this.measureMaxExpandRem(page);
          const want = Math.max(
            ORDERBOOK_EXPANDED_MIN_HEIGHT_REM,
            desired > floor + 0.01
              ? desired
              : floor +
                  Math.min(
                    8,
                    Math.max(
                      4,
                      this.measureMainLeftoverBelowOrderbookRem(page),
                    ),
                  ),
          );
          this.noteOrderbookHeightTarget(want);
          this.expandOrderBookInPlace(page, want, {
            allowListCompress: true,
          });
          this.paintOrderbookSlotCss(page);
        }
      }
      this.clampExpandedOrderbookHeight(page, pageHeightPx);
      // CSS minmax(0, 1fr) can still paint a mid gap when rem floor is 0.
      // Fold painted leftover into the book so the void under bids disappears.
      if (!this.detailResizing && !this.layoutResizing()) {
        const paintedMid = this.measureObLeftoverRem(page);
        if (paintedMid > LAYOUT_NEAR_ZERO_REM) {
          this.orderbookHeightRem.set(this.orderbookHeightRem() + paintedMid);
          this.obLeftoverRem.set(0);
          page.style.setProperty(CSS_OB_LEFTOVER, '0rem');
          this.paintOrderbookSlotCss(page);
          this.clampExpandedOrderbookHeight(page, pageHeightPx);
        }
      }
    }

    this.fitStackToPage(page, pageHeightPx);
    // Expanded detail docks to page bottom — clear info-leftover.
    if (
      this.detailExpanded() &&
      this.infoLeftoverRem() > LAYOUT_NEAR_ZERO_REM
    ) {
      this.infoLeftoverRem.set(0);
      page.style.setProperty(CSS_INFO_LEFTOVER, '0rem');
    }
    // Keep drag rem within page room so max-height cannot read as ~infinite.
    if (this.detailExpanded()) {
      this.updateDetailContentFitFromPage(page);
      const fit = this.detailContentFitRem();
      if (this.detailHeightRem() > fit + LAYOUT_NEAR_ZERO_REM) {
        if (this.orderBookExpanded()) {
          // When pageCap undershoots painted detail, shed OB height first
          // (do not shrink detail while OB is expanded).
          const over = this.detailHeightRem() - fit;
          const ob = this.orderbookHeightRem();
          const room = Math.max(0, ob - ORDERBOOK_EXPANDED_MIN_HEIGHT_REM);
          const cut = Math.min(over, room);
          if (cut > LAYOUT_NEAR_ZERO_REM) {
            this.orderbookHeightRem.set(ob - cut);
            this.paintOrderbookSlotCss(page);
          }
        } else {
          this.detailHeightRem.set(fit);
        }
      }
      this.detailHeightRem.set(
        this.clampDetailRem(this.detailHeightRem(), page, pageHeightPx),
      );
      page.style.setProperty(CSS_DETAIL_HEIGHT, `${this.detailSlotRem()}rem`);
    } else {
      // Collapsed: do not clamp info-leftover (would shrink section via 1fr mid).
      const fit = this.detailContentFitForCollapsedClimbRem(page);
      if (this.detailHeightRem() > fit + LAYOUT_NEAR_ZERO_REM) {
        this.detailHeightRem.set(fit);
      }
    }
    this.restoreExpandedOrderbookIfRoom(page, pageHeightPx);
    this.logInfoLayout('normalize', { onlyIfStuck: true });
  }

  /** Remembers preferred expanded OB height (ignores floor-or-below). */
  private noteOrderbookHeightTarget(rem: number): void {
    if (rem <= OB_EXPANDED_EPSILON) {
      return;
    }
    this.orderbookHeightTargetRem = rem;
  }

  /**
   * After a short-page shed, grow expanded OB toward the preferred target when
   * the stack has room. Uses in-place grow only (no ob-leftover raise).
   */
  private restoreExpandedOrderbookIfRoom(
    page: HTMLElement,
    pageHeightPx: number,
  ): void {
    if (!this.showOrderBookSection() || !this.orderBookExpanded()) {
      return;
    }
    if (this.isOrderbookFoldParked() || this.isOrderbookWallsFloorHeld()) {
      return;
    }
    const target = this.orderbookHeightTargetRem;
    if (target == null) {
      return;
    }
    const current = this.orderbookHeightRem();
    if (current >= target - LAYOUT_NEAR_ZERO_REM) {
      return;
    }
    const pageRem = this.pxToRem(pageHeightPx);
    const listRem = this.effectiveListRem(page);
    const infoHandleRem = this.pxToRem(
      (
        page.querySelector(
          '[data-test-id="widgetbar-info-handle"]',
        ) as HTMLElement | null
      )?.offsetHeight ?? 0,
    );
    // Count info handle + collapsed info-leftover so used rem is not understated.
    const used =
      listRem +
      this.listLeftoverRem() +
      this.topHandleRem(page) +
      current +
      this.obLeftoverRem() +
      infoHandleRem +
      this.detailSlotRem() +
      (this.detailExpanded() ? 0 : this.infoLeftoverRem());
    const room = pageRem - used;
    if (room < LAYOUT_NEAR_ZERO_REM) {
      return;
    }
    const want = Math.min(target, current + room);
    this.expandOrderBookInPlace(page, want, { allowListCompress: false });
    // Leave remaining gap as free space; do not raise ob-leftover to fill it.
    this.paintOrderbookSlotCss(page);
    if (this.orderbookHeightRem() > current + LAYOUT_NEAR_ZERO_REM) {
      this.logObLayoutState('restore-grow');
    }
  }

  /**
   * Expanded OB at walls with list-leftover and flush mid (fold-parked).
   * Detail expand state is not consulted.
   */
  private isOrderbookFoldParked(): boolean {
    return foldParkedFromRems({
      orderBookExpanded: this.orderBookExpanded(),
      listLeftoverRem: this.listLeftoverRem(),
      obLeftoverRem: this.obLeftoverRem(),
      orderbookHeightRem: this.orderbookHeightRem(),
    });
  }

  /**
   * Walls-floor hold while a taller preferred target remains.
   * Normalize must not auto-grow the book.
   */
  private isOrderbookWallsFloorHeld(): boolean {
    return wallsFloorHeldFromRems({
      orderBookExpanded: this.orderBookExpanded(),
      heightTargetRem: this.orderbookHeightTargetRem,
      detailExpanded: this.detailExpanded(),
      infoLeftoverRem: this.infoLeftoverRem(),
      orderbookHeightRem: this.orderbookHeightRem(),
      obLeftoverRem: this.obLeftoverRem(),
      listLeftoverRem: this.listLeftoverRem(),
      detailHeightRem: this.detailHeightRem(),
    });
  }

  /**
   * When the painted stack exceeds the page, shed rem in order: ob-leftover,
   * list-leftover, expanded OB body, detail above min (OB collapsed only),
   * list compress, collapsed info-leftover. Grow-down must sync painted mid
   * into the leftover signal first so mid→OB stays zero-sum.
   */
  private fitStackToPage(page: HTMLElement, pageHeightPx: number): void {
    const infoHandle = this.pxToRem(
      (
        page.querySelector(
          '[data-test-id="widgetbar-info-handle"]',
        ) as HTMLElement | null
      )?.offsetHeight ?? 0,
    );
    // Collapsed detail uses slot rem so painted expanded height cannot
    // double-count with parked info-leftover.
    const detail = this.detailExpanded()
      ? this.layoutDetailRem(page)
      : DETAIL_PANEL_COLLAPSED_HEIGHT_REM;
    const plan = planFitStackToPage({
      pageRem: this.pxToRem(pageHeightPx),
      listRem: this.effectiveListRem(page),
      topHandleRem: this.topHandleRem(page),
      infoHandleRem: infoHandle,
      listLeftoverRem: this.listLeftoverRem(),
      obLeftoverRem: this.obLeftoverRem(),
      infoLeftoverRem: this.infoLeftoverRem(),
      orderbookSlotRem: this.orderbookSlotRem(),
      detailRem: detail,
      detailExpanded: this.detailExpanded(),
      orderBookExpanded: this.orderBookExpanded(),
      showOrderBookSection: this.showOrderBookSection(),
      foldParked: this.isOrderbookFoldParked(),
      listCompressRem: this.listCompressRem(),
      orderbookHeightTargetRem: this.orderbookHeightTargetRem,
      orderbookExpandedMinRem: ORDERBOOK_EXPANDED_MIN_HEIGHT_REM,
      detailPanelMinRem: DETAIL_PANEL_MIN_HEIGHT_REM,
      watchlistMinRem: WATCHLIST_MIN_HEIGHT_REM,
    });
    if (!plan) {
      return;
    }
    if (plan.noteHeightTargetRem != null) {
      this.noteOrderbookHeightTarget(plan.noteHeightTargetRem);
    }
    if (plan.orderbookHeightRem != null) {
      this.orderbookHeightRem.set(plan.orderbookHeightRem);
    }
    if (plan.detailHeightRem != null) {
      this.detailHeightRem.set(plan.detailHeightRem);
    }
    this.listCompressRem.set(plan.listCompressRem);
    this.listLeftoverRem.set(plan.listLeftoverRem);
    this.obLeftoverRem.set(plan.obLeftoverRem);
    this.infoLeftoverRem.set(plan.infoLeftoverRem);
  }

  /**
   * Keeps `listContentRem` aligned with measured watchlist content.
   * When raising content under compress, raises compress by the same delta.
   */
  private syncListContentRem(page: HTMLElement): void {
    const plan = planSyncListContentRem({
      listContentRem: this.listContentRem(),
      listCompressRem: this.listCompressRem(),
      measuredRem: this.measureWatchlistContentRem(page),
      bootstrapPlaceholderRem: 999,
    });
    if (!plan) {
      return;
    }
    this.listContentRem.set(plan.listContentRem);
    this.listCompressRem.set(plan.listCompressRem);
  }

  /**
   * Fits list + ob-leftover + order book into the main pane. Prefers shedding
   * ob-leftover before shrinking the expanded book so painted OB height holds
   * when the page still has leftover.
   */
  private clampExpandedOrderbookHeight(
    page: HTMLElement,
    pageHeightPx: number,
  ): void {
    if (
      this.orderbookHeightRem() + LAYOUT_NEAR_ZERO_REM <
      ORDERBOOK_EXPANDED_MIN_HEIGHT_REM
    ) {
      this.expandOrderBookInPlace(page, ORDERBOOK_EXPANDED_MIN_HEIGHT_REM, {
        allowListCompress: true,
      });
      this.paintOrderbookSlotCss(page);
    }
    const listRem = this.effectiveListRem(page);
    const detailRem = this.layoutDetailRem(page);
    const wallsFloor = ORDERBOOK_EXPANDED_MIN_HEIGHT_REM;
    const collapsedFloor = ORDERBOOK_COLLAPSED_HEIGHT_REM;
    const budget =
      this.mainPaneRem(page, pageHeightPx, detailRem) -
      listRem -
      this.topHandleRem(page);
    const listLeftover = this.listLeftoverRem();
    const protectListLeftover =
      this.isOrderbookFoldParked() ||
      this.isOrderbookWallsFloorHeld() ||
      (listLeftover > LAYOUT_NEAR_ZERO_REM &&
        remNearZero(this.obLeftoverRem()) &&
        this.detailExpanded() &&
        this.detailHeightRem() <=
          DETAIL_PANEL_MIN_HEIGHT_REM + LAYOUT_FLOOR_SLACK_REM);
    const plan = planClampExpandedOrderbookHeight({
      budgetRem: budget,
      listLeftoverRem: listLeftover,
      orderbookHeightRem: this.orderbookHeightRem(),
      wallsFloorRem: wallsFloor,
      collapsedFloorRem: collapsedFloor,
      protectListLeftover,
      heightTargetRem: this.orderbookHeightTargetRem,
    });
    if (plan.noteHeightTargetRem != null) {
      this.noteOrderbookHeightTarget(plan.noteHeightTargetRem);
    }
    this.listLeftoverRem.set(plan.listLeftoverRem);
    this.orderbookHeightRem.set(plan.orderbookHeightRem);
  }

  /**
   * Effective watchlist height rem: uses `listContentRem` signal when
   * initialized (< 999), else falls back to the painted element height.
   */
  private effectiveListRem(page: HTMLElement): number {
    return this.listContentRem() < 999
      ? Math.max(
          WATCHLIST_MIN_HEIGHT_REM,
          this.listContentRem() - this.listCompressRem(),
        )
      : this.paintedListRem(page);
  }

  /** Painted watchlist block height in rem (after compress / max-height). */
  private paintedListRem(page: HTMLElement): number {
    const wl = page.querySelector(SEL_WIDGET_WATCHLIST) as HTMLElement | null;
    if (!wl) {
      return WATCHLIST_MIN_HEIGHT_REM;
    }
    return Math.max(WATCHLIST_MIN_HEIGHT_REM, this.pxToRem(wl.offsetHeight));
  }

  /**
   * Max expanded height without pushing detail: ob-leftover + empty main below
   * the book + list-leftover + remaining list compress, capped by the page under Info.
   */
  private measureMaxExpandRem(page: HTMLElement): number {
    this.syncListContentRem(page);
    const floor = ORDERBOOK_COLLAPSED_HEIGHT_REM;
    let pageCapRem: number | null = null;
    const pageHeightPx = this.pageHeightPx(page);
    if (pageHeightPx > 0) {
      pageCapRem =
        this.mainPaneRem(page, pageHeightPx, this.layoutDetailRem(page)) -
        WATCHLIST_MIN_HEIGHT_REM -
        this.topHandleRem(page);
    }
    return planMaxExpandRem({
      floorRem: floor,
      orderbookHeightRem: this.orderbookHeightRem(),
      growDownRem: this.measureObLeftoverRem(page),
      listLeftoverRem: this.listLeftoverRem(),
      listCompressRem: this.listCompressRem(),
      listContentRem: this.listContentRem(),
      watchlistMinRem: WATCHLIST_MIN_HEIGHT_REM,
      pageCapRem,
    });
  }

  /**
   * Expand in place: prefer grow-down into ob-leftover and empty space below the
   * book (OB header + detail stay). Grow-up eats list-leftover; list compress only
   * when `allowListCompress` is true (open mid must pass desired ≤ intoMid so
   * list-leftover is not eaten).
   */
  private expandOrderBookInPlace(
    page: HTMLElement,
    desiredRem: number,
    options?: { allowListCompress?: boolean },
  ): void {
    const allowListCompress = options?.allowListCompress !== false;
    const floor = ORDERBOOK_COLLAPSED_HEIGHT_REM;
    this.syncListContentRem(page);
    const before = this.orderbookHeightRem();
    // Painted 1fr is grow-down room only — do not write it into leftover rem.
    const growDownRoom = this.measureObLeftoverRem(page);

    let pageMainPaneRem: number | null = null;
    const pageHeightPx = this.pageHeightPx(page);
    if (pageHeightPx > 0) {
      pageMainPaneRem = this.mainPaneRem(
        page,
        pageHeightPx,
        this.layoutDetailRem(page),
      );
    }

    const plan = planExpandOrderBookInPlace({
      desiredRem,
      floorRem: floor,
      beforeRem: before,
      growDownRoomRem: growDownRoom,
      signalObLeftoverRem: this.obLeftoverRem(),
      listLeftoverRem: this.listLeftoverRem(),
      listCompressRem: this.listCompressRem(),
      listContentRem: this.listContentRem(),
      watchlistMinRem: WATCHLIST_MIN_HEIGHT_REM,
      allowListCompress,
      pageMainPaneRem,
      topHandleRem: this.topHandleRem(page),
    });
    this.listLeftoverRem.set(plan.listLeftoverRem);
    this.listCompressRem.set(plan.listCompressRem);
    this.orderbookHeightRem.set(plan.nextHeightRem);
    this.obLeftoverRem.set(plan.obLeftoverRem);
  }

  /**
   * On detail drag start: sync ob-leftover signal to painted mid (`1fr`)
   * so chrome drag can consume painted room without changing detail height.
   */
  private parkLeftoverAsObLeftover(page: HTMLElement): void {
    const painted = this.measureObLeftoverRem(page);
    if (painted <= this.obLeftoverRem() + LAYOUT_NEAR_ZERO_REM) {
      return;
    }
    this.obLeftoverRem.set(painted);
    page.style.setProperty(CSS_OB_LEFTOVER, `${painted}rem`);
  }

  /** Writes `--orderbook-slot-rem` to the page element CSS when the value changes. */
  private paintOrderbookSlotCss(page: HTMLElement | null): void {
    if (!page) {
      return;
    }
    writeOrderbookSlotCss(page, this.orderbookSlotRem());
  }

  /** Converts a CSS pixel value to rem using the fixed base of `LAYOUT_REM_BASE_PX`. */
  private pxToRem(px: number): number {
    return px / LAYOUT_REM_BASE_PX;
  }

  /** Returns the widgetbar page element or null when not yet in the DOM. */
  private pageEl(): HTMLElement | null {
    return this.widgetbarPageRef()?.nativeElement ?? null;
  }

  /** Returns the rendered height of the widgetbar page element in CSS pixels. */
  private pageHeightPx(page: HTMLElement): number {
    return page.clientHeight || page.getBoundingClientRect().height;
  }

  /** Returns the sum height in pixels of all `.widgetbar-widgethandle` elements on the page. */
  private totalHandleHeightPx(page: HTMLElement): number {
    let total = 0;
    page.querySelectorAll('.widgetbar-widgethandle').forEach((handle) => {
      if (handle instanceof HTMLElement) {
        total += handle.offsetHeight;
      }
    });
    return total;
  }

  /** Clamps a candidate detail height to the valid range within the available page space. */
  private clampDetailRem(
    rem: number,
    page: HTMLElement,
    pageHeightPx: number,
    orderbookRem: number = this.orderbookSlotRem(),
  ): number {
    const minRem = DETAIL_PANEL_MIN_HEIGHT_REM;
    const handleRem = this.pxToRem(this.totalHandleHeightPx(page));
    const pageRem = this.pxToRem(pageHeightPx);
    const listRem = this.effectiveListRem(page);
    // Prefer signal leftover during detail drag / collapsed / short detail.
    // Expanded + tall detail: budget painted mid (do not write mid into signal).
    const paintedDetail = this.paintedDetailRem(page);
    const obLeftoverForBudget =
      this.detailResizing ||
      !this.orderBookExpanded() ||
      paintedDetail <= minRem + LAYOUT_NEAR_ZERO_REM
        ? this.obLeftoverRem()
        : this.measureObLeftoverRem(page);
    const maxFromLayout =
      pageRem -
      handleRem -
      orderbookRem -
      listRem -
      this.listLeftoverRem() -
      obLeftoverForBudget;
    if (!Number.isFinite(rem)) {
      return minRem;
    }
    const clamped = Math.min(maxFromLayout, Math.max(minRem, rem));
    // Outside detail drag with expanded OB: keep rem; during drag use budget.
    if (
      this.orderBookExpanded() &&
      !this.detailResizing &&
      rem - clamped > LAYOUT_NEAR_ZERO_REM
    ) {
      return Math.max(minRem, rem);
    }
    return clamped;
  }

  /** Activates the watchlist identified by `listId` when its color bullet is clicked. */
  protected onColorBulletClick(listId: number, event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    this.watchlistService.setActiveListId(listId);
  }

  /** Opens the add-symbol dialog in the embedded watchlist. */
  protected openAddSymbol(): void {
    this.watchlistRef()?.openAddDialog();
  }

  /** Forwards the add-list request to the watchlist list-selector component. */
  protected onWatchlistAddListRequested(): void {
    this.watchlistListSelectorRef()?.openAddListFromSidebar();
  }

  /** Handles a symbol selection from the watchlist and notifies the chart selection service. */
  protected onSymbolSelected(event: SymbolSelectedEvent): void {
    this.chartSelectionService.setSelection({
      symbol: event.symbol,
      exchangeId: event.exchangeId,
      exchange: event.exchange,
      marketType: event.marketType,
    });
  }

  /** Switches the active widgetbar tab; emits `toggleSidebar` when the same tab is tapped twice. */
  protected setTab(tab: WidgetbarTab): void {
    if (tab === this.activeTab()) {
      this.toggleSidebar.emit();
      return;
    }
    this.activeTab.set(tab);
    this.widgetbarLayout.saveActiveTab(tab);
    if (this.collapsed()) {
      this.expandSidebar.emit();
    }
  }

  /** Expands or collapses the order-book section and triggers layout normalization. */
  protected setOrderBookExpanded(expanded: boolean): void {
    const page = this.pageEl();
    const atFloor = this.orderbookHeightRem() <= OB_EXPANDED_EPSILON;
    const opening = expanded && (!this.orderBookExpanded() || atFloor);
    // Grow when entering expanded, or when the flag is already on but the
    // painted slot is still collapsed (stale height vs expand flag).
    if (opening) {
      const stored =
        this.orderbookHeightBeforeCollapseRem ?? this.orderbookHeightRem();
      let desired: number;
      let notedPreferredTarget = false;
      // Prefer grow-down into ob-leftover; grow-up uses list-leftover/compress when flush.
      let allowListCompress = false;
      if (page) {
        const before = this.orderbookHeightRem();
        const growDown = this.measureObLeftoverRem(page);
        const wallsMin = Math.max(before, ORDERBOOK_EXPANDED_MIN_HEIGHT_REM);
        if (growDown > LAYOUT_NEAR_ZERO_REM) {
          // Cap desired by intoMid so open does not eat list-leftover while mid has room.
          const intoMid = before + growDown;
          if (intoMid + LAYOUT_NEAR_ZERO_REM < wallsMin) {
            desired = wallsMin;
            allowListCompress = true;
          } else if (!this.detailExpanded()) {
            // Collapsed detail + mid: fill into mid. Large mid aims body min and
            // Surplus leftover may remain; short mid fills intoMid.
            const bodyMin = Math.max(
              wallsMin,
              ORDERBOOK_EXPANDED_BODY_MIN_HEIGHT_REM,
            );
            if (intoMid + LAYOUT_NEAR_ZERO_REM < bodyMin) {
              desired = intoMid;
            } else if (stored > wallsMin + LAYOUT_FLOOR_SLACK_REM) {
              desired = Math.min(intoMid, Math.max(stored, bodyMin));
            } else {
              desired = intoMid;
            }
          } else {
            // Give the book the available slot above Information. A fixed
            // body minimum leaves the 1fr leftover hiding deeper bid rows.
            desired = intoMid;
          }
        } else {
          // Flush mid: open to walls only; keep taller target for later unfold.
          const fromListLeftover = before + this.listLeftoverRem();
          const preferred = Math.max(
            wallsMin,
            fromListLeftover,
            stored > OB_EXPANDED_EPSILON ? stored : 0,
          );
          this.noteOrderbookHeightTarget(preferred);
          notedPreferredTarget = true;
          desired = wallsMin;
          if (this.listLeftoverRem() <= LAYOUT_NEAR_ZERO_REM) {
            allowListCompress = true;
          }
        }
      } else if (stored > OB_EXPANDED_EPSILON) {
        desired = stored;
      } else {
        desired = ORDERBOOK_COLLAPSED_HEIGHT_REM;
      }
      // Flip expanded before mid→height. Otherwise orderbookSlotRem stays at the
      // collapsed floor while leftover is zeroed and the header nudges a few px.
      this.orderBookExpanded.set(true);
      if (page) {
        this.expandOrderBookInPlace(page, desired, {
          allowListCompress,
        });
        // Walls-only open: clear leftover rem floor (1fr dock remains).
        if (
          this.obLeftoverRem() > LAYOUT_NEAR_ZERO_REM &&
          this.orderbookHeightRem() <=
            ORDERBOOK_EXPANDED_MIN_HEIGHT_REM + LAYOUT_FLOOR_SLACK_REM
        ) {
          this.obLeftoverRem.set(0);
        }
        this.paintOrderbookSlotCss(page);
        page.style.setProperty(CSS_OB_LEFTOVER, `${this.obLeftoverRem()}rem`);
      } else {
        this.orderbookHeightRem.set(
          Math.max(ORDERBOOK_EXPANDED_MIN_HEIGHT_REM, desired),
        );
      }
      if (!notedPreferredTarget) {
        this.noteOrderbookHeightTarget(this.orderbookHeightRem());
      }
      this.orderbookHeightBeforeCollapseRem = null;
    } else if (!expanded && this.orderBookExpanded()) {
      const freed = Math.max(
        0,
        this.orderbookHeightRem() - ORDERBOOK_COLLAPSED_HEIGHT_REM,
      );
      this.orderbookHeightBeforeCollapseRem = this.orderbookHeightRem();
      this.noteOrderbookHeightTarget(this.orderbookHeightRem());
      this.orderbookHeightRem.set(ORDERBOOK_COLLAPSED_HEIGHT_REM);
      // Move freed body rem into ob-leftover (zero-sum with height).
      if (freed > 0) {
        this.obLeftoverRem.set(this.obLeftoverRem() + freed);
      }
      // Collapse after leftover write so slot CSS is not tall with 0 leftover.
      this.orderBookExpanded.set(false);
      this.paintOrderbookSlotCss(page);
    } else {
      this.orderBookExpanded.set(expanded);
    }
    this.normalizeLayoutRems();
    this.paintOrderbookSlotCss(page);
    writeOrientationFlag(DETAIL_ORDER_BOOK_EXPANDED_STORAGE_KEY, expanded);
    this.widgetbarLayout.saveOrderbookHeightRem(this.orderbookHeightRem());
    this.widgetbarLayout.saveOrderbookListOffsetRem(
      this.listLeftoverRem(),
      this.listCompressRem(),
      this.obLeftoverRem(),
    );
    this.logObLayoutState(expanded ? 'expand' : 'collapse');
  }

  /** Expands or collapses the detail detail panel and persists the new state. */
  protected setDetailExpanded(expanded: boolean): void {
    const page = this.pageEl();
    if (!expanded && this.detailExpanded()) {
      // Raise content-fit from scrollHeight before collapse hides the body.
      if (page) {
        this.updateDetailContentFitFromPage(page);
      }
      const painted = page
        ? this.paintedDetailRem(page)
        : this.detailHeightRem();
      // Collapse in place: current slot rem (may be below content-fit).
      const contentMax = Math.max(DETAIL_PANEL_MIN_HEIGHT_REM, painted);
      const freed = Math.max(0, contentMax - DETAIL_PANEL_COLLAPSED_HEIGHT_REM);
      this.detailHeightBeforeCollapseRem = contentMax;
      // Persist in-place height for expand-into-gap (info-9).
      this.detailHeightRem.set(contentMax);
      this.detailExpanded.set(false);
      // Move freed rem into info-leftover (zero-sum with detail height).
      this.infoLeftoverRem.set(freed);
    } else if (expanded && !this.detailExpanded()) {
      const infoLeftover = this.infoLeftoverRem();
      if (page) {
        this.updateDetailContentFitFromPage(page);
      }
      this.detailExpanded.set(true);
      if (infoLeftover < LAYOUT_NEAR_ZERO_REM) {
        // Chrome already at page bottom — expand to the fixed min slot.
        this.detailHeightRem.set(DETAIL_PANEL_MIN_HEIGHT_REM);
      } else {
        // Move info-leftover rem into detail height (same-sum with collapse chrome).
        const grown = DETAIL_PANEL_COLLAPSED_HEIGHT_REM + infoLeftover;
        // Never cap below the pre-collapse height: content-fit can measure a
        // sub-px shorter, and that remainder would shift the chrome Y down.
        const fit = this.detailContentFitRem(page);
        const cap =
          fit > 0 ? Math.max(fit, this.detailHeightBeforeCollapseRem ?? 0) : 0;
        const next = Math.max(
          DETAIL_PANEL_MIN_HEIGHT_REM,
          Math.min(grown, cap > 0 ? cap : grown),
        );
        this.detailHeightRem.set(next);
        // Rem the content-fit cap cannot use goes to the expanded book body;
        // dropping it would surface as an ob-leftover void under clipped depth.
        const surplus = grown - next;
        if (
          surplus > LAYOUT_NEAR_ZERO_REM &&
          this.showOrderBookSection() &&
          this.orderBookExpanded()
        ) {
          const ob = this.orderbookHeightRem() + surplus;
          this.orderbookHeightRem.set(ob);
          this.noteOrderbookHeightTarget(
            Math.max(this.orderbookHeightTargetRem ?? 0, ob),
          );
          if (page) {
            this.paintOrderbookSlotCss(page);
          }
        }
      }
      this.infoLeftoverRem.set(0);
      this.detailHeightBeforeCollapseRem = null;
    } else {
      this.detailExpanded.set(expanded);
    }
    if (page) {
      // Write slot + min + leftover before normalize so CSS stays consistent.
      page.style.setProperty(CSS_DETAIL_HEIGHT, `${this.detailSlotRem()}rem`);
      page.style.setProperty(
        '--detail-min-height-rem',
        `${
          this.detailExpanded()
            ? this.detailMinHeightRem
            : this.detailCollapsedHeightRem
        }rem`,
      );
      page.style.setProperty(CSS_INFO_LEFTOVER, `${this.infoLeftoverRem()}rem`);
    }
    this.normalizeLayoutRems();
    writeOrientationFlag(DETAIL_PANEL_EXPANDED_STORAGE_KEY, expanded);
    this.persistDetailLayout();
    this.logInfoLayout(expanded ? 'expand' : 'collapse');
  }

  /** Initiates a resize drag between the watchlist and order-book sections. */
  protected startWatchlistOrderbookResize(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.beginResize(event, 'watchlist-orderbook');
  }

  /** Initiates a Y-axis drag on the detail panel header. */
  protected startOrderbookDetailResize(event: Event): void {
    const mouseEvent = event as MouseEvent;
    mouseEvent.preventDefault();
    mouseEvent.stopPropagation();
    this.beginResize(mouseEvent, 'orderbook-detail');
  }

  /** Starts a resize drag: captures start geometry and installs window listeners. */
  private beginResize(event: MouseEvent, target: WidgetbarResizeTarget): void {
    this.detailResizing = true;
    this.layoutResizing.set(true);
    this.resizeTarget = target;
    this.resizeStartClientY = event.clientY;
    this.resizeStartOrderbookRem = this.orderbookHeightRem();
    this.resizeStartListLeftoverRem = this.listLeftoverRem();
    this.resizeStartListCompressRem = this.listCompressRem();
    this.resizeStartObLeftoverRem = this.obLeftoverRem();
    const fromEvent =
      (event.currentTarget as HTMLElement | null)?.closest('.widgetbar-page') ??
      (event.target as HTMLElement | null)?.closest('.widgetbar-page');
    this.resizePageEl =
      (fromEvent as HTMLElement | null) ??
      this.widgetbarPageRef()?.nativeElement ??
      null;
    // Sync rem gap to painted chrome when signal and paint disagree.
    if (this.resizePageEl && !this.detailExpanded()) {
      const signalGap = this.infoLeftoverRem();
      const paintedGap = this.measureCollapsedBottomGapFromPaint(
        this.resizePageEl,
      );
      let gap = signalGap;
      if (Math.abs(paintedGap - signalGap) > LAYOUT_FLOOR_SLACK_REM) {
        gap = Math.max(0, paintedGap);
      }
      if (Math.abs(gap - this.infoLeftoverRem()) > 0.01) {
        this.infoLeftoverRem.set(gap);
      }
      this.resizePageEl.style.setProperty(CSS_INFO_LEFTOVER, `${gap}rem`);
    }
    this.resizeStartInfoLeftoverRem = this.infoLeftoverRem();
    this.resizeStartDetailRem = this.detailHeightRem();
    // OB motion baselines: measure painted ob-leftover for drag math. Do not
    // raise the CSS rem floor to painted 1fr — that raises stack height before
    // the first move.
    if (target === 'watchlist-orderbook') {
      if (this.resizePageEl) {
        const painted = this.measureObLeftoverRem(this.resizePageEl);
        this.resizeStartObLeftoverRem = Math.max(painted, this.obLeftoverRem());
      }
      const now = performance.now();
      this.obLayoutDragLogAtMs = 0;
      this.obLayoutDragStartedAtMs = now;
      this.obLayoutLastLogAtMs = now;
      this.obLayoutPrevObTopPx = null;
      this.obLayoutPrevDeltaRem = null;
      if (this.resizePageEl) {
        this.captureListContentDragBaseline();
        this.resizeStartObTopPx = this.paintedObTopPx(this.resizePageEl) ?? 0;
        this.resizeStartMaxObTopPx = this.computeMaxObTopPx(this.resizePageEl);
        this.resizeStartInfoTopPx =
          this.paintedInfoTopPx(this.resizePageEl) ?? 0;
        this.obLayoutPrevObTopPx = this.resizeStartObTopPx;
        this.logObDragY('drag-start', this.resizePageEl);
      }
      this.logObLayoutState('drag-start');
    }
    if (target !== 'watchlist-orderbook') {
      this.captureListContentDragBaseline();
    }
    const detailEl = this.resizePageEl?.querySelector(
      SEL_WIDGET_DETAIL,
    ) as HTMLElement | null;
    const paintedPx = detailEl?.getBoundingClientRect().height ?? 0;
    this.resizeStartDetailPaintedRem =
      paintedPx > 0 ? this.pxToRem(paintedPx) : this.resizeStartDetailRem;
    if (target === 'orderbook-detail') {
      // Align ob-leftover signal with painted 1fr before detail chrome drag.
      if (this.resizePageEl) {
        this.parkLeftoverAsObLeftover(this.resizePageEl);
        this.resizeStartObLeftoverRem = this.obLeftoverRem();
      }
      const now = performance.now();
      this.infoLayoutDragLogAtMs = 0;
      this.infoLayoutDragStartedAtMs = now;
      this.infoLayoutLastLogAtMs = now;
      if (this.resizePageEl) {
        this.resizeStartInfoTopPx =
          this.paintedInfoTopPx(this.resizePageEl) ?? 0;
        this.resizeStartMaxInfoTopPx = this.computeMaxInfoTopPx(
          this.resizePageEl,
        );
        this.logInfoDragY('drag-start', this.resizePageEl);
      }
      this.logInfoLayout('drag-start');
      if (this.resizePageEl) {
        this.updateDetailContentFitFromPage(this.resizePageEl);
        if (!this.detailExpanded()) {
          const gapMax = Math.max(
            0,
            this.detailContentFitForCollapsedClimbRem(this.resizePageEl) -
              DETAIL_PANEL_COLLAPSED_HEIGHT_REM,
          );
          this.logCollapsedDragMove({
            page: this.resizePageEl,
            deltaRem: 0,
            startInfoLeftover: this.infoLeftoverRem(),
            rawInfoLeftover: this.infoLeftoverRem(),
            infoLeftover: this.infoLeftoverRem(),
            gapMax,
            obLeftover: this.obLeftoverRem(),
            clampReason: 'none',
          });
        }
      }
    }
    this.detailResizeMoveListener = (e: MouseEvent) => {
      this.ngZone.run(() => this.onResizeMove(e));
    };
    this.detailResizeUpListener = () => {
      this.ngZone.run(() => this.stopDetailResize());
    };
    window.addEventListener('mousemove', this.detailResizeMoveListener);
    window.addEventListener('mouseup', this.detailResizeUpListener);
  }

  /** Handles mousemove during a watchlist/orderbook resize drag. */
  private onResizeMove(event: MouseEvent): void {
    if (!this.detailResizing || !this.resizeTarget || !this.resizePageEl)
      return;
    const page = this.resizePageEl;
    const rect = page.getBoundingClientRect();
    const pageHeight = rect.height;
    if (pageHeight <= 0) return;

    if (this.resizeTarget === 'orderbook-detail') {
      this.resizeDetailPanel(event, page, pageHeight);
      return;
    }

    this.resizeOrderBookPanel(event);
  }

  /**
   * Expanded: change `--detail-height-rem` within min / page room.
   * Collapsed: move chrome via leftover / order-book reclaim.
   * Drag-up reclaim floor is walls when start ≥ walls, else collapsed.
   */
  private resizeDetailPanel(
    event: MouseEvent,
    page: HTMLElement,
    pageHeight: number,
  ): void {
    const deltaRem = this.pxToRem(this.resizeStartClientY - event.clientY);
    if (!this.detailExpanded()) {
      this.resizeCollapsedDetailChrome(deltaRem, page);
      return;
    }
    const wallsFloor = ORDERBOOK_EXPANDED_MIN_HEIGHT_REM;
    const collapsedFloor = ORDERBOOK_COLLAPSED_HEIGHT_REM;
    const obReclaimFloor = this.orderBookExpanded()
      ? this.resizeStartOrderbookRem + LAYOUT_NEAR_ZERO_REM >= wallsFloor
        ? wallsFloor
        : collapsedFloor
      : collapsedFloor;
    const minRem = DETAIL_PANEL_MIN_HEIGHT_REM;

    if (deltaRem < 0) {
      // Drag down: shrink detail; grow OB into freed rem.
      const newDetail = Math.max(
        minRem,
        this.resizeStartDetailPaintedRem + deltaRem,
      );
      let newOb = this.resizeStartOrderbookRem;
      const freed = Math.max(0, this.resizeStartDetailPaintedRem - newDetail);
      if (this.orderBookExpanded() && freed > LAYOUT_NEAR_ZERO_REM) {
        newOb = this.resizeStartOrderbookRem + freed;
        this.noteOrderbookHeightTarget(newOb);
      }
      this.orderbookHeightRem.set(Math.max(collapsedFloor, newOb));
      this.detailHeightRem.set(
        this.clampDetailRem(
          newDetail,
          page,
          pageHeight,
          this.orderbookHeightRem(),
        ),
      );
      page.style.setProperty(
        CSS_ORDERBOOK_SLOT,
        `${this.orderbookSlotRem()}rem`,
      );
      page.style.setProperty(CSS_DETAIL_HEIGHT, `${this.detailSlotRem()}rem`);
      const now = performance.now();
      if (now - this.infoLayoutDragLogAtMs >= INFO_DRAG_LOG_THROTTLE_MS) {
        this.infoLayoutDragLogAtMs = now;
        this.logInfoDragY('drag-move', page, {
          deltaRem,
          dir: 'down',
          detailHeightRem: this.detailHeightRem(),
          orderbookHeightRem: this.orderbookHeightRem(),
        });
      }
      return;
    }

    if (this.isDetailLoading(page)) {
      const now = performance.now();
      if (now - this.infoLayoutDragLogAtMs >= INFO_DRAG_LOG_THROTTLE_MS) {
        this.infoLayoutDragLogAtMs = now;
        this.logInfoDragY('drag-move', page, {
          deltaRem,
          dir: 'up',
          detailHeightRem: this.detailHeightRem(),
          contentFitCap: this.detailContentFitRem(page),
          loadingClamped: true,
          clampedByContentFit: true,
        });
      }
      return;
    }

    // Drag up: grow height (main 1fr shrinks). May reclaim OB body.
    let obLeftover = this.resizeStartObLeftoverRem;
    const grown = deltaRem;
    let newOb = this.resizeStartOrderbookRem;

    if (obLeftover > 0) {
      const fromMid = Math.min(obLeftover, grown);
      obLeftover -= fromMid;
    }
    // Publish leftover before clamp so mid consumption is zero-sum with detail growth.
    this.obLeftoverRem.set(Math.max(0, obLeftover));
    page.style.setProperty(CSS_OB_LEFTOVER, `${this.obLeftoverRem()}rem`);

    // Content fit with the OB at its reclaim floor: the live-slot page cap
    // would equal the current room and block reclaiming OB body.
    const contentFitCap = Math.max(
      this.detailContentFitRem(page),
      this.detailContentFitForCollapsedClimbRem(page),
    );
    let newDetail = Math.min(
      this.resizeStartDetailPaintedRem + grown,
      contentFitCap,
    );

    const room = this.clampDetailRem(newDetail, page, pageHeight, newOb);
    // Reclaim only for detail growth that fits its content cap. Otherwise
    // excess pointer travel past the cap would shrink the OB before the final
    // content-fit clamp discarded that growth.
    const stillNeed = Math.max(0, newDetail - room);
    if (
      stillNeed > LAYOUT_NEAR_ZERO_REM &&
      this.showOrderBookSection() &&
      this.orderBookExpanded()
    ) {
      const maxObCut = Math.max(
        0,
        this.resizeStartOrderbookRem - obReclaimFloor,
      );
      const obCut = Math.min(stillNeed, maxObCut);
      newOb = this.resizeStartOrderbookRem - obCut;
      newDetail = room + obCut;
    } else {
      newDetail = room;
    }

    this.orderbookHeightRem.set(Math.max(collapsedFloor, newOb));
    newDetail = this.clampDetailRem(newDetail, page, pageHeight, newOb);
    newDetail = Math.min(newDetail, contentFitCap);
    // Remember start height when fold sheds OB body (for later restore).
    if (newOb + 0.01 < this.resizeStartOrderbookRem) {
      if (
        this.orderbookHeightTargetRem == null ||
        this.orderbookHeightTargetRem <=
          ORDERBOOK_EXPANDED_MIN_HEIGHT_REM + LAYOUT_FLOOR_SLACK_REM
      ) {
        this.noteOrderbookHeightTarget(this.resizeStartOrderbookRem);
      }
    }
    this.detailHeightRem.set(newDetail);
    page.style.setProperty(CSS_ORDERBOOK_SLOT, `${this.orderbookSlotRem()}rem`);
    page.style.setProperty(CSS_OB_LEFTOVER, `${this.obLeftoverRem()}rem`);
    page.style.setProperty(CSS_DETAIL_HEIGHT, `${this.detailSlotRem()}rem`);
    const now = performance.now();
    if (now - this.infoLayoutDragLogAtMs >= INFO_DRAG_LOG_THROTTLE_MS) {
      this.infoLayoutDragLogAtMs = now;
      this.logInfoDragY('drag-move', page, {
        deltaRem,
        dir: 'up',
        detailHeightRem: newDetail,
        orderbookHeightRem: this.orderbookHeightRem(),
        contentFitCap,
        loadingClamped: this.isDetailLoading(page),
        clampedByContentFit: newDetail >= contentFitCap - 0.01,
      });
    }
  }

  /**
   * Collapsed detail chrome drag: move info-leftover (and optionally reclaim OB).
   * Cap leftover at content-fit − collapsed plus reclaimable OB body above walls.
   */
  private resizeCollapsedDetailChrome(
    deltaRem: number,
    page: HTMLElement,
  ): void {
    let obLeftover = this.resizeStartObLeftoverRem;
    let infoLeftover = this.resizeStartInfoLeftoverRem;
    let newOb = this.resizeStartOrderbookRem;
    const obFloorRem = this.orderBookExpanded()
      ? ORDERBOOK_EXPANDED_MIN_HEIGHT_REM
      : ORDERBOOK_COLLAPSED_HEIGHT_REM;
    const contentFit = this.detailContentFitForCollapsedClimbRem(page);
    // Collapsed chrome never climbs above the content-fit Y max: reopening
    // must fill exactly the gap, or the surplus lands in the ob-leftover row.
    const gapMax = Math.max(
      0,
      contentFit - DETAIL_PANEL_COLLAPSED_HEIGHT_REM,
      this.resizeStartInfoLeftoverRem,
    );
    const startInfoLeftover = infoLeftover;
    let clampReason: 'none' | 'floor0' | 'contentFitMax' = 'none';

    if (deltaRem > 0) {
      let remaining = deltaRem;
      // Move rem into info-leftover (same-sum) so minmax(rem,1fr) mid collapses.
      const paintedMid = this.measureObLeftoverRem(page);
      if (paintedMid > obLeftover + LAYOUT_NEAR_ZERO_REM) {
        obLeftover = paintedMid;
      }
      if (
        obLeftover > LAYOUT_NEAR_ZERO_REM &&
        remaining > LAYOUT_NEAR_ZERO_REM
      ) {
        const absorb = Math.min(obLeftover, remaining);
        obLeftover -= absorb;
        infoLeftover += absorb;
        remaining -= absorb;
      }
      if (
        remaining > LAYOUT_NEAR_ZERO_REM &&
        this.showOrderBookSection() &&
        this.orderBookExpanded()
      ) {
        const maxObCut = Math.max(0, newOb - obFloorRem);
        const roomInGap = Math.max(0, gapMax - infoLeftover);
        const cutToGap = Math.min(remaining, maxObCut, roomInGap);
        if (cutToGap > LAYOUT_NEAR_ZERO_REM) {
          newOb -= cutToGap;
          infoLeftover += cutToGap;
          remaining -= cutToGap;
          if (
            this.orderbookHeightTargetRem == null ||
            !remAboveFloor(
              this.orderbookHeightTargetRem,
              ORDERBOOK_EXPANDED_MIN_HEIGHT_REM,
            )
          ) {
            this.noteOrderbookHeightTarget(this.resizeStartOrderbookRem);
          }
        }
      }
      if (remaining > 0) {
        const roomInGap = Math.max(0, gapMax - infoLeftover);
        const toGap = Math.min(remaining, roomInGap);
        infoLeftover += toGap;
        remaining -= toGap;
      }
      if (remaining > 0.01) {
        clampReason = 'contentFitMax';
      }
    } else if (deltaRem < 0) {
      let need = -deltaRem;
      const fromBottom = Math.min(infoLeftover, need);
      infoLeftover -= fromBottom;
      need -= fromBottom;
      // Grow OB into space freed by chrome drag-down (beyond a short open target).
      if (this.orderBookExpanded()) {
        const freedGap = Math.max(
          0,
          this.resizeStartInfoLeftoverRem - infoLeftover,
        );
        let add = freedGap;
        if (need > LAYOUT_NEAR_ZERO_REM) {
          add += need;
          need = 0;
        }
        if (add > LAYOUT_NEAR_ZERO_REM) {
          newOb = this.resizeStartOrderbookRem + add;
          this.noteOrderbookHeightTarget(newOb);
        }
      }
      if (need > 0) {
        obLeftover += need;
      }
    }

    const rawInfoLeftover = infoLeftover;
    if (infoLeftover < 0) {
      clampReason = 'floor0';
      infoLeftover = 0;
    } else if (infoLeftover > gapMax) {
      clampReason = 'contentFitMax';
      infoLeftover = gapMax;
    }

    // Cap parked ob-leftover so the stack does not overflow the page rem.
    const pageHeightPx = this.pageHeightPx(page);
    if (pageHeightPx > 0) {
      const pageRem = this.pxToRem(pageHeightPx);
      const infoHandleRem = this.pxToRem(
        (
          page.querySelector(
            '[data-test-id="widgetbar-info-handle"]',
          ) as HTMLElement | null
        )?.offsetHeight ?? 0,
      );
      let overflow =
        this.effectiveListRem(page) +
        this.listLeftoverRem() +
        this.topHandleRem(page) +
        Math.max(obFloorRem, newOb) +
        obLeftover +
        infoHandleRem +
        DETAIL_PANEL_COLLAPSED_HEIGHT_REM +
        infoLeftover -
        pageRem;
      if (overflow > LAYOUT_NEAR_ZERO_REM) {
        const midCut = Math.min(obLeftover, overflow);
        obLeftover -= midCut;
        overflow -= midCut;
      }
      if (overflow > LAYOUT_NEAR_ZERO_REM) {
        infoLeftover = Math.max(0, infoLeftover - overflow);
      }
    }

    this.obLeftoverRem.set(Math.max(0, obLeftover));
    this.infoLeftoverRem.set(infoLeftover);
    // Prefer raising height with leftover up to content-fit (same-sum).
    const heightForGap = DETAIL_PANEL_COLLAPSED_HEIGHT_REM + infoLeftover;
    if (heightForGap > this.detailHeightRem() + 0.01) {
      this.detailHeightRem.set(Math.min(contentFit, heightForGap));
    }
    this.orderbookHeightRem.set(Math.max(obFloorRem, newOb));
    page.style.setProperty(CSS_ORDERBOOK_SLOT, `${this.orderbookSlotRem()}rem`);
    page.style.setProperty(CSS_OB_LEFTOVER, `${this.obLeftoverRem()}rem`);
    page.style.setProperty(CSS_INFO_LEFTOVER, `${this.infoLeftoverRem()}rem`);

    const now = performance.now();
    if (
      now - this.infoLayoutDragLogAtMs >=
      INFO_COLLAPSED_DRAG_LOG_THROTTLE_MS
    ) {
      this.infoLayoutDragLogAtMs = now;
      this.logCollapsedDragMove({
        page,
        deltaRem,
        startInfoLeftover,
        rawInfoLeftover,
        infoLeftover,
        gapMax,
        obLeftover,
        clampReason,
      });
    }
  }

  /**
   * Content-fit max Y: highest detail chrome (minimum infoTop px) when
   * the slot height equals content-fit and docks to the page bottom.
   */
  private computeMaxInfoTopPx(page: HTMLElement): number | null {
    const pageBox = page.getBoundingClientRect();
    const contentFit = this.detailContentFitRem(page);
    if (pageBox.height <= 0 || contentFit <= DETAIL_PANEL_MIN_HEIGHT_REM) {
      return null;
    }
    return pageBox.bottom - contentFit * LAYOUT_REM_BASE_PX;
  }

  /** Painted detail widget top edge in px. */
  private paintedInfoTopPx(page: HTMLElement): number | null {
    const detail = page.querySelector(SEL_WIDGET_DETAIL) as HTMLElement | null;
    if (!detail) {
      return null;
    }
    return detail.getBoundingClientRect().top;
  }

  /** Logs a detail expanded-mode drag event when detail layout debug is on. */
  private logInfoDragY(
    phase: 'drag-start' | 'drag-move' | 'drag-end',
    page: HTMLElement,
    extra: Record<string, unknown> = {},
  ): void {
    if (!this.isInfoLayoutDebugEnabled()) {
      return;
    }
    const nowMs = performance.now();
    const timing = this.getInfoLayoutTiming(nowMs);
    const infoTop = this.paintedInfoTopPx(page);
    const maxTop = this.computeMaxInfoTopPx(page);
    const loading = this.isDetailLoading(page);
    const loadingCap = loading ? this.detailLoadingSlotCapRem(page) : null;
    const contentFit = this.detailContentFitRem(page);
    const gapMax = Math.max(0, contentFit - DETAIL_PANEL_COLLAPSED_HEIGHT_REM);
    const gap = this.infoLeftoverRem();
    const deltaFromMax =
      infoTop != null && maxTop != null ? infoTop - maxTop : null;
    const startDelta =
      this.resizeStartMaxInfoTopPx != null
        ? this.resizeStartInfoTopPx - this.resizeStartMaxInfoTopPx
        : null;
    writeInfoLayoutLine('y-drag', {
      phase,
      expanded: this.detailExpanded(),
      loading,
      loadingCapRem: remRound2(loadingCap),
      infoTopPx: remRound2(infoTop),
      maxInfoTopPx: remRound2(maxTop),
      deltaFromMaxPx: remRound2(deltaFromMax),
      atYMax: deltaFromMax != null && Math.abs(deltaFromMax) < 2,
      startInfoTopPx: remRound2(this.resizeStartInfoTopPx),
      startMaxInfoTopPx: remRound2(this.resizeStartMaxInfoTopPx),
      startDeltaFromMaxPx: remRound2(startDelta),
      endDeltaFromMaxPx: remRound2(deltaFromMax),
      sinceDragStartMs: remRound2(timing.sinceDragStartMs),
      sincePrevLogMs: remRound2(timing.sincePrevLogMs),
      contentFitRem: remRound2(contentFit),
      infoLeftoverRem: remRound2(gap),
      gapMaxRem: remRound2(gapMax),
      measuredContentRem: remRound2(this.measureDetailContentRem(page)),
      ...extra,
    });
  }

  /** Painted order-book header top in CSS pixels. */
  private paintedObTopPx(page: HTMLElement): number | null {
    const ob = page.querySelector(SEL_WIDGET_OB) as HTMLElement | null;
    if (!ob) {
      return null;
    }
    return ob.getBoundingClientRect().top;
  }

  /**
   * Freezes `--list-content-rem` for the gesture at the current signal.
   * Does not raise content CSS mid-drag. Measured natural height is kept for
   * compress room caps only.
   */
  private captureListContentDragBaseline(): void {
    const measured = this.measureWatchlistContentRem(this.resizePageEl);
    const painted =
      this.listContentRem() < 999 ? this.listContentRem() : measured;
    this.resizeStartListContentRem = painted;
    this.resizeStartListContentMeasuredRem = Math.max(measured, painted);
    if (
      this.listContentRem() < 999 &&
      Math.abs(this.listContentRem() - painted) > LAYOUT_NEAR_ZERO_REM
    ) {
      this.listContentRem.set(painted);
    }
    // Do not clamp compress here — that would grow the list before first move.
    this.resizeStartListCompressRem = this.listCompressRem();
    if (this.resizePageEl) {
      this.resizePageEl.style.setProperty(
        CSS_LIST_COMPRESS,
        `${this.listCompressRem()}rem`,
      );
      this.resizePageEl.style.setProperty(
        CSS_LIST_CONTENT,
        `${this.resizeStartListContentRem}rem`,
      );
    }
  }

  /**
   * Highest OB header top (px) allowed from drag-start list-leftover +
   * list-compress room (smaller px = higher on screen).
   */
  private computeMaxObTopPx(page: HTMLElement): number | null {
    const startTop = this.paintedObTopPx(page);
    if (startTop == null) {
      return null;
    }
    const contentForCompress = Math.max(
      this.resizeStartListContentRem,
      this.resizeStartListContentMeasuredRem,
    );
    const maxCompressRem = Math.max(
      0,
      contentForCompress - WATCHLIST_MIN_HEIGHT_REM,
    );
    const moveRem =
      this.resizeStartListLeftoverRem +
      Math.max(0, maxCompressRem - this.resizeStartListCompressRem);
    return startTop - moveRem * LAYOUT_REM_BASE_PX;
  }

  /**
   * Logs an OB-header drag event when OB layout debug is on, or on drag-move
   * when travel is blocked or info top moved (&gt;1px).
   */
  private logObDragY(
    phase: 'drag-start' | 'drag-move' | 'drag-end',
    page: HTMLElement | null,
    extra: Record<string, unknown> = {},
  ): void {
    const blocked = extra['blockedUp'] === true || extra['blocked'] === true;
    const debugOn = this.isObLayoutDebugEnabled();
    const nowMs = performance.now();
    const infoTop = page ? this.paintedInfoTopPx(page) : null;
    const deltaInfoTopEarly =
      infoTop != null ? infoTop - this.resizeStartInfoTopPx : null;
    const infoMovedEarly =
      deltaInfoTopEarly != null && Math.abs(deltaInfoTopEarly) > 1;
    if (phase !== 'drag-move') {
      if (!debugOn) {
        return;
      }
    } else if (!debugOn && !blocked && !infoMovedEarly) {
      return;
    }
    if (phase === 'drag-move') {
      const throttleMs =
        blocked || infoMovedEarly
          ? OB_DRAG_BLOCKED_LOG_THROTTLE_MS
          : OB_DRAG_LOG_THROTTLE_MS;
      if (nowMs - this.obLayoutDragLogAtMs < throttleMs) {
        return;
      }
      this.obLayoutDragLogAtMs = nowMs;
    }
    const timing = this.getObLayoutTiming(nowMs);
    const obTop = page ? this.paintedObTopPx(page) : null;
    const maxTop = page ? this.computeMaxObTopPx(page) : null;
    const deltaFromMax =
      obTop != null && maxTop != null ? obTop - maxTop : null;
    const startDelta =
      this.resizeStartMaxObTopPx != null
        ? this.resizeStartObTopPx - this.resizeStartMaxObTopPx
        : null;
    const atYMax =
      deltaFromMax != null && Math.abs(deltaFromMax) < 2 ? true : null;
    const deltaInfoTop = deltaInfoTopEarly;
    const infoMoved = infoMovedEarly;
    writeObLayoutLine(
      'y-drag',
      {
        phase,
        expanded: this.orderBookExpanded(),
        foldParked: this.isOrderbookFoldParked(),
        wallsFloorHeld: this.isOrderbookWallsFloorHeld(),
        obTopPx: remRound2(obTop),
        maxObTopPx: remRound2(maxTop),
        deltaFromMaxPx: remRound2(deltaFromMax),
        atYMax,
        startObTopPx: remRound2(this.resizeStartObTopPx),
        startMaxObTopPx: remRound2(this.resizeStartMaxObTopPx),
        startDeltaFromMaxPx: remRound2(startDelta),
        endDeltaFromMaxPx: remRound2(deltaFromMax),
        infoTopPx: remRound2(infoTop),
        startInfoTopPx: remRound2(this.resizeStartInfoTopPx),
        deltaInfoTopPx: remRound2(deltaInfoTop),
        infoLeftoverRem: remRound2(this.infoLeftoverRem()),
        startInfoLeftoverRem: remRound2(this.resizeStartInfoLeftoverRem),
        infoMoved,
        sinceDragStartMs: remRound2(timing.sinceDragStartMs),
        sincePrevLogMs: remRound2(timing.sincePrevLogMs),
        obRem: remRound2(this.orderbookHeightRem()),
        slotRem: remRound2(this.orderbookSlotRem()),
        targetRem: remRound2(this.orderbookHeightTargetRem),
        listLeftoverRem: remRound2(this.listLeftoverRem()),
        compressRem: remRound2(this.listCompressRem()),
        listContentRem: remRound2(this.listContentRem()),
        startListContentRem: remRound2(this.resizeStartListContentRem),
        startListContentMeasuredRem: remRound2(
          this.resizeStartListContentMeasuredRem,
        ),
        obLeftoverRem: remRound2(this.obLeftoverRem()),
        resizeStartListLeftoverRem: remRound2(this.resizeStartListLeftoverRem),
        resizeStartObLeftoverRem: remRound2(this.resizeStartObLeftoverRem),
        ...extra,
      },
      blocked || infoMoved ? 'warn' : 'log',
    );
  }

  /** Classifies and logs one OB drag-move frame (blocked = warn, always). */
  private logObDragMoveOutcome(args: {
    page: HTMLElement | null;
    handler: string;
    deltaRem: number;
    clamp: string;
    obTopBefore: number | null;
    obTopAfter: number | null;
    blockedUp?: boolean;
    unfoldRem?: number;
    blockedMoveRem?: number;
    preferredRem?: number;
    obLeftoverClampedRem?: number;
    mainDeltaRem?: number;
    roomCompressRem?: number;
    appliedCompressRem?: number;
  }): void {
    const {
      page,
      handler,
      deltaRem,
      clamp,
      obTopBefore,
      obTopAfter,
      blockedUp: blockedUpArg = false,
    } = args;
    const dir =
      deltaRem > LAYOUT_NEAR_ZERO_REM
        ? 'up'
        : deltaRem < -LAYOUT_NEAR_ZERO_REM
          ? 'down'
          : 'none';
    // Absolute rem recompute: same-frame before/after tops often match even
    // while the book is traveling (CSS catches up next event). Stuck = painted
    // top unchanged across frames while absolute deltaRem advances.
    const paintedTop = obTopBefore ?? obTopAfter;
    const prevTop = this.obLayoutPrevObTopPx;
    const prevDelta = this.obLayoutPrevDeltaRem;
    const noMotion =
      prevDelta != null &&
      prevTop != null &&
      paintedTop != null &&
      Math.abs(deltaRem) > LAYOUT_NEAR_ZERO_REM &&
      Math.abs(paintedTop - prevTop) < 1 &&
      Math.abs(deltaRem - prevDelta) > LAYOUT_NEAR_ZERO_REM;
    const blockedUp =
      blockedUpArg ||
      (dir === 'up' && (noMotion || clamp === 'ob-leftover-clamp'));
    const blockedDown =
      dir === 'down' && (noMotion || clamp === 'ob-leftover-clamp');
    const blocked = blockedUp || blockedDown;
    this.logObDragY('drag-move', page, {
      handler,
      dir,
      deltaRem: remRound2(deltaRem),
      clamp,
      blocked,
      blockedUp,
      blockedDown,
      blockedNoMotion: noMotion,
      unfoldRem: remRound2(args.unfoldRem),
      blockedMoveRem: remRound2(args.blockedMoveRem),
      preferredRem: remRound2(args.preferredRem),
      obLeftoverClampedRem: remRound2(args.obLeftoverClampedRem),
      mainDeltaRem: remRound2(args.mainDeltaRem),
      roomCompressRem: remRound2(args.roomCompressRem),
      appliedCompressRem: remRound2(args.appliedCompressRem),
      obTopBeforePx: remRound2(prevTop ?? obTopBefore),
      obTopAfterPx: remRound2(paintedTop),
    });
    if (paintedTop != null) {
      this.obLayoutPrevObTopPx = paintedTop;
    }
    this.obLayoutPrevDeltaRem = deltaRem;
  }

  /** Logs a collapsed detail drag-move event. */
  private logCollapsedDragMove(args: {
    page: HTMLElement;
    deltaRem: number;
    startInfoLeftover: number;
    rawInfoLeftover: number;
    infoLeftover: number;
    gapMax: number;
    obLeftover: number;
    clampReason: 'none' | 'floor0' | 'contentFitMax';
  }): void {
    if (!this.isInfoLayoutDebugEnabled()) {
      return;
    }
    const nowMs = performance.now();
    const timing = this.getInfoLayoutTiming(nowMs);
    const {
      page,
      deltaRem,
      startInfoLeftover,
      rawInfoLeftover,
      infoLeftover,
      gapMax,
      obLeftover,
      clampReason,
    } = args;
    const detail = page.querySelector(SEL_WIDGET_DETAIL) as HTMLElement | null;
    const ob = page.querySelector(SEL_WIDGET_OB) as HTMLElement | null;
    const gapEl = page.querySelector(
      SEL_WIDGETBAR_INFO_LEFTOVER,
    ) as HTMLElement | null;
    const pageBox = page.getBoundingClientRect();
    const detailBox = detail?.getBoundingClientRect() ?? null;
    const obBox = ob?.getBoundingClientRect() ?? null;
    const heightRem = this.detailContentFitRem();
    const parkTopPx = pageBox.bottom - heightRem * LAYOUT_REM_BASE_PX;
    const chromeTopPx = detailBox?.top ?? null;
    const belowParkRem =
      chromeTopPx == null
        ? null
        : remRound2(this.pxToRem(chromeTopPx - parkTopPx));
    const leftoverAboveRem =
      detailBox && obBox
        ? remRound2(Math.max(0, this.pxToRem(detailBox.top - obBox.bottom)))
        : null;
    const paintedGapRem = this.measureCollapsedBottomGapFromPaint(page);
    const blockedUp = deltaRem > 0 && clampReason === 'contentFitMax';
    writeInfoLayoutLine('drag-move-collapsed', {
      dir: deltaRem > 0 ? 'up' : deltaRem < 0 ? 'down' : 'none',
      deltaRem: remRound2(deltaRem),
      startInfoLeftoverRem: remRound2(startInfoLeftover),
      rawGapRem: remRound2(rawInfoLeftover),
      appliedGapRem: remRound2(infoLeftover),
      paintedGapRem: remRound2(paintedGapRem),
      gapMaxRem: remRound2(gapMax),
      clamp: clampReason,
      atGapMax: infoLeftover >= gapMax - 0.01,
      blockedUp,
      roomUpRem: remRound2(Math.max(0, gapMax - infoLeftover)),
      roomDownRem: remRound2(infoLeftover),
      obLeftoverRem: remRound2(obLeftover),
      heightRem: remRound2(heightRem),
      collapsedRem: DETAIL_PANEL_COLLAPSED_HEIGHT_REM,
      heightBeforeCollapseRem: remRound2(this.detailHeightBeforeCollapseRem),
      chromeTopPx: remRound2(chromeTopPx),
      maxInfoTopPx: remRound2(parkTopPx),
      deltaFromMaxPx:
        chromeTopPx == null ? null : remRound2(chromeTopPx - parkTopPx),
      atYMax: chromeTopPx != null && Math.abs(chromeTopPx - parkTopPx) < 2,
      sinceDragStartMs: remRound2(timing.sinceDragStartMs),
      sincePrevLogMs: remRound2(timing.sincePrevLogMs),
      startInfoTopPx: remRound2(this.resizeStartInfoTopPx),
      startMaxInfoTopPx: remRound2(this.resizeStartMaxInfoTopPx),
      parkTopPx: remRound2(parkTopPx),
      belowParkRem,
      leftoverAboveRem,
      infoBottomPx: detailBox ? remRound2(detailBox.bottom) : null,
      pageBottomPx: remRound2(pageBox.bottom),
      gapElPx: gapEl ? remRound2(gapEl.getBoundingClientRect().height) : null,
      cssGap: getComputedStyle(page).getPropertyValue(CSS_INFO_LEFTOVER).trim(),
      resizeStartGapRem: remRound2(this.resizeStartInfoLeftoverRem),
      resizeStartMidRem: remRound2(this.resizeStartObLeftoverRem),
    });
  }

  /**
   * Painted rem between detail bottom and the page bottom (collapsed
   * info-leftover). Used to heal signal↔paint desync before a drag.
   */
  private measureCollapsedBottomGapFromPaint(page: HTMLElement): number {
    const detail = page.querySelector(SEL_WIDGET_DETAIL) as HTMLElement | null;
    if (!detail) {
      return 0;
    }
    const pageBox = page.getBoundingClientRect();
    const detailBox = detail.getBoundingClientRect();
    return Math.max(0, this.pxToRem(pageBox.bottom - detailBox.bottom));
  }

  /**
   * Painted rem below the order book before detail (ob-leftover row).
   * With sibling sections, leftover lives in the mid `1fr` row — use painted rem.
   */
  private measureMainLeftoverBelowOrderbookRem(page: HTMLElement): number {
    return Math.max(0, this.measureObLeftoverRem(page) - this.obLeftoverRem());
  }

  /** Painted detail widget height in rem (after CSS content cap). */
  private paintedDetailRem(page: HTMLElement): number {
    const detail = page.querySelector(SEL_WIDGET_DETAIL) as HTMLElement | null;
    if (!detail) {
      return 0;
    }
    return Math.max(0, this.pxToRem(detail.getBoundingClientRect().height));
  }

  /** Detail height used in layout budgets (painted when content-capped). */
  private layoutDetailRem(page: HTMLElement): number {
    return this.paintedDetailRem(page) || this.detailSlotRem();
  }

  /** Height of the main clip pane (page minus bottom handle and detail). */
  private mainPaneRem(
    page: HTMLElement,
    pageHeight: number,
    detailRem: number,
  ): number {
    const bottomHandle = page.querySelector(
      '[data-test-id="widgetbar-info-handle"]',
    ) as HTMLElement | null;
    const bottomHandleRem = this.pxToRem(bottomHandle?.offsetHeight ?? 0);
    return Math.max(0, this.pxToRem(pageHeight) - bottomHandleRem - detailRem);
  }

  /** Returns the height of the order-book move handle in rem. */
  private topHandleRem(page: HTMLElement): number {
    const handle = page.querySelector(
      SEL_ORDERBOOK_MOVE_HANDLE,
    ) as HTMLElement | null;
    return this.pxToRem(handle?.offsetHeight ?? 0);
  }

  /**
   * Natural watchlist content height in rem (header chrome + rows). Uses
   * bounding rects so a clipped max-height cannot under-report content, and
   * so offsetTop relative to a non-watchlist offsetParent cannot over-report.
   */
  private measureWatchlistContentRem(page: HTMLElement | null): number {
    if (!page) {
      return WATCHLIST_MIN_HEIGHT_REM;
    }
    const wl = page.querySelector(SEL_WIDGET_WATCHLIST) as HTMLElement | null;
    if (!wl) {
      return WATCHLIST_MIN_HEIGHT_REM;
    }
    const rows = wl.querySelectorAll('.watchlist__row-wrap');
    if (rows.length === 0) {
      return WATCHLIST_MIN_HEIGHT_REM;
    }
    const last = rows.item(rows.length - 1) as HTMLElement;
    const top = wl.getBoundingClientRect().top;
    const bottom = last.getBoundingClientRect().bottom;
    return Math.max(WATCHLIST_MIN_HEIGHT_REM, this.pxToRem(bottom - top));
  }

  /**
   * OB header drag: list-leftover/compress move; mid-flush drag-down folds;
   * drag-up unfolds from list-leftover.
   */
  private resizeOrderBookPanel(event: MouseEvent): void {
    if (!this.showOrderBookSection()) return;
    const page = this.resizePageEl;
    const deltaRem = this.pxToRem(this.resizeStartClientY - event.clientY);
    const obTopBefore = page ? this.paintedObTopPx(page) : null;
    if (
      this.orderBookExpanded() &&
      this.tryFoldOrderBookDownAgainstInfo(deltaRem)
    ) {
      const obTopAfter = page ? this.paintedObTopPx(page) : null;
      this.logObDragMoveOutcome({
        page,
        handler: 'fold-down',
        deltaRem,
        clamp: 'none',
        obTopBefore,
        obTopAfter,
      });
      return;
    }
    if (this.orderBookExpanded()) {
      const plan = this.planUnfoldFromListLeftover(deltaRem);
      if (plan.active) {
        this.applyUnfoldFromListLeftoverPlan(plan);
        // Continue leftover/compress climb after unfold (absolute mousedown delta).
        let climbClamp: 'none' | 'ob-leftover-clamp' = 'none';
        let climbBlockedUp = false;
        let appliedCompressRem = 0;
        if (plan.blockedMoveRem > LAYOUT_NEAR_ZERO_REM) {
          const prevListLeftover = this.resizeStartListLeftoverRem;
          const prevCompress = this.resizeStartListCompressRem;
          const prevMid = this.resizeStartObLeftoverRem;
          this.resizeStartListLeftoverRem = this.listLeftoverRem();
          this.resizeStartListCompressRem = this.listCompressRem();
          this.resizeStartObLeftoverRem = this.obLeftoverRem();
          const climb = this.applyListLeftoverCompressDelta(
            plan.blockedMoveRem,
          );
          this.resizeStartListLeftoverRem = prevListLeftover;
          this.resizeStartListCompressRem = prevCompress;
          this.resizeStartObLeftoverRem = prevMid;
          climbClamp = climb.clamp;
          climbBlockedUp = climb.clamp === 'ob-leftover-clamp';
          appliedCompressRem = climb.appliedCompressRem;
          this.syncExpandedOrderbookHeightWithListClimb();
        }
        const obTopAfter = page ? this.paintedObTopPx(page) : null;
        this.logObDragMoveOutcome({
          page,
          handler: 'unfold',
          deltaRem,
          clamp: climbBlockedUp ? 'ob-leftover-clamp' : climbClamp,
          obTopBefore,
          obTopAfter,
          blockedUp: climbBlockedUp,
          unfoldRem: plan.grown,
          blockedMoveRem: plan.blockedMoveRem,
          preferredRem: plan.preferred,
          appliedCompressRem,
        });
        return;
      }
    }
    const leftoverResult = this.applyListLeftoverCompressDelta(deltaRem);
    this.syncExpandedOrderbookHeightWithListClimb();
    const obTopAfter = page ? this.paintedObTopPx(page) : null;
    this.logObDragMoveOutcome({
      page,
      handler: 'list-leftover-compress',
      deltaRem,
      clamp: leftoverResult.clamp,
      obTopBefore,
      obTopAfter,
      obLeftoverClampedRem: leftoverResult.obLeftoverClampedRem,
      mainDeltaRem: leftoverResult.mainDeltaRem,
      roomCompressRem: leftoverResult.roomCompressRem,
      appliedCompressRem: leftoverResult.appliedCompressRem,
    });
  }

  /**
   * Same-sum list travel into OB height from drag-start baselines (absolute).
   * Flush mid at start ⇒ height move only; negative net delta reverts to start.
   */
  private syncExpandedOrderbookHeightWithListClimb(): void {
    if (!this.orderBookExpanded()) {
      return;
    }
    if (!remNearZero(this.resizeStartObLeftoverRem)) {
      return;
    }
    const leftoverConsumed =
      this.resizeStartListLeftoverRem - this.listLeftoverRem();
    const compressApplied =
      this.listCompressRem() - this.resizeStartListCompressRem;
    const climb = leftoverConsumed + compressApplied;
    if (climb < -LAYOUT_NEAR_ZERO_REM) {
      // Revert leftover/compress when net delta is negative at walls flush.
      this.listLeftoverRem.set(this.resizeStartListLeftoverRem);
      this.listCompressRem.set(this.resizeStartListCompressRem);
      this.obLeftoverRem.set(this.resizeStartObLeftoverRem);
      this.orderbookHeightRem.set(this.resizeStartOrderbookRem);
      this.paintOrderbookDragCss();
      return;
    }
    const next = this.resizeStartOrderbookRem + climb;
    this.orderbookHeightRem.set(next);
    if (climb > LAYOUT_NEAR_ZERO_REM) {
      this.noteOrderbookHeightTarget(
        Math.max(this.orderbookHeightTargetRem ?? 0, next),
      );
    }
    this.paintOrderbookDragCss();
  }

  /**
   * Mid flush: drag-down shrinks OB toward walls. Freed rem first releases
   * list-compress; remainder becomes list-leftover. Absolute from drag-start
   * baselines so pointer reverse reclaims leftover (incremental leftover +
   * height grow was pushing detail).
   */
  private tryFoldOrderBookDownAgainstInfo(deltaRem: number): boolean {
    const baselines = this.orderbookDragBaselines();
    const plan = planFoldOrderBookDown(baselines, deltaRem);
    if (!plan) {
      return false;
    }
    if (
      this.orderbookHeightTargetRem == null ||
      !remAboveFloor(
        this.orderbookHeightTargetRem,
        ORDERBOOK_EXPANDED_MIN_HEIGHT_REM,
      )
    ) {
      this.noteOrderbookHeightTarget(this.resizeStartOrderbookRem);
    }
    this.orderbookHeightRem.set(plan.nextHeightRem);
    this.listLeftoverRem.set(plan.listLeftoverRem);
    this.listCompressRem.set(plan.listCompressRem);
    this.obLeftoverRem.set(0);
    this.paintOrderbookDragCss();
    return true;
  }

  /** Drag-start rem snapshot for fold / unfold planners. */
  private orderbookDragBaselines(): OrderbookDragBaselines {
    return {
      orderbookRem: this.resizeStartOrderbookRem,
      listLeftoverRem: this.resizeStartListLeftoverRem,
      listCompressRem: this.resizeStartListCompressRem,
      listContentRem: this.resizeStartListContentRem,
      listContentMeasuredRem: this.resizeStartListContentMeasuredRem,
      obLeftoverRem: this.resizeStartObLeftoverRem,
      heightTargetRem: this.orderbookHeightTargetRem,
    };
  }

  /** Plans list-leftover→height growth for drag-up before applying layout signals. */
  private planUnfoldFromListLeftover(deltaRem: number): {
    active: boolean;
    skipReason: string | null;
    grown: number;
    blockedMoveRem: number;
    preferred: number;
  } {
    return planUnfoldListLeftover(this.orderbookDragBaselines(), deltaRem);
  }

  /** Applies a planned unfold from parked list-leftover. */
  private applyUnfoldFromListLeftoverPlan(plan: {
    grown: number;
    preferred: number;
  }): void {
    const next = this.resizeStartOrderbookRem + plan.grown;
    const listLeftover = this.resizeStartListLeftoverRem - plan.grown;
    this.orderbookHeightRem.set(next);
    this.listLeftoverRem.set(Math.max(0, listLeftover));
    this.listCompressRem.set(this.resizeStartListCompressRem);
    this.obLeftoverRem.set(this.resizeStartObLeftoverRem);
    this.noteOrderbookHeightTarget(Math.max(plan.preferred, next));
    this.paintOrderbookDragCss();
  }

  /** Writes OB slot + list offset CSS during an OB-header drag. */
  private paintOrderbookDragCss(): void {
    if (!this.resizePageEl) {
      return;
    }
    writeOrderbookDragCss(this.resizePageEl, {
      orderbookSlotRem: this.orderbookSlotRem(),
      listLeftoverRem: this.listLeftoverRem(),
      listCompressRem: this.listCompressRem(),
      listContentRem: this.resizeStartListContentRem,
      obLeftoverRem: this.obLeftoverRem(),
      infoLeftoverRem: this.resizeStartInfoLeftoverRem,
      detailSlotRem: this.detailSlotRem(),
    });
  }

  /**
   * Applies list-leftover / list-compress from a vertical OB drag plan.
   * Drag-down is paid by start ob-leftover; walls-flush expanded is a no-op.
   */
  private applyListLeftoverCompressDelta(deltaRem: number): {
    clamp: 'none' | 'ob-leftover-clamp';
    obLeftoverClampedRem: number;
    mainDeltaRem: number;
    roomCompressRem: number;
    appliedCompressRem: number;
  } {
    const plan = planListLeftoverCompressDelta(
      this.orderbookDragBaselines(),
      deltaRem,
      this.orderBookExpanded(),
    );
    this.listLeftoverRem.set(plan.listLeftoverRem);
    this.listCompressRem.set(plan.listCompressRem);
    this.obLeftoverRem.set(plan.obLeftoverRem);
    this.paintOrderbookDragCss();
    return {
      clamp: plan.clamp,
      obLeftoverClampedRem: plan.obLeftoverClampedRem,
      mainDeltaRem: plan.mainDeltaRem,
      roomCompressRem: plan.roomCompressRem,
      appliedCompressRem: plan.appliedCompressRem,
    };
  }

  /**
   * Ob-leftover rem: max of signal floor and painted height (`minmax(rem, 1fr)`).
   */
  private measureObLeftoverRem(page: HTMLElement | null): number {
    const signal = this.obLeftoverRem();
    if (!page) {
      return signal;
    }
    const gap = page.querySelector(
      SEL_WIDGETBAR_OB_LEFTOVER,
    ) as HTMLElement | null;
    const painted = this.pxToRem(gap?.getBoundingClientRect().height ?? 0);
    return Math.max(signal, painted);
  }

  /** Ends an in-progress detail drag: removes window listeners and persists layout. */
  private stopDetailResize(): void {
    if (!this.detailResizing) {
      this.clearDetailResizeListeners();
      this.layoutResizing.set(false);
      return;
    }
    const resizedDetail = this.resizeTarget === 'orderbook-detail';
    const resizedOrderBook = this.resizeTarget === 'watchlist-orderbook';
    const obDragPage = resizedOrderBook ? this.resizePageEl : null;
    this.detailResizing = false;
    this.layoutResizing.set(false);
    this.resizeTarget = null;
    this.resizePageEl = null;
    this.clearDetailResizeListeners();
    // OB/list rem trades are zero-sum with mid — skip normalize on mouseup.
    if (resizedOrderBook) {
      const page = this.pageEl();
      if (page) {
        this.paintOrderbookSlotCss(page);
        page.style.setProperty(
          CSS_LIST_LEFTOVER,
          `${this.listLeftoverRem()}rem`,
        );
        page.style.setProperty(
          CSS_LIST_COMPRESS,
          `${this.listCompressRem()}rem`,
        );
        page.style.setProperty(CSS_OB_LEFTOVER, `${this.obLeftoverRem()}rem`);
        page.style.setProperty(
          CSS_INFO_LEFTOVER,
          `${this.infoLeftoverRem()}rem`,
        );
        this.logObDragY('drag-end', page);
      } else if (obDragPage) {
        this.logObDragY('drag-end', obDragPage);
      }
      this.logObLayoutState('drag-end');
      this.obLayoutDragStartedAtMs = null;
      this.obLayoutLastLogAtMs = null;
      this.obLayoutPrevObTopPx = null;
      this.obLayoutPrevDeltaRem = null;
    }
    if (resizedDetail) {
      const page = this.pageEl();
      if (page) {
        this.updateDetailContentFitFromPage(page);
        if (this.detailExpanded()) {
          const fit = this.detailContentFitRem(page);
          if (this.detailHeightRem() > fit + LAYOUT_NEAR_ZERO_REM) {
            this.detailHeightRem.set(fit);
            page.style.setProperty(
              CSS_DETAIL_HEIGHT,
              `${this.detailSlotRem()}rem`,
            );
          }
        }
        this.logInfoDragY('drag-end', page);
      }
      this.logInfoLayout('drag-end');
      this.infoLayoutDragStartedAtMs = null;
      this.infoLayoutLastLogAtMs = null;
    }
    if (this.orientationFlipDeferred) {
      this.orientationFlipDeferred = false;
      const next = viewportOrientation();
      const from = this.lastOrientation;
      // Do not save via currentOrientation() (already `next`); park mem on `from`.
      const page = this.pageEl();
      const fit =
        page != null && !this.detailExpanded()
          ? this.detailContentFitForCollapsedClimbRem(page)
          : this.detailContentFitRem(page);
      if (
        this.detailExpanded() &&
        this.detailHeightRem() > fit + LAYOUT_NEAR_ZERO_REM
      ) {
        this.detailHeightRem.set(fit);
      }
      this.persistLayoutToBucket(from);
      this.hydrateLayoutFromBucket(next, 'hydrate');
      this.lastOrientation = next;
      if (this.orderBookExpanded()) {
        this.noteOrderbookHeightTarget(this.orderbookHeightRem());
      }
      this.normalizeLayoutRems();
      return;
    }
    this.persistDetailLayout();
    this.widgetbarLayout.saveOrderbookHeightRem(this.orderbookHeightRem());
    this.widgetbarLayout.saveOrderbookListOffsetRem(
      this.listLeftoverRem(),
      this.listCompressRem(),
      this.obLeftoverRem(),
    );
  }

  /** Persists detail height and collapsed info-leftover (drag position). */
  private persistDetailLayout(): void {
    const page = this.pageEl();
    const fit =
      page != null && !this.detailExpanded()
        ? this.detailContentFitForCollapsedClimbRem(page)
        : this.detailContentFitRem(page);
    const maxGap =
      page != null && !this.detailExpanded()
        ? this.collapsedInfoClimbGapMaxRem(page)
        : Math.max(0, fit - DETAIL_PANEL_COLLAPSED_HEIGHT_REM);
    const gap = this.detailExpanded()
      ? 0
      : Math.max(0, Math.min(this.infoLeftoverRem(), maxGap));
    // Never persist a slot taller than content-fit (stops overstated reload).
    const height = Math.min(this.detailHeightRem(), fit);
    this.widgetbarLayout.saveDetailHeightRem(height);
    this.widgetbarLayout.saveInfoLeftoverRem(gap);
  }

  /**
   * Natural detail content height (header + body scrollHeight), in rem.
   * Independent of `--detail-height-rem` slot.
   */
  private measureDetailContentRem(page: HTMLElement): number {
    const detail = page.querySelector(SEL_WIDGET_DETAIL) as HTMLElement | null;
    if (!detail) {
      return 0;
    }
    const header = detail.querySelector(
      SEL_DETAIL_HEADER,
    ) as HTMLElement | null;
    const scroll = detail.querySelector(
      '.detail__scroll',
    ) as HTMLElement | null;
    if (!header || !scroll) {
      return 0;
    }
    const headerPx = header.getBoundingClientRect().height;
    const bodyPx = scroll.scrollHeight;
    if (headerPx <= 0 || bodyPx <= 0) {
      return 0;
    }
    return Math.max(0, this.pxToRem(headerPx + bodyPx));
  }

  /**
   * Heals an overstated content-fit ceiling (slot/gap rem mistaken for content).
   * Shared `measured` / `pageCap` may come from a prior DOM read.
   */
  private healOverstatedContentFitCeiling(
    page: HTMLElement,
    measured?: number,
    pageCap?: number,
  ): void {
    const m = measured ?? this.measureDetailContentRem(page);
    const cap = pageCap ?? this.detailContentFitPageCapRem(page);
    const next = planHealOverstatedContentFitCeiling({
      ceilingRem: this.detailContentFitCeilingRem,
      pageRem: this.pxToRem(this.pageHeightPx(page)),
      measuredRem: m,
      pageCapRem: cap,
      loadingSlotCapRem: this.isDetailLoading(page)
        ? this.detailLoadingSlotCapRem(page)
        : null,
      defaultRem: DEFAULT_DETAIL_PANEL_HEIGHT_REM,
      detailMinEpsilon: DETAIL_MIN_EPSILON,
    });
    if (next == null) {
      return;
    }
    if (this.isDetailLoading(page) && m <= DETAIL_MIN_EPSILON) {
      this.setDetailContentFitCeiling(next);
    } else {
      this.detailContentFitCeilingRem = next;
    }
  }

  /**
   * Raises content-fit ceiling from scrollHeight (not painted slot). Cap by
   * page room. Shared `measured` / `pageCap` may come from a prior DOM read.
   */
  private noteDetailContentFitFromPage(
    page: HTMLElement,
    measured?: number,
    pageCap?: number,
  ): void {
    const cap = pageCap ?? this.detailContentFitPageCapRem(page);
    const m = measured ?? this.measureDetailContentRem(page);
    if (m > DETAIL_MIN_EPSILON) {
      this.detailContentNaturalRem = m;
      this.noteDetailContentFitCeiling(Math.min(m, cap));
      return;
    }
    const natural = this.detailContentNaturalRem;
    if (natural != null && natural > DETAIL_MIN_EPSILON) {
      this.noteDetailContentFitCeiling(Math.min(natural, cap));
      return;
    }
    if (!this.detailExpanded()) return;
    if (this.isDetailLoading(page)) {
      this.setDetailContentFitCeiling(this.detailLoadingSlotCapRem(page));
      return;
    }
    const painted = this.paintedDetailRem(page);
    if (painted > DETAIL_MIN_EPSILON) {
      this.noteDetailContentFitCeiling(Math.min(painted, cap));
    }
  }

  /**
   * Runs heal + note in one pass, sharing the single DOM measurement for both.
   */
  private updateDetailContentFitFromPage(page: HTMLElement): void {
    const measured = this.measureDetailContentRem(page);
    const pageCap = this.detailContentFitPageCapRem(page);
    this.healOverstatedContentFitCeiling(page, measured, pageCap);
    this.noteDetailContentFitFromPage(page, measured, pageCap);
  }

  /**
   * Max detail height the page can dock (list + list-leftover + OB floors).
   * Optional `orderbookRem` overrides the live OB slot.
   */
  private detailContentFitPageCapRem(
    page: HTMLElement,
    orderbookRem?: number,
  ): number {
    const pageHeightPx = this.pageHeightPx(page);
    if (pageHeightPx <= 0) {
      return DEFAULT_DETAIL_PANEL_HEIGHT_REM;
    }
    const handleRem = this.pxToRem(this.totalHandleHeightPx(page));
    const pageRem = this.pxToRem(pageHeightPx);
    const listRem = this.effectiveListRem(page);
    const obRem =
      orderbookRem ??
      Math.max(ORDERBOOK_COLLAPSED_HEIGHT_REM, this.orderbookSlotRem());
    return Math.max(
      DETAIL_PANEL_MIN_HEIGHT_REM,
      pageRem - handleRem - obRem - listRem - this.listLeftoverRem(),
    );
  }

  /**
   * Content-fit rem for collapsed detail (gapMax), with OB at reclaim floor.
   */
  private detailContentFitForCollapsedClimbRem(page: HTMLElement): number {
    const obFloor = this.orderBookExpanded()
      ? ORDERBOOK_EXPANDED_MIN_HEIGHT_REM
      : ORDERBOOK_COLLAPSED_HEIGHT_REM;
    const pageCap = this.detailContentFitPageCapRem(page, obFloor);
    return planContentFitRem({
      pageCapRem: pageCap,
      loadingSlotCapRem: this.isDetailLoading(page)
        ? Math.min(this.detailLoadingSlotCapRem(page), pageCap)
        : null,
      measuredRem: this.measureDetailContentRem(page),
      naturalRem: this.detailContentNaturalRem,
      ceilingRem: this.detailContentFitCeilingRem,
      storedRem: this.detailHeightRem(),
      defaultRem: DEFAULT_DETAIL_PANEL_HEIGHT_REM,
      storedDefaultSlackRem: 8,
    });
  }

  /** Max collapsed info-leftover: chrome stays at or below content-fit Y max. */
  private collapsedInfoClimbGapMaxRem(page: HTMLElement): number {
    const fit = this.detailContentFitForCollapsedClimbRem(page);
    return Math.max(0, fit - DETAIL_PANEL_COLLAPSED_HEIGHT_REM);
  }

  /** Raises content-fit ceiling to at least `rem`. */
  private noteDetailContentFitCeiling(rem: number): void {
    if (rem <= DETAIL_MIN_EPSILON) {
      return;
    }
    this.detailContentFitCeilingRem = Math.max(
      this.detailContentFitCeilingRem ?? 0,
      rem,
    );
  }

  /** Replaces content-fit ceiling (loading slot — does not raise). */
  private setDetailContentFitCeiling(rem: number): void {
    if (rem <= DETAIL_MIN_EPSILON) {
      return;
    }
    this.detailContentFitCeilingRem = rem;
  }

  /** True while the detail body shows the loading placeholder. */
  private isDetailLoading(page: HTMLElement): boolean {
    return !!page.querySelector(SEL_DETAIL_LOADING_BLOCK);
  }

  /**
   * Loading rem cap: painted slot height while body is not measurable. Drag-up
   * cannot grow past this (info-6 / info-15).
   */
  private detailLoadingSlotCapRem(page: HTMLElement): number {
    const pageCap = this.detailContentFitPageCapRem(page);
    const painted = this.paintedDetailRem(page);
    const slot =
      painted > DETAIL_MIN_EPSILON ? painted : this.detailHeightRem();
    return Math.max(DETAIL_PANEL_MIN_HEIGHT_REM, Math.min(slot, pageCap));
  }

  /**
   * Content-fit rem for detail clamp: measured/ceiling/stored under page cap.
   */
  private detailContentFitRem(page?: HTMLElement | null): number {
    const pageEl =
      page ??
      this.widgetbarPageRef()?.nativeElement ??
      this.resizePageEl ??
      null;
    const pageCap =
      pageEl != null
        ? this.detailContentFitPageCapRem(pageEl)
        : DEFAULT_DETAIL_PANEL_HEIGHT_REM + 8;
    return planContentFitRem({
      pageCapRem: pageCap,
      loadingSlotCapRem:
        pageEl != null && this.isDetailLoading(pageEl)
          ? this.detailLoadingSlotCapRem(pageEl)
          : null,
      measuredRem: pageEl != null ? this.measureDetailContentRem(pageEl) : 0,
      naturalRem: this.detailContentNaturalRem,
      ceilingRem: this.detailContentFitCeilingRem,
      storedRem: this.detailHeightRem(),
      defaultRem: DEFAULT_DETAIL_PANEL_HEIGHT_REM,
      storedDefaultSlackRem: 8,
    });
  }

  /** Removes the `mousemove` and `mouseup` window listeners attached during a detail drag. */
  private clearDetailResizeListeners(): void {
    if (this.detailResizeMoveListener) {
      window.removeEventListener('mousemove', this.detailResizeMoveListener);
      this.detailResizeMoveListener = null;
    }
    if (this.detailResizeUpListener) {
      window.removeEventListener('mouseup', this.detailResizeUpListener);
      this.detailResizeUpListener = null;
    }
  }

  /** Exposes `window.__otSidebar` diagnostic probe for e2e dumps. */
  private installSidebarProbe(): void {
    installOtSidebarProbe({
      dump: () => JSON.stringify(this.collectSidebarDump()),
      help: () => sidebarProbeHelpText(),
      log: (reason = 'manual') => this.logInfoLayout(reason),
      logOb: (reason = 'manual') =>
        this.logObLayoutState(reason, { force: true }),
    });
  }

  /** Removes `window.__otSidebar` on component destroy. */
  private clearSidebarProbe(): void {
    clearOtSidebarProbe();
  }

  /** True when verbose detail layout debug is enabled in storage. */
  private isInfoLayoutDebugEnabled(): boolean {
    return readInfoLayoutDebugEnabled();
  }

  /** Returns detail layout debug timing values for the current log event. */
  private getInfoLayoutTiming(nowMs: number): {
    sinceDragStartMs: number | null;
    sincePrevLogMs: number | null;
  } {
    const timing = layoutLogTiming(
      nowMs,
      this.infoLayoutDragStartedAtMs,
      this.infoLayoutLastLogAtMs,
    );
    this.infoLayoutLastLogAtMs = nowMs;
    return timing;
  }

  /**
   * Logs detail layout when stuck, when debug=1, or when `force` is set.
   * Drag start/end callers pass force only while debug is on (see begin/stop).
   */
  private logInfoLayout(
    reason: string,
    options: { onlyIfStuck?: boolean; force?: boolean } = {},
  ): void {
    if (typeof window === 'undefined') {
      return;
    }
    const info = this.buildInfoLayoutDebug();
    const debugOn = this.isInfoLayoutDebugEnabled();
    const stuck = info.collapsedStuck;
    if (options.onlyIfStuck) {
      if (!stuck) {
        return;
      }
    } else if (!options.force && !debugOn && !stuck && reason !== 'manual') {
      return;
    }
    const pageEl = this.pageEl();
    writeInfoLayoutSnapshot({
      reason,
      info,
      timing: this.getInfoLayoutTiming(performance.now()),
      maxInfoTopPx: pageEl != null ? this.computeMaxInfoTopPx(pageEl) : null,
      level: stuck ? 'warn' : 'log',
    });
  }

  /** Host for probe dump builders (rem signals + measures; DOM stays in builders). */
  private sidebarDumpHost(): SidebarDumpHost {
    return {
      pageEl: () => this.pageEl(),
      listLeftoverRem: () => this.listLeftoverRem(),
      listCompressRem: () => this.listCompressRem(),
      obLeftoverRem: () => this.obLeftoverRem(),
      infoLeftoverRem: () => this.infoLeftoverRem(),
      listContentRem: () => this.listContentRem(),
      orderBookExpanded: () => this.orderBookExpanded(),
      detailExpanded: () => this.detailExpanded(),
      detailHeightRem: () => this.detailHeightRem(),
      detailSlotRem: () => this.detailSlotRem(),
      orderbookHeightRem: () => this.orderbookHeightRem(),
      orderbookSlotRem: () => this.orderbookSlotRem(),
      orderbookHeightTargetRem: () => this.orderbookHeightTargetRem,
      detailHeightBeforeCollapseRem: () => this.detailHeightBeforeCollapseRem,
      lastOrientation: () => this.lastOrientation,
      isOrderbookFoldParked: () => this.isOrderbookFoldParked(),
      isOrderbookWallsFloorHeld: () => this.isOrderbookWallsFloorHeld(),
      detailContentFitRem: (page) => this.detailContentFitRem(page),
      measureDetailContentRem: (page) => this.measureDetailContentRem(page),
    };
  }

  /** Snapshot used by dump + console for collapsed detail height bugs. */
  private buildInfoLayoutDebug() {
    return buildInfoLayoutDebugFromHost(this.sidebarDumpHost());
  }

  /** Collects a full sidebar layout snapshot returned by `window.__otSidebar.dump()`. */
  private collectSidebarDump(): SidebarDumpPayload {
    return collectSidebarDumpFromHost(this.sidebarDumpHost());
  }

  /**
   * Applies rem + expand flags from an orientation bucket into sidebar signals.
   */
  private hydrateLayoutFromBucket(
    orient: ViewportOrientation,
    reason: string,
  ): void {
    // Only emit bucket-read when the page exists (skip ngOnInit boot — races
    // ahead of ot:timing with no painted geometry).
    const pageBefore = this.pageEl();
    const snap = this.widgetbarLayout.loadSnapshot(orient, {
      log: !!pageBefore,
    });
    this.detailExpanded.set(
      readOrientationFlag(
        DETAIL_PANEL_EXPANDED_STORAGE_KEY,
        DEFAULT_DETAIL_PANEL_EXPANDED,
        orient,
      ),
    );
    this.orderBookExpanded.set(
      readOrientationFlag(
        DETAIL_ORDER_BOOK_EXPANDED_STORAGE_KEY,
        DEFAULT_DETAIL_ORDER_BOOK_EXPANDED,
        orient,
      ),
    );
    this.detailHeightRem.set(snap.detailHeightRem);
    this.orderbookHeightRem.set(snap.orderbookHeightRem);
    this.listLeftoverRem.set(snap.listLeftoverRem);
    this.listCompressRem.set(snap.listCompressRem);
    this.obLeftoverRem.set(snap.obLeftoverRem);
    this.infoLeftoverRem.set(
      this.detailExpanded() ? 0 : Math.max(0, snap.infoLeftoverRem),
    );
    if (snap.activeTab) {
      this.activeTab.set(snap.activeTab);
    }
    const page = pageBefore ?? this.pageEl();
    if (page) {
      page.style.setProperty(CSS_DETAIL_HEIGHT, `${this.detailSlotRem()}rem`);
      page.style.setProperty(CSS_INFO_LEFTOVER, `${this.infoLeftoverRem()}rem`);
      page.style.setProperty(CSS_LIST_LEFTOVER, `${this.listLeftoverRem()}rem`);
      page.style.setProperty(CSS_LIST_COMPRESS, `${this.listCompressRem()}rem`);
      page.style.setProperty(CSS_OB_LEFTOVER, `${this.obLeftoverRem()}rem`);
      this.paintOrderbookSlotCss(page);
      this.logObLayoutState(reason);
    }
  }

  /** Persists current in-memory rem + expand into an orientation bucket. */
  private persistLayoutToBucket(orient: ViewportOrientation): void {
    writeOrientationFlag(
      DETAIL_PANEL_EXPANDED_STORAGE_KEY,
      this.detailExpanded(),
      orient,
    );
    writeOrientationFlag(
      DETAIL_ORDER_BOOK_EXPANDED_STORAGE_KEY,
      this.orderBookExpanded(),
      orient,
    );
    const prior = this.widgetbarLayout.loadSnapshot(orient);
    this.widgetbarLayout.saveSnapshot(
      {
        detailHeightRem: this.detailHeightRem(),
        infoLeftoverRem: this.infoLeftoverRem(),
        orderbookHeightRem: this.orderbookHeightRem(),
        listLeftoverRem: this.listLeftoverRem(),
        listCompressRem: this.listCompressRem(),
        obLeftoverRem: this.obLeftoverRem(),
        sidebarWidthRem: prior.sidebarWidthRem,
        sidebarCollapsed: prior.sidebarCollapsed,
        activeTab: this.activeTab(),
        alertRecentHeightRem: prior.alertRecentHeightRem,
      },
      orient,
    );
  }

  /** Debounced resize settle: flip buckets on orientation cross, else normalize. */
  private onOrientationResizeSettled(): void {
    const next = viewportOrientation();
    this.logObLayout('orient', {
      orient: next,
      w: typeof window !== 'undefined' ? window.innerWidth : 0,
      h: typeof window !== 'undefined' ? window.innerHeight : 0,
      last: this.lastOrientation,
    });
    if (next === this.lastOrientation) {
      this.normalizeLayoutRems();
      return;
    }
    if (this.detailResizing) {
      this.orientationFlipDeferred = true;
      this.logObLayout('flip', {
        from: this.lastOrientation,
        to: next,
        deferred: true,
      });
      this.logObLayoutState('flip', { force: true });
      this.normalizeLayoutRems();
      return;
    }
    this.flipOrientationLayout(next);
  }

  /** Save current bucket, load the other, normalize once. */
  private flipOrientationLayout(next: ViewportOrientation): void {
    const from = this.lastOrientation;
    if (next === from) {
      this.normalizeLayoutRems();
      return;
    }
    this.logObLayout('flip', { from, to: next, deferred: false });
    this.persistLayoutToBucket(from);
    this.hydrateLayoutFromBucket(next, 'hydrate');
    this.lastOrientation = next;
    if (this.orderBookExpanded()) {
      this.noteOrderbookHeightTarget(this.orderbookHeightRem());
    }
    this.normalizeLayoutRems();
    this.logObLayoutState('flip', { force: true });
  }

  /** True when verbose OB layout debug is enabled in storage. */
  private isObLayoutDebugEnabled(): boolean {
    return readObLayoutDebugEnabled();
  }

  /** Gated topic log (bucket R/W, orient) — requires debug=1. */
  private logObLayout(topic: string, kv: Record<string, unknown>): void {
    if (!this.isObLayoutDebugEnabled()) return;
    writeObLayoutLine(topic, kv);
  }

  /** Returns OB debug timing values for the current log event. */
  private getObLayoutTiming(nowMs: number): {
    sinceDragStartMs: number | null;
    sincePrevLogMs: number | null;
  } {
    const timing = layoutLogTiming(
      nowMs,
      this.obLayoutDragStartedAtMs,
      this.obLayoutLastLogAtMs,
    );
    this.obLayoutLastLogAtMs = nowMs;
    return timing;
  }

  /**
   * Logs OB layout when debug=1, `force`, or reason is `manual`. Drag start/end
   * are quiet unless OB layout debug is on.
   */
  private logObLayoutState(
    reason: string,
    options: { force?: boolean } = {},
  ): void {
    if (typeof window === 'undefined') {
      return;
    }
    const debugOn = this.isObLayoutDebugEnabled();
    if (!options.force && !debugOn && reason !== 'manual') {
      return;
    }
    writeObLayoutSnapshot({
      reason,
      ob: this.buildObLayoutDebug(),
      timing: this.getObLayoutTiming(performance.now()),
    });
  }

  /** Snapshot used by dump + console for OB / orientation layout bugs. */
  private buildObLayoutDebug() {
    return buildObLayoutDebugFromHost(this.sidebarDumpHost());
  }

  /** Reads the order-book expanded state from `localStorage`, or returns the default. */
  private static getStoredOrderBookExpanded(): boolean {
    return readOrientationFlag(
      DETAIL_ORDER_BOOK_EXPANDED_STORAGE_KEY,
      DEFAULT_DETAIL_ORDER_BOOK_EXPANDED,
    );
  }

  /** Reads the detail panel expanded state from `localStorage`, or returns the default. */
  private static getStoredDetailExpanded(): boolean {
    return readOrientationFlag(
      DETAIL_PANEL_EXPANDED_STORAGE_KEY,
      DEFAULT_DETAIL_PANEL_EXPANDED,
    );
  }

  /** Ends detail resize on document mouseup. */
  @HostListener('document:mouseup')
  onDocumentMouseUp(): void {
    if (this.detailResizing) this.stopDetailResize();
  }

  /** Re-normalizes panel heights on window resize; flips orientation buckets when crossed. */
  @HostListener('window:resize')
  onWindowResize(): void {
    if (this.orientationResizeTimer != null) {
      clearTimeout(this.orientationResizeTimer);
    }
    this.orientationResizeTimer = setTimeout(() => {
      this.orientationResizeTimer = null;
      this.ngZone.run(() => this.onOrientationResizeSettled());
    }, 150);
  }
}
