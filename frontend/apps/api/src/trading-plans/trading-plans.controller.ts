// Copyright (c) 2026 Interchouette-ITC
// SPDX-License-Identifier: BUSL-1.1

import {
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Body,
  Query,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiParam,
  ApiQuery,
  ApiBody,
} from '@nestjs/swagger';
import {
  TradingPlanDto,
  CreateTradingPlanDto,
  ListTradingPlansResponseDto,
} from './dto/trading-plans.dto';
import { TradingPlansService } from './trading-plans.service';

/** TradingPlansController — public API. */
@ApiTags('trading-plans')
@Controller('trading-plans')
export class TradingPlansController {
  /** Wires Nest-injected collaborators for this provider. */
  constructor(private readonly tradingPlansService: TradingPlansService) {}

  /** Lists . */
  @Get()
  @ApiOperation({
    summary: 'List trading plans',
    description:
      'List trading plans for the current user, optionally filtered by symbol',
  })
  @ApiQuery({
    name: 'symbol',
    required: false,
    description: 'Filter by ticker symbol',
  })
  @ApiResponse({
    status: 200,
    description: 'List of trading plans',
    type: ListTradingPlansResponseDto,
  })
  async list(
    @Query('symbol') symbol?: string,
  ): Promise<ListTradingPlansResponseDto> {
    return this.tradingPlansService.list(symbol);
  }

  /** Creates . */
  @Post()
  @ApiOperation({
    summary: 'Create trading plan',
    description: 'Create a new trading plan for the current user',
  })
  @ApiBody({ type: CreateTradingPlanDto })
  @ApiResponse({
    status: 201,
    description: 'Created trading plan',
    type: TradingPlanDto,
  })
  async create(@Body() dto: CreateTradingPlanDto): Promise<TradingPlanDto> {
    return this.tradingPlansService.create(dto);
  }

  /** Returns . */
  @Get(':id')
  @ApiOperation({
    summary: 'Get trading plan',
    description: 'Get a single trading plan by ID',
  })
  @ApiParam({ name: 'id', type: Number })
  @ApiResponse({
    status: 200,
    description: 'Trading plan',
    type: TradingPlanDto,
  })
  @ApiResponse({ status: 404, description: 'Not found' })
  async get(@Param('id') id: string): Promise<TradingPlanDto> {
    return this.tradingPlansService.get(Number(id));
  }

  /** Deletes . */
  @Delete(':id')
  @ApiOperation({
    summary: 'Delete trading plan',
    description: 'Delete a trading plan',
  })
  @ApiParam({ name: 'id', type: Number })
  @ApiResponse({ status: 200, description: 'Deleted' })
  @ApiResponse({ status: 404, description: 'Not found' })
  async delete(@Param('id') id: string): Promise<{ ok: boolean }> {
    await this.tradingPlansService.delete(Number(id));
    return { ok: true };
  }
}
