// Copyright (c) 2026 Interchouette-ITC
// SPDX-License-Identifier: BUSL-1.1

import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Response, Request } from 'express';
import { randomUUID } from 'node:crypto';
import {
  DEFAULT_SESSION_SECRET,
  RUST_TOKEN_EXPIRES_IN,
  SESSION_COOKIE_MAX_AGE_MS,
  SESSION_COOKIE_NAME,
} from './session.constants';

export interface SessionJwtPayload {
  sub: string;
}

type SessionCookieSameSite = 'lax' | 'strict' | 'none' | boolean;

/** SessionService — public API. */
@Injectable()
export class SessionService {
  /** Wires Nest-injected collaborators for this provider. */
  constructor(private readonly jwtService: JwtService) {}

  /** Cookie flags from COOKIE_SECURE and COOKIE_SAME_SITE env. */
  private sessionCookieOptions(): {
    httpOnly: boolean;
    sameSite: SessionCookieSameSite;
    path: string;
    secure: boolean;
    maxAge: number;
  } {
    const secure = process.env.COOKIE_SECURE === 'true';
    const sameSiteEnv = process.env.COOKIE_SAME_SITE;
    let sameSite: SessionCookieSameSite = 'lax';
    if (sameSiteEnv === 'false' || sameSiteEnv === 'off') {
      sameSite = false;
    } else if (
      sameSiteEnv === 'lax' ||
      sameSiteEnv === 'strict' ||
      sameSiteEnv === 'none'
    ) {
      sameSite = sameSiteEnv;
    }
    return {
      httpOnly: true,
      sameSite,
      path: '/',
      secure,
      maxAge: SESSION_COOKIE_MAX_AGE_MS,
    };
  }

  /** Whether issue session token. */
  issueSessionToken(userId: string): string {
    return this.jwtService.sign({ sub: userId });
  }

  /** Whether issue rust token. */
  issueRustToken(userId: string): string {
    return this.jwtService.sign(
      { sub: userId },
      { expiresIn: RUST_TOKEN_EXPIRES_IN },
    );
  }

  /** Verify token. */
  verifyToken(token: string): SessionJwtPayload | null {
    try {
      const payload = this.jwtService.verify<SessionJwtPayload>(token);
      if (!payload?.sub) {
        return null;
      }
      return payload;
    } catch {
      return null;
    }
  }

  /** Read cookie. */
  readCookie(req: Request): string | undefined {
    const cookies = req.cookies as Record<string, string> | undefined;
    return cookies?.[SESSION_COOKIE_NAME];
  }

  /** Read bearer token. */
  readBearerToken(req: Request): string | undefined {
    const auth = req.headers.authorization;
    if (!auth?.startsWith('Bearer ')) {
      return undefined;
    }
    const token = auth.slice('Bearer '.length).trim();
    return token.length > 0 ? token : undefined;
  }

  /** Resolves session JWT from HttpOnly cookie or Authorization Bearer header. */
  resolveSessionPayload(req: Request): SessionJwtPayload | null {
    const cookieToken = this.readCookie(req);
    if (cookieToken) {
      const payload = this.verifyToken(cookieToken);
      if (payload) {
        return payload;
      }
    }
    const bearerToken = this.readBearerToken(req);
    if (bearerToken) {
      return this.verifyToken(bearerToken);
    }
    return null;
  }

  /** Sets session cookie. */
  setSessionCookie(res: Response, token: string): void {
    res.cookie(SESSION_COOKIE_NAME, token, this.sessionCookieOptions());
  }

  /** Creates session. */
  createSession(res: Response): { userId: string; sessionToken: string } {
    const userId = randomUUID();
    const sessionToken = this.issueSessionToken(userId);
    this.setSessionCookie(res, sessionToken);
    return { userId, sessionToken };
  }

  /** Public API. */
  static sessionSecret(): string {
    return process.env.SESSION_SECRET || DEFAULT_SESSION_SECRET;
  }
}
