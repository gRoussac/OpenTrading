// Copyright (c) 2026 Interchouette-ITC
// SPDX-License-Identifier: BUSL-1.1

import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBody,
  ApiParam,
  ApiQuery,
} from '@nestjs/swagger';
import { ConversationsService } from './conversations.service';
import {
  ConversationDto,
  ListConversationsResponseDto,
  CreateConversationRequestDto,
  UpdateConversationRequestDto,
  AppendConversationMessageRequestDto,
} from './dto/conversations.dto';

/** ConversationsController — public API. */
@ApiTags('conversations')
@Controller('conversations')
export class ConversationsController {
  /** Wires Nest-injected collaborators for this provider. */
  constructor(private readonly conversationsService: ConversationsService) {}

  /** Lists . */
  @Get()
  @ApiOperation({
    summary: 'List conversations',
    description:
      'List conversations for the current user, optionally filtered by symbol',
  })
  @ApiQuery({
    name: 'symbol',
    required: false,
    description: 'Filter by ticker symbol',
  })
  @ApiResponse({
    status: 200,
    description: 'List of conversations',
    type: ListConversationsResponseDto,
  })
  async list(
    @Query('symbol') symbol?: string,
  ): Promise<ListConversationsResponseDto> {
    return this.conversationsService.list(symbol);
  }

  /** Returns . */
  @Get(':id')
  @ApiOperation({
    summary: 'Get conversation',
    description: 'Get a single conversation by ID',
  })
  @ApiParam({ name: 'id', type: Number })
  @ApiResponse({
    status: 200,
    description: 'Conversation',
    type: ConversationDto,
  })
  @ApiResponse({ status: 404, description: 'Not found' })
  async get(@Param('id') id: string): Promise<ConversationDto> {
    return this.conversationsService.get(Number(id));
  }

  /** Creates . */
  @Post()
  @ApiOperation({
    summary: 'Create conversation',
    description: 'Create a new conversation for a symbol',
  })
  @ApiBody({ type: CreateConversationRequestDto })
  @ApiResponse({
    status: 201,
    description: 'Created conversation',
    type: ConversationDto,
  })
  async create(
    @Body() body: CreateConversationRequestDto,
  ): Promise<ConversationDto> {
    return this.conversationsService.create(
      body.symbol,
      body.messages ?? [],
      body.provider,
      body.model,
    );
  }

  /** Updates . */
  @Patch(':id')
  @ApiOperation({
    summary: 'Update conversation',
    description:
      'Update conversation metadata, or replace all messages when messages is provided',
  })
  @ApiParam({ name: 'id', type: Number })
  @ApiBody({ type: UpdateConversationRequestDto })
  @ApiResponse({
    status: 200,
    description: 'Updated conversation',
    type: ConversationDto,
  })
  @ApiResponse({ status: 404, description: 'Not found' })
  async update(
    @Param('id') id: string,
    @Body() body: UpdateConversationRequestDto,
  ): Promise<ConversationDto> {
    return this.conversationsService.update(
      Number(id),
      body.messages,
      body.provider,
      body.model,
    );
  }

  /** Append message. */
  @Post(':id/messages')
  @ApiOperation({
    summary: 'Append conversation message',
    description: 'Append a single message to a conversation',
  })
  @ApiParam({ name: 'id', type: Number })
  @ApiBody({ type: AppendConversationMessageRequestDto })
  @ApiResponse({
    status: 201,
    description: 'Updated conversation with appended message',
    type: ConversationDto,
  })
  @ApiResponse({ status: 404, description: 'Not found' })
  async appendMessage(
    @Param('id') id: string,
    @Body() body: AppendConversationMessageRequestDto,
  ): Promise<ConversationDto> {
    return this.conversationsService.appendMessage(
      Number(id),
      body.message,
      body.provider,
      body.model,
    );
  }

  /** Deletes . */
  @Delete(':id')
  @ApiOperation({
    summary: 'Delete conversation',
    description: 'Delete a conversation',
  })
  @ApiParam({ name: 'id', type: Number })
  @ApiResponse({ status: 200, description: 'Deleted' })
  @ApiResponse({ status: 404, description: 'Not found' })
  async delete(@Param('id') id: string): Promise<{ ok: boolean }> {
    await this.conversationsService.delete(Number(id));
    return { ok: true };
  }
}
