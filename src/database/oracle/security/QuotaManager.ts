/**
 * QuotaManager — Tablespace quota tracking per user.
 *
 * Oracle tablespace quotas:
 *   - UNLIMITED ON tablespace: user may use any amount
 *   - n M/G/K ON tablespace: user is limited to n bytes
 *   - 0 (no quota): user cannot create segments in that tablespace
 *
 * DBA_TS_QUOTAS / USER_TS_QUOTAS views are backed by this manager.
 */

import type { QuotaRecord } from './types';

const QUOTA_BLOCK_BYTES = 8192;

export class QuotaManager {
  /** key = `username:tablespace` (upper) */
  private quotas = new Map<string, QuotaRecord>();

  // ── Public API ───────────────────────────────────────────────────

  /** Grant quota on a tablespace. size = 'UNLIMITED' | '100M' | '2G' | '0'. */
  grantQuota(username: string, tablespace: string, size: string): void {
    const key = this.key(username, tablespace);
    const asked = this.parseSize(size);
    const maxBytes = asked < 0 ? asked : Math.ceil(asked / QUOTA_BLOCK_BYTES) * QUOTA_BLOCK_BYTES;
    this.quotas.set(key, {
      username: username.toUpperCase(),
      tablespace: tablespace.toUpperCase(),
      maxBytes,
    });
  }

  records(): QuotaRecord[] {
    return [...this.quotas.values()].map(record => ({ ...record }));
  }

  replaceAll(records: readonly QuotaRecord[]): void {
    this.quotas = new Map(records.map(record => [this.key(record.username, record.tablespace), { ...record }]));
  }

  withdrawAll(username: string): void {
    const upper = username.toUpperCase();
    for (const record of this.quotas.values()) if (record.username === upper) record.maxBytes = 0;
  }

  /** Drop all quotas for a user (called when DROP USER). */
  dropUserQuotas(username: string): void {
    const upper = username.toUpperCase();
    for (const [k, v] of this.quotas) {
      if (v.username === upper) this.quotas.delete(k);
    }
  }

  getQuota(username: string, tablespace: string): QuotaRecord | undefined {
    return this.quotas.get(this.key(username, tablespace));
  }

  /** Return all quota rows for DBA_TS_QUOTAS. */
  getAllQuotas(): QuotaRecord[] {
    return Array.from(this.quotas.values()).filter(q => q.maxBytes !== 0);
  }

  /** Return quotas for a specific user (USER_TS_QUOTAS). */
  getUserQuotas(username: string): QuotaRecord[] {
    const upper = username.toUpperCase();
    return Array.from(this.quotas.values()).filter(q => q.username === upper);
  }

  // ── Helpers ──────────────────────────────────────────────────────

  private key(username: string, tablespace: string): string {
    return `${username.toUpperCase()}:${tablespace.toUpperCase()}`;
  }

  /** Convert size string to bytes. Returns -1 for UNLIMITED, 0 for '0'. */
  parseSize(size: string): number {
    const upper = size.toUpperCase().trim();
    if (upper === 'UNLIMITED') return -1;
    if (upper === '0' || upper === '') return 0;
    const match = upper.match(/^(\d+(?:\.\d+)?)\s*([KMGT]?)$/);
    if (!match) return 0;
    const num = parseFloat(match[1]);
    switch (match[2]) {
      case 'K': return Math.round(num * 1024);
      case 'M': return Math.round(num * 1024 * 1024);
      case 'G': return Math.round(num * 1024 * 1024 * 1024);
      case 'T': return Math.round(num * 1024 * 1024 * 1024 * 1024);
      default: return Math.round(num);
    }
  }
}
