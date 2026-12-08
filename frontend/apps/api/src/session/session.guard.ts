// Copyright (c) 2026 Interchouette-ITC
// SPDX-License-Identifier: BUSL-1.1

import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { IS_PUBLIC_KEY } from './public.decorator';
import { SessionService } from './session.service';
import { API_GLOBAL_PREFIX } from '../constants/api-prefix';

/** Swagger mount path under the global prefix (dev only). */
const API_DOCS_PATH_PREFIX = `/${API_GLOBAL_PREFIX}/docs`;

/** SessionGuard — public API. */
@Injectable()
export class SessionGuard implements CanActivate {
  /** Wires Nest-injected collaborators for this provider. */
  constructor(
    private readonly sessionService: SessionService,
    private readonly reflector: Reflector,
  ) {}

  /** Can activate. */
  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const req = context.switchToHttp().getRequest<Request>();
    const path = req.path ?? req.url?.split('?')[0] ?? '';

    if (
      process.env.NODE_ENV !== 'production' &&
      path.startsWith(API_DOCS_PATH_PREFIX)
    ) {
      return true;
    }

    const payload = this.sessionService.resolveSessionPayload(req);
    if (!payload?.sub) {
      throw new UnauthorizedException('Session required');
    }

    req.userId = payload.sub;
    return true;
  }
}
