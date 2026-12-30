import type { RequestHandler } from 'express';
import { OriginNotAllowedError } from './errors.ts';

// 적어 둔 출처만 허용한다. 확인하지 않은 Origin이나 *를 돌려주지 않는다 (OP-5)
export function createCors(origins: string[]): RequestHandler {
  return (req, res, next) => {
    const { origin } = req.headers;
    const allowed = origin !== undefined && origins.includes(origin);
    res.vary('Origin');
    if (allowed) res.set({ 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true' });
    if (req.method !== 'OPTIONS') return next();
    if (allowed) {
      res.set({ 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE' });
    }
    res.status(204).end();
  };
}

// 쿠키를 쓰는 라우트는 출처가 없어도 거부한다 (OP-5)
export function createOriginCheck(origins: string[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.headers.origin || !origins.includes(req.headers.origin)) throw new OriginNotAllowedError();
    next();
  };
}
