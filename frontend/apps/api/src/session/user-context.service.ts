// Copyright (c) 2026 Interchouette-ITC
// SPDX-License-Identifier: BUSL-1.1

import {
  Injectable,
  Inject,
  Scope,
  UnauthorizedException,
} from '@nestjs/common';
import { REQUEST } from '@nestjs/core';
import type { Request } from 'express';

/** Request-scoped user id set by SessionGuard after JWT verification. */
@Injectable({ scope: Scope.REQUEST })
export class UserContextService {
  /** Wires Nest-injected collaborators for this provider. */
  constructor(@Inject(REQUEST) private readonly request: Request) {}

  /** User id. */
  get userId(): string {
    const id = this.request.userId;
    if (!id) {
      throw new UnauthorizedException('Session required');
    }
    return id;
  }
}
