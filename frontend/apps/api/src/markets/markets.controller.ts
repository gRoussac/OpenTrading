// Copyright (c) 2026 Interchouette-ITC
// SPDX-License-Identifier: BUSL-1.1

import {
  BadRequestException,
  Controller,
  Get,
  NotFoundException,
  Param,
  Query,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiParam,
  ApiQuery,
} from '@nestjs/swagger';
import { MarketsService } from './markets.service';
import type { MarketSearchHitDto } from './markets.service';
import {
  RawMarketDataDto,
  CandleDto,
  MarketNotFoundErrorDto,
} from './dto/markets.dto';

import { ExchangeEntryDto } from './markets.service';

function requireMarketType(marketType?: string): string {
  const value = marketType?.trim();
  if (!value) {
    throw new BadRequestException('market_type is required');
  }
  return value;
}

/** MarketsController — public API. */
@ApiTags('markets')
@Controller('markets')
export class MarketsController {
  /** Wires Nest-injected collaborators for this provider. */
  constructor(private readonly marketsService: MarketsService) {}

  /** Lists known exchanges, priming the Nest cache on first call. */
  @Get('exchanges')
  @ApiOperation({
    summary: 'List exchanges',
    description:
      'Supported exchanges (exchange_id, exchange label). Single source of truth for dropdowns and tool params.',
  })
  @ApiResponse({
    status: 200,
    description: 'List of { exchange_id, exchange }',
  })
  async getExchanges(): Promise<ExchangeEntryDto[]> {
    return this.marketsService.getExchanges();
  }

  /** Popular symbols. */
  @Get('popular')
  @ApiOperation({
    summary: 'Popular markets by volume',
    description:
      'Top spot pairs by 24h volume on one exchange (default Binance), deduped by base asset.',
  })
  @ApiQuery({
    name: 'exchange_id',
    required: false,
    description: 'Exchange id (default 1 = Binance)',
    type: Number,
  })
  @ApiQuery({
    name: 'quote',
    required: false,
    description: 'Quote currency (default USDT)',
    example: 'USDT',
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    description: 'Max results (default 12, max 24)',
    type: Number,
  })
  @ApiResponse({
    status: 200,
    description: 'List of market search hits',
  })
  async popularSymbols(
    @Query('exchange_id') exchangeId?: string,
    @Query('quote') quote?: string,
    @Query('limit') limit?: string,
  ): Promise<MarketSearchHitDto[]> {
    const parsedExchangeId =
      exchangeId != null && exchangeId !== '' ? Number(exchangeId) : undefined;
    if (parsedExchangeId != null && Number.isNaN(parsedExchangeId)) {
      throw new BadRequestException('exchange_id must be a number');
    }
    const parsedLimit =
      limit != null && limit !== '' ? Number(limit) : undefined;
    if (parsedLimit != null && Number.isNaN(parsedLimit)) {
      throw new BadRequestException('limit must be a number');
    }
    return this.marketsService.popularSymbols({
      exchangeId: parsedExchangeId,
      quote: quote || undefined,
      limit: parsedLimit,
    });
  }

  /** Browse symbols. */
  @Get('browse')
  @ApiOperation({
    summary: 'Browse symbols',
    description:
      'Browse trading pairs by exchange and/or quote. exchange_id or quote is required.',
  })
  @ApiQuery({
    name: 'exchange_id',
    required: false,
    description: 'Exchange id filter',
    type: Number,
  })
  @ApiQuery({
    name: 'quote',
    required: false,
    description: 'Quote currency filter (e.g. USDT)',
    example: 'USDT',
  })
  @ApiQuery({
    name: 'q',
    required: false,
    description: 'Optional substring filter',
    example: 'BTC',
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    description: 'Max results (default 100)',
    type: Number,
  })
  @ApiResponse({
    status: 200,
    description: 'List of market search hits',
  })
  async browseSymbols(
    @Query('exchange_id') exchangeId?: string,
    @Query('quote') quote?: string,
    @Query('q') q?: string,
    @Query('limit') limit?: string,
    @Query('market_type') marketType?: string,
  ): Promise<MarketSearchHitDto[]> {
    const parsedExchangeId =
      exchangeId != null && exchangeId !== '' ? Number(exchangeId) : undefined;
    if (parsedExchangeId != null && Number.isNaN(parsedExchangeId)) {
      throw new BadRequestException('exchange_id must be a number');
    }
    const parsedLimit =
      limit != null && limit !== '' ? Number(limit) : undefined;
    if (parsedLimit != null && Number.isNaN(parsedLimit)) {
      throw new BadRequestException('limit must be a number');
    }
    return this.marketsService.browseSymbols({
      marketType: requireMarketType(marketType),
      exchangeId: parsedExchangeId,
      quote: quote || undefined,
      q: q || undefined,
      limit: parsedLimit,
    });
  }

