import { Router } from 'express';
import { z } from 'zod';
import type { DatabaseSync } from 'node:sqlite';
import { requireAdmin } from '../auth.js';
import { getParam, parseBody } from '../http.js';
import { adminOverview, decideBusiness, listBusinessesForAdmin } from '../admin-service.js';
import { ApiError } from '../utils.js';

const decisionSchema = z.object({
  action: z.enum(['approve', 'reject', 'suspend', 'reinstate']),
  reason: z.string().max(500).optional().default(''),
});
const STATUSES = ['pending', 'approved', 'rejected', 'suspended', 'all'] as const;

export function adminRouter(db: DatabaseSync): Router {
  const router = Router();
  router.use(requireAdmin);

  router.get('/overview', (_req, res) => {
    res.json(adminOverview(db));
  });

  router.get('/businesses', (req, res) => {
    const status = (getParam(req.query.status as string | string[] | undefined) || 'pending') as (typeof STATUSES)[number];
    if (!STATUSES.includes(status)) throw new ApiError(400, 'Unknown status.');
    res.json({ businesses: listBusinessesForAdmin(db, status) });
  });

  router.post('/businesses/:id/decision', async (req, res) => {
    const input = parseBody(decisionSchema, req.body);
    res.json(await decideBusiness(db, req.user!, getParam(req.params.id), input.action, input.reason));
  });

  return router;
}
