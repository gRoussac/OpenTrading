// Copyright (c) 2026 Interchouette-ITC
// SPDX-License-Identifier: BUSL-1.1

import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  RestConversationsService,
  type Conversation,
  type ConversationMessage,
} from '../rest/rest-conversations.service';
import { UserContextService } from '../session/user-context.service';

/** ConversationsService — public API. */
@Injectable()
export class ConversationsService {
  private readonly logger = new Logger(ConversationsService.name);

  /** Wires Nest-injected collaborators for this provider. */
  constructor(
    private readonly rest: RestConversationsService,
    private readonly userContext: UserContextService,
  ) {}

  private get userId(): string {
    return this.userContext.userId;
  }

  /** Lists . */
  async list(symbol?: string): Promise<{ conversations: Conversation[] }> {
    try {
      return await this.rest.list(this.userId, symbol);
    } catch (error) {
      this.logger.error(`List conversations failed: ${error}`);
      throw error;
    }
  }

  /** Returns . */
  async get(id: number): Promise<Conversation> {
    try {
      const conv = await this.rest.get(id, this.userId);
      if (!conv) throw new NotFoundException('Conversation not found');
      return conv;
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`Get conversation ${id} failed: ${error}`);
      throw error;
    }
  }

  /** Creates . */
  async create(
    symbol: string,
    messages: ConversationMessage[] = [],
    provider?: string,
    model?: string,
  ): Promise<Conversation> {
    try {
      return await this.rest.create(
        this.userId,
        symbol,
        messages,
        provider,
        model,
      );
    } catch (error) {
      this.logger.error(`Create conversation failed: ${error}`);
      throw error;
    }
  }

  /** Append message. */
  async appendMessage(
    id: number,
    message: ConversationMessage,
    provider?: string,
    model?: string,
  ): Promise<Conversation> {
    try {
      const existing = await this.rest.get(id, this.userId);
      if (!existing) throw new NotFoundException('Conversation not found');
      return await this.rest.appendMessage(
        id,
        this.userId,
        message,
        provider,
        model,
      );
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`Append conversation ${id} message failed: ${error}`);
      throw error;
    }
  }

  /** Updates . */
  async update(
    id: number,
    messages: ConversationMessage[] | undefined,
    provider?: string,
    model?: string,
  ): Promise<Conversation> {
    try {
      const existing = await this.rest.get(id, this.userId);
      if (!existing) throw new NotFoundException('Conversation not found');
      return await this.rest.update(id, this.userId, messages, provider, model);
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`Update conversation ${id} failed: ${error}`);
      throw error;
    }
  }

  /** Deletes . */
  async delete(id: number): Promise<void> {
    try {
      const existing = await this.rest.get(id, this.userId);
      if (!existing) throw new NotFoundException('Conversation not found');
      await this.rest.delete(id, this.userId);
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`Delete conversation ${id} failed: ${error}`);
      throw error;
    }
  }
}
