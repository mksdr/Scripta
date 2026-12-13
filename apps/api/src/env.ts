import { DEFAULT_TOMBSTONE_DAYS } from '@scripta/protocol';

export interface WorkersRateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface ApiEnvBindings {
  ENVIRONMENT?: string;
  DATABASE_URL?: string;
  PUBLIC_ENCRYPTION_KEYS?: string;
  PUBLIC_ENCRYPTION_ACTIVE_KEY_VERSION?: string;
  ALLOWED_ORIGIN?: string;
  EMERGENCY_READ_ONLY?: string;
  MAX_TOTAL_ACTIVE_NOTES?: string;
  MAX_TOTAL_STORAGE_BYTES?: string;
  SLUG_TOMBSTONE_DAYS?: string;
  RATE_LIMIT_NOTE_CREATE_MAX?: string;
  ASSETS?: Fetcher;
  NOTE_CREATE_LIMITER?: WorkersRateLimiter;
  API_READ_LIMITER?: WorkersRateLimiter;
  REPORT_LIMITER?: WorkersRateLimiter;
}

export interface RuntimeConfig {
  readonly environment: 'development' | 'test' | 'staging' | 'production';
  readonly allowedOrigin: string | null;
  readonly emergencyReadOnly: boolean;
  readonly maxTotalActiveNotes: number;
  readonly maxTotalStorageBytes: number;
  readonly slugTombstoneDays: number;
  readonly rateLimitNoteCreatePerHour: number;
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function parseRuntimeConfig(env: ApiEnvBindings): RuntimeConfig {
  const rawEnv = (env.ENVIRONMENT ?? 'development').toLowerCase();
  const environment: RuntimeConfig['environment'] =
    rawEnv === 'production' || rawEnv === 'staging' || rawEnv === 'test' ? rawEnv : 'development';

  return {
    environment,
    allowedOrigin: env.ALLOWED_ORIGIN?.trim() || null,
    emergencyReadOnly: (env.EMERGENCY_READ_ONLY ?? 'false').toLowerCase() === 'true',
    maxTotalActiveNotes: parsePositiveInt(env.MAX_TOTAL_ACTIVE_NOTES, 100_000),
    maxTotalStorageBytes: parsePositiveInt(env.MAX_TOTAL_STORAGE_BYTES, 419_430_400),
    slugTombstoneDays: parsePositiveInt(env.SLUG_TOMBSTONE_DAYS, DEFAULT_TOMBSTONE_DAYS),
    rateLimitNoteCreatePerHour: parsePositiveInt(env.RATE_LIMIT_NOTE_CREATE_MAX, 10),
  };
}
