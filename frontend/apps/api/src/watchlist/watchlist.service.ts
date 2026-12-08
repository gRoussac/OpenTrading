// Copyright (c) 2026 Interchouette-ITC
// SPDX-License-Identifier: BUSL-1.1

import { ConflictException, Injectable, Logger } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import {
  RestWatchlistService,
  type WatchlistItem,
  type WatchlistList,
  type WatchlistResponse,
} from '../rest/rest-watchlist.service';
import { RustBackendConfigService } from '../config/rust-backend-config.service';
import { UserContextService } from '../session/user-context.service';

export interface WatchlistPriceEntry {
  symbol: string;
  exchange_id: number;
  last_price: number;
  price_at_utc_midnight: number;
  volume: number;
}

/** WatchlistService — public API. */
@Injectable()
export class WatchlistService {
  private readonly logger = new Logger(WatchlistService.name);
  private readonly rustBaseUrl = this.rustBackendConfig.getBaseUrl();

  /** Wires Nest-injected collaborators for this provider. */
  constructor(
    private readonly rest: RestWatchlistService,
    private readonly httpService: HttpService,
    private readonly rustBackendConfig: RustBackendConfigService,
    private readonly userContext: UserContextService,
  ) {}

  private get userId(): string {
    return this.userContext.userId;
  }

  /** Returns the caller watchlist rows from PostgREST. */
  async getWatchlist(): Promise<WatchlistResponse> {
    try {
      return await this.rest.getWatchlist(this.userId);
    } catch (error) {
      this.logger.error(`Failed to fetch watchlist: ${error}`);
      throw error;
    }
  }

  /** Returns lists. */
  async getLists(): Promise<WatchlistList[]> {
    try {
      return await this.rest.getWatchlistLists(this.userId);
    } catch (error) {
      this.logger.error(`Failed to fetch lists: ${error}`);
      throw error;
    }
  }

  /** Creates list. */
  async createList(name: string, colorIndex: number): Promise<WatchlistList> {
    try {
      return await this.rest.createList(this.userId, name, colorIndex);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to create list';
      if (
        message.includes('Maximum') ||
        message.includes('Color index') ||
        message.includes('color_index')
      ) {
        throw new ConflictException(message);
      }
      this.logger.error(`Failed to create list: ${error}`);
      throw error;
    }
  }

  /** Deletes list. */
  async deleteList(listId: number): Promise<void> {
    try {
      await this.rest.deleteList(this.userId, listId);
    } catch (error) {
      this.logger.error(`Failed to delete list ${listId}: ${error}`);
      throw error;
    }
  }

  /** Adds symbol. */
  async addSymbol(
    symbol: string,
    exchangeId: number,
    listId: number,
    marketType?: string,
  ): Promise<WatchlistItem> {
    try {
      return await this.rest.addSymbol(
        this.userId,
        symbol,
        exchangeId,
        listId,
        marketType,
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Symbol already in watchlist';
      if (
        message.includes('already in watchlist') ||
        message.includes('List not found')
      ) {
        throw new ConflictException(message);
      }
      this.logger.error(`Failed to add symbol ${symbol}: ${error}`);
      throw error;
    }
  }

  /** Removes symbol. */
  async removeSymbol(
    symbol: string,
    exchangeId: number,
    listId: number,
    marketType?: string,
  ): Promise<void> {
    try {
      await this.rest.removeSymbol(
        this.userId,
        symbol,
        exchangeId,
        listId,
        marketType,
      );
    } catch (error) {
      this.logger.error(`Failed to remove symbol ${symbol}: ${error}`);
      throw error;
    }
  }

  /** Watchlist prices. */
  async watchlistPrices(body: {
    items: Array<{ symbol: string; exchange_id: number }>;
  }): Promise<WatchlistPriceEntry[]> {
    const response = await firstValueFrom(
      this.httpService.post<WatchlistPriceEntry[]>(
        `${this.rustBaseUrl}/watchlist/prices`,
        body,
        { timeout: 10000, proxy: false },
      ),
    );
    return response.data ?? [];
  }
}