  /** Search symbols. */
  @Get('search')
  @ApiOperation({
    summary: 'Search symbols',
    description:
      'Search trading pairs with optional exchange, quote, and limit filters.',
  })
  @ApiQuery({
    name: 'q',
    required: true,
    description: 'Search query (e.g. BTC, ETH)',
    example: 'BTC',
  })
  @ApiQuery({
    name: 'exchange_id',
    required: false,
    description: 'Optional exchange id filter',
    type: Number,
  })
  @ApiQuery({
    name: 'quote',
    required: false,
    description: 'Optional quote currency filter (e.g. USDT)',
    example: 'USDT',
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    description: 'Max results (default 100)',
    type: Number,
  })
  @ApiResponse({
    status: 200,
    description: 'List of market search hits',
  })
  async searchSymbols(
    @Query('q') q: string,
    @Query('exchange_id') exchangeId?: string,
    @Query('quote') quote?: string,
    @Query('limit') limit?: string,
    @Query('market_type') marketType?: string,
  ): Promise<MarketSearchHitDto[]> {
    const parsedExchangeId =
      exchangeId != null && exchangeId !== '' ? Number(exchangeId) : undefined;
    if (parsedExchangeId != null && Number.isNaN(parsedExchangeId)) {
      throw new BadRequestException('exchange_id must be a number');
    }
    const parsedLimit =
      limit != null && limit !== '' ? Number(limit) : undefined;
    if (parsedLimit != null && Number.isNaN(parsedLimit)) {
      throw new BadRequestException('limit must be a number');
    }
    return this.marketsService.searchSymbols({
      q: q || '',
      marketType: requireMarketType(marketType),
      exchangeId: parsedExchangeId,
      quote: quote || undefined,
      limit: parsedLimit,
    });
  }

  /** Loads OHLC candles from the Rust backend for the requested market and interval. */
  @Get(':symbol/ohlc')
  @ApiOperation({
    summary: 'Get OHLC candles',
    description:
      'Retrieve OHLC (Open, High, Low, Close) candle data for a symbol',
  })
  @ApiParam({
    name: 'symbol',
    description: 'Trading symbol (e.g., BTCUSDT)',
    example: 'BTCUSDT',
  })
  @ApiQuery({
    name: 'interval',
    required: false,
    description: 'Candle interval (e.g., 1m, 5m, 1h, 1d)',
    example: '1d',
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    description: 'Number of candles to retrieve',
    example: 100,
    type: Number,
  })
  @ApiQuery({
    name: 'exchange_id',
    required: true,
    description: 'Exchange id (from exchanges table)',
    type: Number,
  })
  @ApiQuery({
    name: 'market_type',
    required: false,
    description: 'Market type (spot or perpetual; default spot)',
    example: 'spot',
  })
  @ApiResponse({
    status: 200,
    description: 'Successfully retrieved OHLC data',
    type: [CandleDto],
  })
  async getOhlc(
    @Param('symbol') symbol: string,
    @Query('exchange_id') exchangeId: number,
    @Query('interval') interval?: string,
    @Query('limit') limit?: string,
    @Query('market_type') marketType?: string,
  ): Promise<CandleDto[]> {
    const id = exchangeId != null ? Number(exchangeId) : 1;
    if (Number.isNaN(id)) {
      throw new BadRequestException('exchange_id is required');
    }
    return this.marketsService.getOhlc(
      symbol,
      interval || '1d',
      limit ? parseInt(limit, 10) : 100,
      id,
      requireMarketType(marketType),
    );
  }

  /** Loads the order book snapshot from the Rust backend. */
  @Get(':symbol/orderbook')
  @ApiOperation({
    summary: 'Get order book depth',
    description:
      'Full depth order book for a symbol (Binance spot).',
  })
  @ApiParam({
    name: 'symbol',
    description: 'Trading symbol (e.g., BTCUSDT)',
    example: 'BTCUSDT',
  })
  @ApiQuery({
    name: 'exchange_id',
    required: true,
    description: 'Exchange id',
    type: Number,
  })
  @ApiQuery({
    name: 'market_type',
    required: false,
    description: 'Market type (default spot)',
    example: 'spot',
  })
  @ApiQuery({
    name: 'depth',
    required: false,
    description: 'Depth levels (default 50, max 500)',
    type: Number,
  })
  async getOrderBook(
    @Param('symbol') symbol: string,
    @Query('exchange_id') exchangeId: number,
    @Query('market_type') marketType?: string,
    @Query('depth') depth?: string,
  ): Promise<unknown> {
    const id = Number(exchangeId);
    if (Number.isNaN(id)) {
      throw new BadRequestException('exchange_id is required');
    }
    const parsedDepth =
      depth != null && depth !== '' ? Number(depth) : undefined;
    if (parsedDepth != null && Number.isNaN(parsedDepth)) {
      throw new BadRequestException('depth must be a number');
    }
    return this.marketsService.getOrderBook(
      symbol,
      id,
      requireMarketType(marketType),
      parsedDepth,
    );
  }

