import { Hono } from 'hono';
import {
  createNoteRequestSchema,
  rotateTokenRequestSchema,
  updateNoteRequestSchema,
  updateSettingsRequestSchema,
} from '@scripta/protocol';
import type { SlidingWindowStore } from '../middleware/rate-limit.ts';
import { rateLimitMiddleware } from '../middleware/rate-limit.ts';
import type { ApiEnvBindings, RuntimeConfig } from '../env.ts';
import type { NotesService } from '../services/notes-service.ts';
import { ApiServiceError } from '../services/errors.ts';

async function parseJsonBody(req: Request): Promise<unknown> {
  const contentType = req.headers.get('content-type') ?? '';
  if (!contentType.toLowerCase().includes('application/json')) {
    throw new ApiServiceError(400, 'INVALID_REQUEST', 'Content-Type must be application/json.');
  }
  try {
    return (await req.json()) as unknown;
  } catch {
    throw new ApiServiceError(400, 'INVALID_REQUEST', 'Request body must be valid JSON.');
  }
}

export interface NotesRoutesDeps {
  readonly notesService: NotesService;
  readonly config: RuntimeConfig;
  readonly rateLimitStore: SlidingWindowStore;
  readonly env?: ApiEnvBindings;
}

export function createNotesRouter(deps: NotesRoutesDeps): Hono {
  const router = new Hono();

  const createLimiter = rateLimitMiddleware({
    scope: 'notes:create',
    limit: deps.config.rateLimitNoteCreatePerHour,
    windowMs: 60 * 60 * 1_000,
    store: deps.rateLimitStore,
    workersLimiter: deps.env?.NOTE_CREATE_LIMITER,
  });

  const readLimiter = rateLimitMiddleware({
    scope: 'notes:read',
    limit: 300,
    windowMs: 60 * 1_000,
    store: deps.rateLimitStore,
    workersLimiter: deps.env?.API_READ_LIMITER,
  });

  router.get('/:slug', readLimiter, async (c) => {
    const slug = c.req.param('slug');
    const note = await deps.notesService.getNoteBySlug(slug);
    return c.json(note, 200);
  });

  router.post('/', createLimiter, async (c) => {
    const rawBody = await parseJsonBody(c.req.raw);
    const parsed = createNoteRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      const issueCode =
        firstIssue?.code === 'custom' &&
        (firstIssue as { params?: { errorCode?: string } }).params?.errorCode === 'RESERVED_SLUG'
          ? 'RESERVED_SLUG'
          : 'INVALID_REQUEST';
      throw new ApiServiceError(
        400,
        issueCode,
        firstIssue?.message ?? 'Invalid note creation payload.',
      );
    }

    const created = await deps.notesService.createNote(parsed.data);
    return c.json(created, 201);
  });

  router.put('/:slug', async (c) => {
    const slug = c.req.param('slug');
    const rawBody = await parseJsonBody(c.req.raw);
    const parsed = updateNoteRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new ApiServiceError(
        400,
        'INVALID_REQUEST',
        parsed.error.issues[0]?.message ?? 'Invalid note update payload.',
      );
    }

    const updated = await deps.notesService.updateNote(
      slug,
      c.req.header('authorization'),
      parsed.data,
    );
    return c.json(updated, 200);
  });

  router.delete('/:slug', async (c) => {
    const slug = c.req.param('slug');
    await deps.notesService.deleteNote(slug, c.req.header('authorization'));
    return c.body(null, 204);
  });

  router.patch('/:slug/settings', async (c) => {
    const slug = c.req.param('slug');
    const rawBody = await parseJsonBody(c.req.raw);
    const parsed = updateSettingsRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new ApiServiceError(
        400,
        'INVALID_REQUEST',
        parsed.error.issues[0]?.message ?? 'Invalid note settings payload.',
      );
    }

    const updated = await deps.notesService.updateSettings(
      slug,
      c.req.header('authorization'),
      parsed.data,
    );
    return c.json(updated, 200);
  });

  router.post('/:slug/token/rotate', async (c) => {
    const slug = c.req.param('slug');
    const rawBody = await parseJsonBody(c.req.raw);
    const parsed = rotateTokenRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new ApiServiceError(
        400,
        'INVALID_REQUEST',
        parsed.error.issues[0]?.message ?? 'Invalid token rotation payload.',
      );
    }

    const rotated = await deps.notesService.rotateManagementToken(
      slug,
      c.req.header('authorization'),
      parsed.data,
    );
    return c.json(rotated, 200);
  });

  return router;
}
