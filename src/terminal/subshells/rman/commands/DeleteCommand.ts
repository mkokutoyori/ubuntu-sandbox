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

import { rememberUncataloged } from './CatalogCommand';
import { chosenDatafileCopies, requiredDatafileCopies } from '../core/datafileCopySpecification';
import { automaticChannelOpening } from '../core/channelAllocation';
import { dbUniqueNameOf } from '../core/databaseRole';
import { recidOf } from '../catalog/recovery/CatalogedRepository';
import { obsoleteTableLines } from '../core/obsoleteTable';
import { findObsolescence } from '../policy/archivedLogRetention';
import { ok, err, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import { JobBuilder } from '../job/JobBuilder';
import { RedundancyPolicy } from '../policy/RedundancyPolicy';
import { RecoveryWindowPolicy } from '../policy/RecoveryWindowPolicy';
import type { IRetentionPolicy } from '../policy/IRetentionPolicy';
import { completedWithin, parseCompletedClause } from '../core/completedTime';
import { archivedLogStamp, formatFailureTime, oracleStamp, rmanNowMs, rmanWall } from '../core/pureUtils';
import { unknownCopyTargetFailure } from '../core/unknownTarget';
import { channelsInForce } from '../core/channelAllocation';
import { withChannelTallies } from '../core/channelTally';
import { dropBackupSet } from '../core/dropBackupSet';
import { copiesInListingOrder, controlfileCopyLines, datafileCopyLines, datafileCopyTable, NO_ARCHIVED_LOG, NO_BACKUP, NO_CONTROLFILE_COPY, NO_DATAFILE_COPY, selectControlfileCopies, selectDatafileCopies } from '../core/datafileCopyListing';
import { inCurrentIncarnation, parseArchivedLogRange, selectArchivedLogs, timesBackedUp } from '../core/archivedLogRange';
import { archivedLogLines } from '../core/backupSetReport';
import { RMAN_ERRORS, rmanFailure, rmanMessage, rmanStack } from '../core/RmanMessages';
import { archivedLogDeletionRule, archivedLogKeptLines, deletionPolicyAllows } from '../policy/archivedLogDeletionPolicy';

const NO_OBSOLETE_BACKUP = 'no obsolete backups found';
const MS_PER_DAY = 86_400_000;

export type DeleteMode = 'EXPIRED' | 'OBSOLETE' | 'BY_TAG' | 'BY_BSKEY' | 'ARCHIVELOG' | 'EXPIRED_ARCHIVELOG' | 'ALL' | 'COMPLETED' | 'COPY' | 'EXPIRED_COPY';

export interface DeletionPreview {
  readonly announcesChannels?: boolean;
  readonly listing: string[];
  readonly prompt?: string;
  readonly proceed: () => Result<string[] | void, RmanError>;
  readonly declined?: () => Result<string[] | void, RmanError>;
}

const isBackupSet = (set: { readonly type: string }): boolean => set.type !== 'DATAFILECOPY' && set.type !== 'CONTROLFILECOPY';

export class DeleteCommand implements IRmanCommand<string[] | void> {
  readonly name = 'DELETE';
  constructor(private readonly mode: DeleteMode, private readonly uncatalog = false, private readonly datafilesOnly = false, private readonly force = false) {}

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
        const { sets: obsoleteSets, logs: obsoleteLogs } = findObsolescence(activePolicy, snap.value.sets, ctx.getArchivedLogs?.() ?? [], rmanNowMs(ctx));
        return engine.run(JobBuilder.deleteObsolete(obsoleteSets.map(s => s.bsKey), NO_OBSOLETE_BACKUP, {
          retention: true, policyDescription: activePolicy.describe().toLowerCase(),
          listing: obsoleteSets.length + obsoleteLogs.length === 0 ? [] : obsoleteTableLines(obsoleteSets, ctx, obsoleteLogs),
          logRecids: obsoleteLogs.map(log => log.recid ?? 0),
        }));
      }

      case 'BY_TAG': {
        const tag = (args[0] ?? '').toUpperCase();
        if (!tag) return err(rmanFailure(RMAN_ERRORS.RMAN_01009_DELETE_TAG));
        const snap = catalog.listAll();
        if (snap.ok === false) return snap;
        const matching = snap.value.sets.filter(s => isBackupSet(s) && s.tag.label.toUpperCase() === tag).map(s => s.bsKey);
        return engine.run(JobBuilder.deleteObsolete(matching, NO_BACKUP, { uncatalog: this.uncatalog }));
      }

      case 'BY_BSKEY': {
        const keys = (args[0] ?? '').split(',').map(part => Number(part.trim()));
        if (keys.length === 0 || keys.some(key => !Number.isInteger(key))) {
          return err(rmanFailure(RMAN_ERRORS.RMAN_01009_DELETE_BACKUPSET));
        }
        return engine.run(JobBuilder.deleteObsolete(keys, NO_BACKUP, { requireKeys: true, uncatalog: this.uncatalog }));
      }

      case 'ALL': {
        const snap = catalog.listAll();
        if (snap.ok === false) return snap;
        return engine.run(JobBuilder.deleteObsolete(snap.value.sets.filter(isBackupSet).map(s => s.bsKey), NO_BACKUP));
      }

      case 'COMPLETED': {
        const window = parseCompletedClause(args[0] ?? '', rmanNowMs(ctx), ctx.hostZoneName?.());
        if (window === null) {
          return err(rmanFailure(RMAN_ERRORS.RMAN_01009_DELETE_DATE, args[0] ?? ''));
        }
        const snap = catalog.listAll();
        if (snap.ok === false) return snap;
        const matching = snap.value.sets.filter(s => isBackupSet(s) && completedWithin(window, s.completionTime)).map(s => s.bsKey);
        return engine.run(JobBuilder.deleteObsolete(matching, NO_BACKUP));
      }

      case 'ARCHIVELOG':
      case 'EXPIRED_ARCHIVELOG':
        return this.archivelogRun(args, cmdCtx, 'all');

      case 'COPY':
      case 'EXPIRED_COPY': {
        const refused = this.copyTargetFailure(args, cmdCtx);
        if (refused !== null) return err(refused);
        return this.copyRun(args, cmdCtx, 'all');
      }
    }
  }

  private copyTargetFailure(args: string[], cmdCtx: RmanCommandContext): RmanError | null {
    const { catalog, ctx } = cmdCtx;
    const verb = this.uncatalog ? 'uncatalog' : 'delete';
    const failedAt = formatFailureTime(rmanWall(ctx));
    if (this.datafilesOnly) {
      const recorded = catalog.listAll();
      if (recorded.ok === false) return null;
      const choice = (this.uncatalog ? requiredDatafileCopies : chosenDatafileCopies)(args[0] ?? 'ALL', recorded.value.sets, ctx);
      if ('copies' in choice) return null;
      const refused = rmanStack(rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, verb, failedAt), ...choice.refusal);
      return this.uncatalog ? refused : { ...refused, preamble: automaticChannelOpening(cmdCtx.pool) };
    }
    return unknownCopyTargetFailure(args[0] ?? '', ctx.getDatafiles(), verb, failedAt, this.uncatalog ? undefined : () => automaticChannelOpening(cmdCtx.pool));
  }

  preview(args: string[], cmdCtx: RmanCommandContext): Result<DeletionPreview | null, RmanError> {
    const { catalog, ctx, engine, policy } = cmdCtx;
    const snap = catalog.listAll();
    if (snap.ok === false) return snap;
    const sets = snap.value.sets;
    const existing = (keys: readonly number[]): number[] => keys.filter(key => sets.some(set => set.bsKey === key));
    const forSets = (keys: number[], emptyMessage: string, mode: { expired?: boolean } = {}): Result<DeletionPreview | null, RmanError> => {
      const withUncatalog = { ...mode, uncatalog: this.uncatalog };
      if (existing(keys).length === 0 || (this.mode === 'BY_BSKEY' && existing(keys).length !== keys.length)) return ok(null);
      const shown = engine.run(JobBuilder.deleteObsolete(keys, emptyMessage, { ...withUncatalog, preview: true }));
      if (shown.ok === false) return shown;
      return ok({ listing: [], proceed: () => engine.run(JobBuilder.deleteObsolete(keys, emptyMessage, { ...withUncatalog, silentListing: true })) });
    };
    switch (this.mode) {
      case 'EXPIRED': {
        const expired = catalog.listExpired();
        if (expired.ok === false) return expired;
        return forSets([...new Set(expired.value.map(piece => piece.bsKey))], NO_BACKUP, { expired: true });
      }
      case 'OBSOLETE': {
        const suffix = (args[0] ?? '').trim();
        const redundancy = suffix.match(/^REDUNDANCY\s+(\d+)$/i);
        const window = suffix.match(/^RECOVERY\s+WINDOW\s+OF\s+(\d+)\s+DAYS?$/i);
        const active: IRetentionPolicy = redundancy ? new RedundancyPolicy(parseInt(redundancy[1], 10)) : window ? new RecoveryWindowPolicy(parseInt(window[1], 10)) : policy;
        const { sets: obsolete, logs: obsoleteLogs } = findObsolescence(active, sets, ctx.getArchivedLogs?.() ?? [], rmanNowMs(ctx));
        if (obsolete.length + obsoleteLogs.length === 0) return ok(null);
        const keys = obsolete.map(set => set.bsKey);
        const logRecids = obsoleteLogs.map(log => log.recid ?? 0);
        const shown = engine.run(JobBuilder.deleteObsolete(keys, NO_OBSOLETE_BACKUP, {
          retention: true, policyDescription: active.describe().toLowerCase(), listing: obsoleteTableLines(obsolete, ctx, obsoleteLogs), preview: true, logRecids,
        }));
        if (shown.ok === false) return shown;
        return ok({ listing: [], proceed: () => engine.run(JobBuilder.deleteObsolete(keys, NO_OBSOLETE_BACKUP, { silentListing: true, logRecids })) });
      }
      case 'BY_TAG': {
        const tag = (args[0] ?? '').toUpperCase();
        if (!tag) return ok(null);
        return forSets(sets.filter(set => set.tag.label.toUpperCase() === tag).map(set => set.bsKey), NO_BACKUP);
      }
      case 'BY_BSKEY': {
        const keys = (args[0] ?? '').split(',').map(part => Number(part.trim()));
        if (keys.length === 0 || keys.some(key => !Number.isInteger(key))) return ok(null);
        return forSets(keys, NO_BACKUP);
      }
      case 'ALL':
        return forSets(sets.map(set => set.bsKey), NO_BACKUP);
      case 'COMPLETED': {
        const window = parseCompletedClause(args[0] ?? '', rmanNowMs(ctx), ctx.hostZoneName?.());
        if (window === null) return ok(null);
        return forSets(sets.filter(set => completedWithin(window, set.completionTime)).map(set => set.bsKey), NO_BACKUP);
      }
      case 'ARCHIVELOG': {
        const planned = this.archivelogPlan(args, cmdCtx);
        if (planned === null || planned.selected.length === 0) return ok(null);
        return ok({
          listing: [...planned.channel, ...planned.kept, ...planned.listing, ''],
          proceed: () => this.archivelogRun(args, cmdCtx, 'proceed'),
        });
      }
      case 'EXPIRED_ARCHIVELOG': {
        const planned = this.archivelogPlan(args, cmdCtx);
        if (planned === null || planned.selected.length === 0) return ok(null);
        return ok({
          listing: [...planned.channel, ...planned.listing, ''],
          proceed: () => this.archivelogRun(args, cmdCtx, 'proceed'),
        });
      }
      case 'COPY':
      case 'EXPIRED_COPY': {
        const refused = this.copyTargetFailure(args, cmdCtx);
        if (refused !== null) return err(refused);
        if (this.uncatalog) return ok(null);
        const planned = this.copyPlan(args, cmdCtx);
        if (planned === null || planned.copies.length + planned.logs.length === 0) return ok(null);
        return ok({ listing: [...planned.listing, ''], proceed: () => this.copyRun(args, cmdCtx, 'proceed') });
      }
    }
  }

  private copyPlan(args: string[], cmdCtx: RmanCommandContext) {
    const { catalog, ctx } = cmdCtx;
    const snap = catalog.listAll();
    if (snap.ok === false) return null;
    const specification = args[0] ?? '';
    const expiredOnly = this.mode === 'EXPIRED_COPY';
    const tag = /\bTAG '([^']+)'$/i.exec(specification)?.[1]?.toUpperCase();
    const fileNo = /\bOF DATAFILE (\d+)\b/i.exec(specification)?.[1];
    const tablespace = /\bOF TABLESPACE (\S+)/i.exec(specification)?.[1]?.toUpperCase();
    const controlfileOnly = /\bOF CONTROLFILE\b/i.test(specification);
    const everything = fileNo === undefined && tablespace === undefined && !controlfileOnly && !this.datafilesOnly;
    const wantsControlfile = everything || controlfileOnly;
    const expiredKeys = new Set(snap.value.pieces.filter(piece => piece.status === 'EXPIRED').map(piece => piece.bsKey));
    const chosen = this.datafilesOnly ? chosenDatafileCopies(specification || 'ALL', snap.value.sets, ctx) : null;
    const candidates = chosen !== null ? ('copies' in chosen ? chosen.copies : []) : controlfileOnly ? [] : selectDatafileCopies(snap.value.sets, ctx, { fileNo, tablespace, tag });
    const datafileCopies = candidates.filter(set => !expiredOnly || expiredKeys.has(set.bsKey));
    const controlfileCopies = wantsControlfile ? selectControlfileCopies(snap.value.sets, { tag }).filter(set => !expiredOnly || expiredKeys.has(set.bsKey)) : [];
    const asNamed = this.datafilesOnly && !/^(?:ALL|TAG|LIKE)\b/i.test(specification || 'ALL');
    const copies = asNamed ? datafileCopies : copiesInListingOrder([...datafileCopies, ...controlfileCopies]);
    const archived = everything && tag === undefined ? this.archivelogPlan([], cmdCtx, expiredOnly) : null;
    const logs = archived?.selected ?? [];
    const nothingArchived = tag === undefined ? logs.length === 0 : (cmdCtx.ctx.getArchivedLogs?.() ?? []).length === 0;
    const channel = automaticChannelOpening(cmdCtx.pool);
    const missing = [
      ...(!controlfileOnly && datafileCopies.length === 0 ? [NO_DATAFILE_COPY] : []),
      ...(wantsControlfile && controlfileCopies.length === 0 ? [NO_CONTROLFILE_COPY] : []),
      ...(everything && nothingArchived ? [NO_ARCHIVED_LOG] : []),
    ];
    const listing = [
      ...channel, ...missing,
      ...(datafileCopies.length > 0 ? [...(asNamed ? datafileCopyTable : datafileCopyLines)(datafileCopies, ctx, expiredKeys), ''] : []),
      ...(controlfileCopies.length > 0 ? [...controlfileCopyLines(controlfileCopies, ctx, expiredKeys), ''] : []),
      ...(archived?.kept ?? []),
      ...(logs.length > 0 ? archived?.listing ?? [] : []),
    ];
    return { copies, logs, channel, missing, listing, expiredOnly };
  }

  private copyRun(args: string[], cmdCtx: RmanCommandContext, stage: 'all' | 'proceed'): Result<string[], RmanError> {
    const { catalog, ctx } = cmdCtx;
    const plan = this.copyPlan(args, cmdCtx);
    if (plan === null) return ok([]);
    const { copies, logs, channel, missing, listing, expiredOnly } = plan;
    if (copies.length + logs.length === 0) return ok([...(this.uncatalog ? [] : channel), ...missing, '']);
    const deletedCopies = copies.map(set => {
      const piece = set.pieces[0];
      if (this.uncatalog) {
        if (catalog.deleteBackupSet(set.bsKey).ok) rememberUncataloged(catalog, set);
      }
      else dropBackupSet(ctx, catalog, set);
      const kind = set.type === 'CONTROLFILECOPY' ? 'control file copy' : 'datafile copy';
      return [`${this.uncatalog ? 'uncataloged' : 'deleted'} ${kind}`, `${kind} file name=${piece.path} RECID=${recidOf(piece)} STAMP=${oracleStamp(ctx, piece.completionTime)}`];
    });
    const deletedLogs = this.archivedLogDeletions(logs, cmdCtx, expiredOnly);
    const deleted = [...this.tallied([...deletedCopies, ...deletedLogs], cmdCtx, expiredOnly), ''];
    return ok(stage === 'proceed' || this.uncatalog ? deleted : [...listing, ...deleted]);
  }

  private tallied(objects: ReadonlyArray<ReadonlyArray<string>>, cmdCtx: RmanCommandContext, expiredOnly: boolean): string[] {
    const channels = this.uncatalog ? 1 : channelsInForce(cmdCtx.userChannels, cmdCtx.config?.snapshot()).length;
    return withChannelTallies(objects, channels, count => `${this.uncatalog ? 'Uncataloged' : 'Deleted'} ${count} ${expiredOnly ? 'EXPIRED ' : ''}objects`);
  }

  private archivedLogDeletions(selected: ReadonlyArray<{ path: string; recid?: number; nextTime?: number }>, cmdCtx: RmanCommandContext, expiredOnly: boolean): string[][] {
    const { ctx } = cmdCtx;
    return selected.map((log, index) => {
      if (!expiredOnly) ctx.vfs.deleteFile(log.path);
      ctx.recordArchivedLogDeleted?.(log.path);
      return ['deleted archived log', `archived log file name=${log.path} RECID=${log.recid ?? index + 1} STAMP=${archivedLogStamp(ctx, log)}`];
    });
  }

  private archivelogPlan(args: string[], cmdCtx: RmanCommandContext, onlyExpired = this.mode === 'EXPIRED_ARCHIVELOG') {
    const { catalog, ctx } = cmdCtx;
    const snap = catalog.listAll();
    if (snap.ok === false) return null;
    const expiredOnly = onlyExpired;
    const range = parseArchivedLogRange(args[0] ?? 'ALL');
    const candidates = selectArchivedLogs(
      (ctx.getArchivedLogs?.() ?? []).filter(log => !expiredOnly || log.expired === true), range, log => timesBackedUp(snap.value.sets, log), inCurrentIncarnation(ctx));
    const channel = automaticChannelOpening(cmdCtx.pool);
    const onDisk = expiredOnly || this.force ? candidates : candidates.filter(log => ctx.vfs.fileExists(log.path));
    const mismatched = expiredOnly || this.force ? [] : candidates.filter(log => !ctx.vfs.fileExists(log.path));
    const rule = expiredOnly || this.force ? null : archivedLogDeletionRule(cmdCtx.config?.snapshot());
    const selected = onDisk.filter(log => deletionPolicyAllows(rule, snap.value.sets, log));
    const kept = onDisk.filter(log => !selected.includes(log)).flatMap(log => archivedLogKeptLines(rule, log));
    const listing = selected.length > 0 ? archivedLogLines(selected, dbUniqueNameOf(ctx), ctx).slice(1, -1) : [];
    return { range, expiredOnly, candidates, channel, selected, kept, mismatched, listing };
  }

  private archivelogRun(args: string[], cmdCtx: RmanCommandContext, stage: 'all' | 'proceed'): Result<string[], RmanError> {
    const { catalog, ctx } = cmdCtx;
    const snap = catalog.listAll();
    if (snap.ok === false) return snap;
    const plan = this.archivelogPlan(args, cmdCtx);
    if (plan === null) return ok([]);
    const { range, expiredOnly, candidates, channel, selected, kept, mismatched, listing } = plan;
    if (candidates.length === 0) return ok([...channel, range.backedUpTimes === undefined || expiredOnly ? NO_ARCHIVED_LOG : '', '']);
    const deleted = selected.length === 0 ? [] : [...this.tallied(this.archivedLogDeletions(selected, cmdCtx, expiredOnly), cmdCtx, expiredOnly), ''];
    const warning = mismatched.length === 0 ? [] : [
      '',
      rmanMessage(RMAN_ERRORS.RMAN_06207, mismatched.length, 'DISK'), RMAN_ERRORS.RMAN_06208, RMAN_ERRORS.RMAN_06210,
      RMAN_ERRORS.RMAN_06211, RMAN_ERRORS.RMAN_06212, RMAN_ERRORS.RMAN_06213,
      ...mismatched.map(log => rmanMessage(RMAN_ERRORS.RMAN_06214, log.path)), '', '',
    ];
    return ok(stage === 'proceed' ? [...deleted, ...warning] : [...channel, ...kept, ...(expiredOnly ? [] : listing), ...deleted, ...warning]);
  }
}
