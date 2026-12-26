import { timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';

export const requireToken = (token: string): RequestHandler => {
  const expected = Buffer.from(token);
  return (req, res, next) => {
    const given = Buffer.from(req.get('x-yourtr-token') ?? '');
    if (given.length === expected.length && timingSafeEqual(given, expected)) return next();
    res.status(403).json({ error: 'This request did not come from the YourTR app.' });
  };
};
