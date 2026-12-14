import { parsePublicKeyring } from './crypto/public-keyring.ts';
import { createNeonDb } from './db/client.ts';
import { parseRuntimeConfig, type ApiEnvBindings } from './env.ts';
import { NotesService } from './services/notes-service.ts';

export async function runScheduledCleanup(env: ApiEnvBindings): Promise<{
  purgedNotes: number;
  prunedTombstones: number;
}> {
  if (!env.DATABASE_URL) {
    throw new Error('DATABASE_URL must be configured for scheduled cleanup.');
  }

  const db = createNeonDb(env.DATABASE_URL);
  const keyring = parsePublicKeyring(
    env.PUBLIC_ENCRYPTION_KEYS,
    env.PUBLIC_ENCRYPTION_ACTIVE_KEY_VERSION,
  );
  const config = parseRuntimeConfig(env);
  const notesService = new NotesService({ db, keyring, config });

  let totalPurged = 0;
  let totalPruned = 0;
  const maxBatches = 10;

  for (let batch = 0; batch < maxBatches; batch += 1) {
    const result = await notesService.purgeExpiredNotes(500);
    totalPurged += result.purgedNotes;
    totalPruned += result.prunedTombstones;
    if (result.purgedNotes < 500) {
      break;
    }
  }

  return { purgedNotes: totalPurged, prunedTombstones: totalPruned };
}
