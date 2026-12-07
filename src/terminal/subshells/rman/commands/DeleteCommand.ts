/**
 * DeleteCommand — DELETE [NOPROMPT] (EXPIRED | OBSOLETE | BACKUP TAG '<x>' |
 *                                    BACKUPSET <n> | ARCHIVELOG ALL)
 *
 * Modes:
 *   - 'EXPIRED'    : catalog-level expired pieces
 *   - 'OBSOLETE'   : retention-policy obsolete sets
 *   - 'BY_TAG'     : remove every set with matching tag (args[0])
 *   - 'BY_BSKEY'   : remove the single set whose bsKey === args[0]
 *   - 'ARCHIVELOG' : remove every archived log via VFS (no-op when empty)
 */

import { obsoleteTableLines } from '../core/obsoleteTable';
import { ok, err, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import { JobBuilder } from '../job/JobBuilder';
import { RedundancyPolicy } from '../policy/RedundancyPolicy';
import { RecoveryWindowPolicy } from '../policy/RecoveryWindowPolicy';
import type { IRetentionPolicy } from '../policy/IRetentionPolicy';
import { completedWithin, parseCompletedClause } from '../core/completedTime';
import { rmanNowMs } from '../core/pureUtils';
import { parseArchivedLogRange, selectArchivedLogs, timesBackedUp } from '../core/archivedLogRange';
import { archivedLogLines } from '../core/backupSetReport';
import { RMAN_ERRORS, rmanFailure, rmanMessage } from '../core/RmanMessages';

const NO_MATCHING_BACKUP = 'specification does not match any backup in the repository';
const NO_OBSOLETE_BACKUP = 'no obsolete backups found';
const MS_PER_DAY = 86_400_000;

export type DeleteMode = 'EXPIRED' | 'OBSOLETE' | 'BY_TAG' | 'BY_BSKEY' | 'ARCHIVELOG' | 'EXPIRED_ARCHIVELOG' | 'ALL' | 'COMPLETED';

export interface DeletionPreview {
  readonly listing: string[];
  readonly proceed: () => Result<string[] | void, RmanError>;
}

export class DeleteCommand implements IRmanCommand<string[] | void> {
  readonly name = 'DELETE';
  constructor(private readonly mode: DeleteMode) {}

  execute(args: string[], cmdCtx: RmanCommandContext): Result<string[] | void, RmanError> {
    const { catalog, ctx, policy, engine } = cmdCtx;

    switch (this.mode) {
      case 'EXPIRED':
        return engine.run(JobBuilder.deleteExpired());

      case 'OBSOLETE': {
        // Optional policy suffix: REDUNDANCY n / RECOVERY WINDOW OF n DAYS
        const suffix = (args[0] ?? '').trim();
        const activePolicy: IRetentionPolicy = (() => {
          const r = suffix.match(/^REDUNDANCY\s+(\d+)$/i);
          if (r) return new RedundancyPolicy(parseInt(r[1], 10));
          const w = suffix.match(/^RECOVERY\s+WINDOW\s+OF\s+(\d+)\s+DAYS?$/i);
          if (w) return new RecoveryWindowPolicy(parseInt(w[1], 10));
          return policy;
        })();
        const snap = catalog.listAll();
        if (snap.ok === false) return snap;
        const obsoleteSets = activePolicy.findObsolete(snap.value.sets, rmanNowMs(ctx));
        return engine.run(JobBuilder.deleteObsolete(obsoleteSets.map(s => s.bsKey), NO_OBSOLETE_BACKUP, {
          retention: true, policyDescription: activePolicy.describe().toLowerCase(), listing: obsoleteTableLines(obsoleteSets, ctx),
        }));
      }

      case 'BY_TAG': {
        const tag = (args[0] ?? '').toUpperCase();
        if (!tag) return err(rmanFailure(RMAN_ERRORS.RMAN_01009_DELETE_TAG));
        const snap = catalog.listAll();
        if (snap.ok === false) return snap;
        const matching = snap.value.sets.filter(s => s.tag.label.toUpperCase() === tag).map(s => s.bsKey);
        return engine.run(JobBuilder.deleteObsolete(matching, NO_MATCHING_BACKUP));
      }

      case 'BY_BSKEY': {
        const keys = (args[0] ?? '').split(',').map(part => Number(part.trim()));
        if (keys.length === 0 || keys.some(key => !Number.isInteger(key))) {
          return err(rmanFailure(RMAN_ERRORS.RMAN_01009_DELETE_BACKUPSET));
        }
        return engine.run(JobBuilder.deleteObsolete(keys, NO_MATCHING_BACKUP, { requireKeys: true }));
      }

      case 'ALL': {
        const snap = catalog.listAll();
        if (snap.ok === false) return snap;
        return engine.run(JobBuilder.deleteObsolete(snap.value.sets.map(s => s.bsKey), NO_MATCHING_BACKUP));
      }

      case 'COMPLETED': {
        const window = parseCompletedClause(args[0] ?? '', rmanNowMs(ctx));
        if (window === null) {
          return err(rmanFailure(RMAN_ERRORS.RMAN_01009_DELETE_DATE, args[0] ?? ''));
        }
        const snap = catalog.listAll();
        if (snap.ok === false) return snap;
        const matching = snap.value.sets.filter(s => completedWithin(window, s.completionTime)).map(s => s.bsKey);
        return engine.run(JobBuilder.deleteObsolete(matching, NO_MATCHING_BACKUP));
      }

      case 'ARCHIVELOG':
      case 'EXPIRED_ARCHIVELOG':
        return this.archivelogRun(args, cmdCtx, 'all');
    }
  }

  preview(args: string[], cmdCtx: RmanCommandContext): Result<DeletionPreview | null, RmanError> {
    const { catalog, ctx, engine, policy } = cmdCtx;
    const snap = catalog.listAll();
    if (snap.ok === false) return snap;
    const sets = snap.value.sets;
    const existing = (keys: readonly number[]): number[] => keys.filter(key => sets.some(set => set.bsKey === key));
    const forSets = (keys: number[], emptyMessage: string, mode: { expired?: boolean } = {}): Result<DeletionPreview | null, RmanError> => {
      if (existing(keys).length === 0 || (this.mode === 'BY_BSKEY' && existing(keys).length !== keys.length)) return ok(null);
      const shown = engine.run(JobBuilder.deleteObsolete(keys, emptyMessage, { ...mode, preview: true }));
      if (shown.ok === false) return shown;
      return ok({ listing: [], proceed: () => engine.run(JobBuilder.deleteObsolete(keys, emptyMessage, { ...mode, silentListing: true })) });
    };
    switch (this.mode) {
      case 'EXPIRED': {
        const expired = catalog.listExpired();
        if (expired.ok === false) return expired;
        return forSets([...new Set(expired.value.map(piece => piece.bsKey))], NO_MATCHING_BACKUP, { expired: true });
      }
      case 'OBSOLETE': {
        const suffix = (args[0] ?? '').trim();
        const redundancy = suffix.match(/^REDUNDANCY\s+(\d+)$/i);
        const window = suffix.match(/^RECOVERY\s+WINDOW\s+OF\s+(\d+)\s+DAYS?$/i);
        const active: IRetentionPolicy = redundancy ? new RedundancyPolicy(parseInt(redundancy[1], 10)) : window ? new RecoveryWindowPolicy(parseInt(window[1], 10)) : policy;
        const obsolete = active.findObsolete(sets, rmanNowMs(ctx));
        if (obsolete.length === 0) return ok(null);
        const keys = obsolete.map(set => set.bsKey);
        const shown = engine.run(JobBuilder.deleteObsolete(keys, NO_OBSOLETE_BACKUP, {
          retention: true, policyDescription: active.describe().toLowerCase(), listing: obsoleteTableLines(obsolete, ctx), preview: true,
        }));
        if (shown.ok === false) return shown;
        return ok({ listing: [], proceed: () => engine.run(JobBuilder.deleteObsolete(keys, NO_OBSOLETE_BACKUP, { silentListing: true })) });
      }
      case 'BY_TAG': {
        const tag = (args[0] ?? '').toUpperCase();
        if (!tag) return ok(null);
        return forSets(sets.filter(set => set.tag.label.toUpperCase() === tag).map(set => set.bsKey), NO_MATCHING_BACKUP);
      }
      case 'BY_BSKEY': {
        const keys = (args[0] ?? '').split(',').map(part => Number(part.trim()));
        if (keys.length === 0 || keys.some(key => !Number.isInteger(key))) return ok(null);
        return forSets(keys, NO_MATCHING_BACKUP);
      }
      case 'ALL':
        return forSets(sets.map(set => set.bsKey), NO_MATCHING_BACKUP);
      case 'COMPLETED': {
        const window = parseCompletedClause(args[0] ?? '', rmanNowMs(ctx));
        if (window === null) return ok(null);
        return forSets(sets.filter(set => completedWithin(window, set.completionTime)).map(set => set.bsKey), NO_MATCHING_BACKUP);
      }
      case 'ARCHIVELOG': {
        const planned = this.archivelogPlan(args, cmdCtx);
        if (planned === null || planned.selected.length === 0) return ok(null);
        return ok({
          listing: [...planned.channel, ...planned.listing, '', ''],
          proceed: () => this.archivelogRun(args, cmdCtx, 'proceed'),
        });
      }
      case 'EXPIRED_ARCHIVELOG':
        return ok(null);
    }
  }

  private archivelogPlan(args: string[], cmdCtx: RmanCommandContext) {
    const { catalog, ctx } = cmdCtx;
    const snap = catalog.listAll();
    if (snap.ok === false) return null;
    const expiredOnly = this.mode === 'EXPIRED_ARCHIVELOG';
    const range = parseArchivedLogRange(args[0] ?? 'ALL');
    const candidates = selectArchivedLogs(
      (ctx.getArchivedLogs?.() ?? []).filter(log => !expiredOnly || log.expired === true), range, log => timesBackedUp(snap.value.sets, log));
    const channel = ['allocated channel: ORA_DISK_1', 'channel ORA_DISK_1: SID=100 device type=DISK'];
    const selected = expiredOnly ? candidates : candidates.filter(log => ctx.vfs.fileExists(log.path));
    const mismatched = expiredOnly ? [] : candidates.filter(log => !ctx.vfs.fileExists(log.path));
    const listing = selected.length > 0 && !expiredOnly ? archivedLogLines(selected, ctx.dbName, ctx) : [];
    return { range, expiredOnly, candidates, channel, selected, mismatched, listing };
  }

  private archivelogRun(args: string[], cmdCtx: RmanCommandContext, stage: 'all' | 'proceed'): Result<string[], RmanError> {
    const { catalog, ctx } = cmdCtx;
    const snap = catalog.listAll();
    if (snap.ok === false) return snap;
    const plan = this.archivelogPlan(args, cmdCtx);
    if (plan === null) return ok([]);
    const { range, expiredOnly, candidates, channel, selected, mismatched, listing } = plan;
    if (candidates.length === 0) return ok([...channel, range.backedUpTimes === undefined || expiredOnly ? 'specification does not match any archived log in the repository' : '', '']);
    const stamp = Math.floor(rmanNowMs(ctx) / 1000);
    const deleted = selected.flatMap((log, index) => {
      if (!expiredOnly) ctx.vfs.deleteFile(log.path);
      ctx.recordArchivedLogDeleted?.(log.path);
      return ['deleted archived log', `archived log file name=${log.path} RECID=${log.recid ?? index + 1} STAMP=${stamp}`];
    });
    const summary = selected.length > 0 ? [`Deleted ${selected.length} ${expiredOnly ? 'EXPIRED ' : ''}objects`, '', ''] : [];
    const warning = mismatched.length === 0 ? [] : [
      '',
      rmanMessage(RMAN_ERRORS.RMAN_06207, mismatched.length, 'DISK'), RMAN_ERRORS.RMAN_06208, RMAN_ERRORS.RMAN_06210,
      RMAN_ERRORS.RMAN_06211, RMAN_ERRORS.RMAN_06212, RMAN_ERRORS.RMAN_06213,
      ...mismatched.map(log => rmanMessage(RMAN_ERRORS.RMAN_06214, log.path)), '', '',
    ];
    return ok(stage === 'proceed' ? [...deleted, ...summary, ...warning] : [...channel, ...listing, ...deleted, ...summary, ...warning]);
  }
}
