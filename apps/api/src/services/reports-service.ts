import type { CreateReportRequest, CreateReportResponse } from '@scripta/protocol';
import { generateUuidV4 } from '@scripta/crypto/core';
import type { ScriptaDb } from '../db/client.ts';
import { abuseReports } from '../db/schema.ts';

export class ReportsService {
  private readonly db: ScriptaDb;
  private readonly now: () => Date;

  constructor(db: ScriptaDb, now: () => Date = () => new Date()) {
    this.db = db;
    this.now = now;
  }

  /**
   * Records an abuse report without disclosing whether the target slug exists.
   * Stores no reporter IP or tracking identifiers.
   */
  async createReport(input: CreateReportRequest): Promise<CreateReportResponse> {
    const id = generateUuidV4();
    const createdAt = this.now();

    await this.db.insert(abuseReports).values({
      id,
      slug: input.slug,
      reason: input.reason,
      details: input.details && input.details.length > 0 ? input.details : null,
      status: 'open',
      createdAt,
    });

    return {
      id,
      status: 'received',
      createdAt: createdAt.toISOString(),
    };
  }
}