  /** Returns recent trades. */
  @Get(':symbol/trades')
  @ApiOperation({
    summary: 'Get recent trades',
    description: 'Recent trades for a symbol (Binance spot).',
  })
  @ApiParam({
    name: 'symbol',
    description: 'Trading symbol (e.g., BTCUSDT)',
    example: 'BTCUSDT',
  })
  @ApiQuery({
    name: 'exchange_id',
    required: true,
    description: 'Exchange id',
    type: Number,
  })
  @ApiQuery({
    name: 'market_type',
    required: false,
    description: 'Market type (default spot)',
    example: 'spot',
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    description: 'Max trades to return',
    type: Number,
  })
  async getRecentTrades(
    @Param('symbol') symbol: string,
    @Query('exchange_id') exchangeId: number,
    @Query('market_type') marketType?: string,
    @Query('limit') limit?: string,
  ): Promise<unknown> {
    const id = Number(exchangeId);
    if (Number.isNaN(id)) {
      throw new BadRequestException('exchange_id is required');
    }
    const parsedLimit =
      limit != null && limit !== '' ? Number(limit) : undefined;
    if (parsedLimit != null && Number.isNaN(parsedLimit)) {
      throw new BadRequestException('limit must be a number');
    }
    return this.marketsService.getRecentTrades(
      symbol,
      id,
      requireMarketType(marketType),
      parsedLimit,
    );
  }

  /** Returns performance. */
  @Get(':symbol/performance')
  @ApiOperation({
    summary: 'Get period performance',
    description: 'Percent change for 1D, 1W, 1M, 3M, 6M, 1Y from daily OHLC.',
  })
  @ApiParam({
    name: 'symbol',
    description: 'Trading symbol (e.g., BTCUSDT)',
    example: 'BTCUSDT',
  })
  @ApiQuery({
    name: 'exchange_id',
    required: true,
    description: 'Exchange id (from exchanges table)',
    type: Number,
  })
  @ApiResponse({
    status: 200,
    description:
      'Period returns as percentages, e.g. { "1D": 1.5, "1Y": 12.3 }',
  })
  async getPerformance(
    @Param('symbol') symbol: string,
    @Query('exchange_id') exchangeId: number,
    @Query('market_type') marketType?: string,
  ): Promise<Record<string, number>> {
    const id = exchangeId != null ? Number(exchangeId) : 1;
    if (Number.isNaN(id)) {
      throw new BadRequestException('exchange_id is required');
    }
    return this.marketsService.getPerformance(
      symbol,
      id,
      requireMarketType(marketType),
    );
  }

  /** Returns market by symbol. */
  @Get(':symbol')
  @ApiOperation({
    summary: 'Get market by symbol',
    description: 'Retrieve 24h ticker data for a specific trading symbol',
  })
  @ApiParam({
    name: 'symbol',
    description: 'Trading symbol (e.g., BTCUSDT)',
    example: 'BTCUSDT',
  })
  @ApiResponse({
    status: 200,
    description: 'Raw market data (no 24h percent change)',
    type: RawMarketDataDto,
  })
  @ApiQuery({
    name: 'exchange_id',
    required: true,
    description: 'Exchange id (from exchanges table)',
    type: Number,
  })
  @ApiQuery({
    name: 'market_type',
    required: false,
    description: 'Market type (spot or perpetual; default spot)',
    example: 'spot',
  })
  @ApiResponse({
    status: 404,
    description: 'Market not found',
    type: MarketNotFoundErrorDto,
  })
  async getMarketBySymbol(
    @Param('symbol') symbol: string,
    @Query('exchange_id') exchangeId: number,
    @Query('market_type') marketType?: string,
  ) {
    if (exchangeId == null || Number.isNaN(Number(exchangeId))) {
      throw new BadRequestException('exchange_id required');
    }
    const market = await this.marketsService.getMarketBySymbol(
      symbol,
      Number(exchangeId),
      requireMarketType(marketType),
    );
    if (!market) {
      throw new NotFoundException('Market not found');
    }
    return market;
  }
}
