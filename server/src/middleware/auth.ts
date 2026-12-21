import type { NextFunction, Request, Response } from 'express';

export function extractBearerToken(headerValue?: string | string[]): string {
  const raw = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  if (!raw) return '';
  const match = raw.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() ?? raw.trim();
}

export function createAuthMiddleware(apiAuthToken: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!apiAuthToken) {
      next();
      return;
    }

    // Keep /api/health unauthenticated so uptime monitors & quick checks work
    if (req.path === '/health') {
      next();
      return;
    }

    const provided =
      extractBearerToken(req.headers.authorization) ||
      (typeof req.headers['x-api-token'] === 'string'
        ? req.headers['x-api-token'].trim()
        : '');

    if (!provided || provided !== apiAuthToken) {
      res.status(401).json({
        error: 'Unauthorized: invalid or missing API_AUTH_TOKEN',
        code: 'UNAUTHORIZED',
      });
      return;
    }

    next();
  };
}
