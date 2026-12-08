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
  RecognizedPatternDto,
  CreateRecognizedPatternDto,
  ListRecognizedPatternsResponseDto,
} from './dto/recognized-patterns.dto';
import { RecognizedPatternsService } from './recognized-patterns.service';

/** RecognizedPatternsController — public API. */
@ApiTags('recognized-patterns')
@Controller('recognized-patterns')
export class RecognizedPatternsController {
  /** Wires Nest-injected collaborators for this provider. */
  constructor(
    private readonly recognizedPatternsService: RecognizedPatternsService,
  ) {}

  /** Lists . */
  @Get()
  @ApiOperation({
    summary: 'List recognized patterns',
    description:
      'List recognized patterns for the current user, optionally filtered by symbol',
  })
  @ApiQuery({
    name: 'symbol',
    required: false,
    description: 'Filter by ticker symbol',
  })
  @ApiResponse({
    status: 200,
    description: 'List of recognized patterns',
    type: ListRecognizedPatternsResponseDto,
  })
  async list(
    @Query('symbol') symbol?: string,
  ): Promise<ListRecognizedPatternsResponseDto> {
    return this.recognizedPatternsService.list(symbol);
  }

  /** Creates . */
  @Post()
  @ApiOperation({
    summary: 'Create recognized pattern',
    description: 'Create a new recognized pattern for the current user',
  })
  @ApiBody({ type: CreateRecognizedPatternDto })
  @ApiResponse({
    status: 201,
    description: 'Created recognized pattern',
    type: RecognizedPatternDto,
  })
  async create(
    @Body() dto: CreateRecognizedPatternDto,
  ): Promise<RecognizedPatternDto> {
    return this.recognizedPatternsService.create(dto);
  }

  /** Returns . */
  @Get(':id')
  @ApiOperation({
    summary: 'Get recognized pattern',
    description: 'Get a single recognized pattern by ID',
  })
  @ApiParam({ name: 'id', type: Number })
  @ApiResponse({
    status: 200,
    description: 'Recognized pattern',
    type: RecognizedPatternDto,
  })
  @ApiResponse({ status: 404, description: 'Not found' })
  async get(@Param('id') id: string): Promise<RecognizedPatternDto> {
    return this.recognizedPatternsService.get(Number(id));
  }

  /** Deletes . */
  @Delete(':id')
  @ApiOperation({
    summary: 'Delete recognized pattern',
    description: 'Delete a recognized pattern',
  })
  @ApiParam({ name: 'id', type: Number })
  @ApiResponse({ status: 200, description: 'Deleted' })
  @ApiResponse({ status: 404, description: 'Not found' })
  async delete(@Param('id') id: string): Promise<{ ok: boolean }> {
    await this.recognizedPatternsService.delete(Number(id));
    return { ok: true };
  }
}
