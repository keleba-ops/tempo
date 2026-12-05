import { Router } from 'express';
import { z } from 'zod';
import type { DatabaseSync } from 'node:sqlite';
import { requireAdmin } from '../auth.js';
import { getParam, parseBody } from '../http.js';
import { adminDeleteUser, adminOverview, decideBusiness, listBusinessesForAdmin, listUsersForAdmin } from '../admin-service.js';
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

  router.get('/users', (req, res) => {
    const q = getParam(req.query.q as string | string[] | undefined).slice(0, 100);
    const role = getParam(req.query.role as string | string[] | undefined);
    const page = Number(getParam(req.query.page as string | string[] | undefined) || 1);
    res.json(listUsersForAdmin(db, {
      q,
      role: role === 'owner' || role === 'customer' ? role : 'all',
      page: Number.isFinite(page) ? page : 1,
    }));
  });

  router.post('/users/:id/delete', async (req, res) => {
    const body = (req.body ?? {}) as { reason?: unknown; confirmEmail?: unknown };
    const result = await adminDeleteUser(db, req.user!, getParam(req.params.id), {
      reason: typeof body.reason === 'string' ? body.reason.slice(0, 500) : '',
      confirmEmail: typeof body.confirmEmail === 'string' ? body.confirmEmail.slice(0, 254) : '',
    });
    res.json({ deleted: true, ...result });
  });

  router.post('/businesses/:id/decision', async (req, res) => {
    const input = parseBody(decisionSchema, req.body);
    res.json(await decideBusiness(db, req.user!, getParam(req.params.id), input.action, input.reason));
  });

  return router;
}
