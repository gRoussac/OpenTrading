// Copyright (c) 2026 Interchouette-ITC
// SPDX-License-Identifier: BUSL-1.1

import { Controller, Get, Post, Req, Res } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Public } from './public.decorator';
import { SessionService } from './session.service';

export interface SessionBootstrapResponse {
  ok: true;
  session_token: string;
  rust_token: string;
}

/** SessionController — public API. */
@ApiTags('Session')
@Controller('session')
@Public()
export class SessionController {
  /** Wires Nest-injected collaborators for this provider. */
  constructor(private readonly sessionService: SessionService) {}

  /** Ensures . */
  @Post('ensure')
  @ApiOperation({ summary: 'Ensure a valid anonymous session exists' })
  @ApiResponse({ status: 200, description: 'Session is valid or was created' })
  ensure(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): SessionBootstrapResponse {
    const bearer = this.sessionService.readBearerToken(req);
    const cookie = this.sessionService.readCookie(req);
    const sessionToken = bearer ?? cookie;
    if (sessionToken) {
      const payload = this.sessionService.verifyToken(sessionToken);
      if (payload?.sub) {
        this.sessionService.setSessionCookie(res, sessionToken);
        return this.bootstrapResponse(sessionToken, payload.sub);
      }
    }
    const created = this.sessionService.createSession(res);
    return this.bootstrapResponse(created.sessionToken, created.userId);
  }

  /** Renew. */
  @Post('renew')
  @ApiOperation({
    summary:
      'Issue a new anonymous session (after local storage marker cleared)',
  })
  @ApiResponse({ status: 200, description: 'New session created' })
  renew(@Res({ passthrough: true }) res: Response): SessionBootstrapResponse {
    const { sessionToken, userId } = this.sessionService.createSession(res);
    return this.bootstrapResponse(sessionToken, userId);
  }

  /** Rust token. */
  @Get('rust-token')
  @ApiOperation({ summary: 'Short-lived Bearer JWT for Rust LLM routes' })
  @ApiResponse({ status: 200, description: 'Rust token issued' })
  rustToken(@Req() req: Request) {
    const payload = this.sessionService.resolveSessionPayload(req);
    if (!payload?.sub) {
      return { token: null };
    }
    return { token: this.sessionService.issueRustToken(payload.sub) };
  }

  private bootstrapResponse(
    sessionToken: string,
    userId: string,
  ): SessionBootstrapResponse {
    return {
      ok: true,
      session_token: sessionToken,
      rust_token: this.sessionService.issueRustToken(userId),
    };
  }
}
