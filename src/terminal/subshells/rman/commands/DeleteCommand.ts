import { rememberUncataloged } from './CatalogCommand';
import { automaticChannelOpening } from '../core/channelAllocation';
import { dbUniqueNameOf } from '../core/databaseRole';
import { recidOf } from '../catalog/recovery/CatalogedRepository';
import { obsoleteTableLines } from '../core/obsoleteTable';
import { findObsolescence } from '../policy/archivedLogRetention';
import { ok, err, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import type { BackupSet } from '../catalog/types';
import type { ArchivedLogRecord } from '../integration/IRmanOracleContext';
import type { RmanJob } from '../job/types';
import { chosenBackups, type BackupChoice } from '../core/backupChoice';
import { ANY_COPY, chosenCopies, EXPIRED_COPY } from '../core/copyChoice';
import { chosenCopyLines } from '../core/chosenCopyLines';
import { NO_ARCHIVED_LOG, NO_BACKUP } from '../core/datafileCopyListing';
import { JobBuilder } from '../job/JobBuilder';
import { RedundancyPolicy } from '../policy/RedundancyPolicy';
import { RecoveryWindowPolicy } from '../policy/RecoveryWindowPolicy';
import type { IRetentionPolicy } from '../policy/IRetentionPolicy';
import { archivedLogStamp, formatFailureTime, oracleStamp, rmanNowMs, rmanWall } from '../core/pureUtils';
import { channelsInForce } from '../core/channelAllocation';
import { withChannelTallies } from '../core/channelTally';
import { dropBackupSet } from '../core/dropBackupSet';
import { inCurrentIncarnation, parseArchivedLogRange, selectArchivedLogs, timesBackedUp, type ArchivedLogRange } from '../core/archivedLogRange';
import { archivedLogLines } from '../core/backupSetReport';
import { RMAN_ERRORS, rmanFailure, rmanMessage, rmanStackAfter } from '../core/RmanMessages';
import { archivedLogDeletionRule, archivedLogKeptLines, deletionPolicyAllows } from '../policy/archivedLogDeletionPolicy';

const NO_OBSOLETE_BACKUP = 'no obsolete backups found';

export type DeleteMode = 'BACKUP' | 'EXPIRED_BACKUP' | 'OBSOLETE' | 'ARCHIVELOG' | 'EXPIRED_ARCHIVELOG' | 'COPY' | 'EXPIRED_COPY';

export interface DeletionPreview {
  readonly announcesChannels?: boolean;
  readonly listing: string[];
  readonly prompt?: string;
  readonly proceed: () => Result<string[] | void, RmanError>;
  readonly declined?: () => Result<string[] | void, RmanError>;
}

const namesPieces = (args: readonly string[]): boolean => /^BACKUPPIECE\b/i.test(args[0] ?? '');

export class DeleteCommand implements IRmanCommand<string[] | void> {
  readonly name = 'DELETE';
  constructor(private readonly mode: DeleteMode, private readonly uncatalog = false, private readonly force = false) {}

  execute(args: string[], cmdCtx: RmanCommandContext): Result<string[] | void, RmanError> {
    const { catalog, ctx, policy, engine } = cmdCtx;

    switch (this.mode) {
      case 'BACKUP':
      case 'EXPIRED_BACKUP':
        return this.backupRun(args, cmdCtx);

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

      case 'ARCHIVELOG':
      case 'EXPIRED_ARCHIVELOG':
        return this.archivelogRun(args, cmdCtx, 'all');

      case 'COPY':
      case 'EXPIRED_COPY': {
        return this.copyRun(args, cmdCtx, 'all');
      }
    }
  }

  private chosenBackupSets(args: string[], { catalog, ctx }: RmanCommandContext): Result<BackupChoice, RmanError> {
    const recorded = catalog.listAll();
    if (recorded.ok === false) return recorded;
    return ok(chosenBackups(args[0] ?? 'BACKUP', recorded.value.sets, ctx, piece => this.mode !== 'EXPIRED_BACKUP' || piece.status === 'EXPIRED'));
  }

  private backupDeletion(sets: readonly BackupSet[], mode: { preview?: boolean; silentListing?: boolean } = {}): RmanJob {
    return JobBuilder.deleteObsolete(sets.map(set => set.bsKey), NO_BACKUP, {
      ...mode, uncatalog: this.uncatalog, expired: this.mode === 'EXPIRED_BACKUP', pieceKeys: sets.flatMap(set => set.pieces).map(piece => piece.key.bpKey),
    });
  }

  private backupRun(args: string[], cmdCtx: RmanCommandContext): Result<string[] | void, RmanError> {
    const chosen = this.chosenBackupSets(args, cmdCtx);
    if (chosen.ok === false) return chosen;
    if ('refusal' in chosen.value) {
      if (this.uncatalog) return err(this.failure(cmdCtx, chosen.value.refusal));
      return cmdCtx.engine.run(JobBuilder.refused(this.backupDeletion([]), chosen.value.refusal.join('\n')));
    }
    return cmdCtx.engine.run(this.backupDeletion(chosen.value.sets, { silentListing: this.uncatalog && namesPieces(args) }));
  }

  private failure({ ctx, pool }: RmanCommandContext, lines: readonly string[]): RmanError {
    const verb = this.uncatalog ? 'uncatalog' : 'delete';
    return rmanStackAfter(this.uncatalog ? [] : automaticChannelOpening(pool), rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, verb, formatFailureTime(rmanWall(ctx))), ...lines);
  }

  preview(args: string[], cmdCtx: RmanCommandContext): Result<DeletionPreview | null, RmanError> {
    const { catalog, ctx, engine, policy } = cmdCtx;
    const snap = catalog.listAll();
    if (snap.ok === false) return snap;
    const sets = snap.value.sets;
    switch (this.mode) {
      case 'BACKUP':
      case 'EXPIRED_BACKUP': {
        const chosen = this.chosenBackupSets(args, cmdCtx);
        if (chosen.ok === false) return chosen;
        if ('refusal' in chosen.value || chosen.value.sets.length === 0 || (this.uncatalog && namesPieces(args))) return ok(null);
        const doomed = chosen.value.sets;
        const shown = engine.run(this.backupDeletion(doomed, { preview: true }));
        if (shown.ok === false) return shown;
        return ok({ listing: [], proceed: () => engine.run(this.backupDeletion(doomed, { silentListing: true })) });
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
      case 'ARCHIVELOG': {
        const planned = this.archivelogPlan(this.archivelogCandidates(args, cmdCtx).candidates, cmdCtx);
        if (planned.selected.length === 0) return ok(null);
        return ok({
          listing: [...planned.channel, ...planned.kept, ...planned.listing, ''],
          proceed: () => this.archivelogRun(args, cmdCtx, 'proceed'),
        });
      }
      case 'EXPIRED_ARCHIVELOG': {
        const planned = this.archivelogPlan(this.archivelogCandidates(args, cmdCtx).candidates, cmdCtx);
        if (planned.selected.length === 0) return ok(null);
        return ok({
          listing: [...planned.channel, ...planned.listing, ''],
          proceed: () => this.archivelogRun(args, cmdCtx, 'proceed'),
        });
      }
      case 'COPY':
      case 'EXPIRED_COPY': {
        if (this.uncatalog) return ok(null);
        const planned = this.copyPlan(args, cmdCtx);
        if (planned.ok === false) return planned;
        if (planned.value.copies.length + planned.value.logs.length === 0) return ok(null);
        return ok({ listing: [...planned.value.listing, ''], proceed: () => this.copyRun(args, cmdCtx, 'proceed') });
      }
    }
  }

  private copyPlan(args: string[], cmdCtx: RmanCommandContext) {
    const { catalog, ctx } = cmdCtx;
    const snap = catalog.listAll();
    if (snap.ok === false) return snap;
    const target = args[0] ?? 'COPY';
    const expiredOnly = this.mode === 'EXPIRED_COPY';
    const choice = chosenCopies(target, snap.value.sets, ctx, expiredOnly ? EXPIRED_COPY : ANY_COPY);
    if ('refusal' in choice) return err(this.failure(cmdCtx, choice.refusal));
    if (this.uncatalog && /^DATAFILECOPY\b/i.test(target) && choice.copies.length === 0) return err(this.failure(cmdCtx, [RMAN_ERRORS.RMAN_20230]));
    const archived = choice.archivedLogs.length > 0 ? this.archivelogPlan(choice.archivedLogs, cmdCtx, expiredOnly) : null;
    const logs = archived?.selected ?? [];
    const channel = automaticChannelOpening(cmdCtx.pool);
    const listing = [...channel, ...chosenCopyLines(choice, ctx), ...(archived?.kept ?? []), ...(logs.length > 0 ? archived?.listing ?? [] : [])];
    return ok({ copies: choice.copies, logs, channel, missing: choice.missing, listing, expiredOnly });
  }

  private copyRun(args: string[], cmdCtx: RmanCommandContext, stage: 'all' | 'proceed'): Result<string[], RmanError> {
    const { catalog, ctx } = cmdCtx;
    const plan = this.copyPlan(args, cmdCtx);
    if (plan.ok === false) return plan;
    const { copies, logs, channel, missing, listing, expiredOnly } = plan.value;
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

  private archivelogCandidates(args: string[], { catalog, ctx }: RmanCommandContext): { range: ArchivedLogRange; candidates: readonly ArchivedLogRecord[] } {
    const snap = catalog.listAll();
    const range = parseArchivedLogRange(args[0] ?? 'ALL');
    const known = (ctx.getArchivedLogs?.() ?? []).filter(log => this.mode !== 'EXPIRED_ARCHIVELOG' || log.expired === true);
    return { range, candidates: selectArchivedLogs(known, range, log => timesBackedUp(snap.ok ? snap.value.sets : [], log), inCurrentIncarnation(ctx)) };
  }

  private archivelogPlan(candidates: readonly ArchivedLogRecord[], cmdCtx: RmanCommandContext, expiredOnly = this.mode === 'EXPIRED_ARCHIVELOG') {
    const { catalog, ctx } = cmdCtx;
    const recorded = catalog.listAll();
    const sets = recorded.ok ? recorded.value.sets : [];
    const channel = automaticChannelOpening(cmdCtx.pool);
    const onDisk = expiredOnly || this.force ? candidates : candidates.filter(log => ctx.vfs.fileExists(log.path));
    const mismatched = expiredOnly || this.force ? [] : candidates.filter(log => !ctx.vfs.fileExists(log.path));
    const rule = expiredOnly || this.force ? null : archivedLogDeletionRule(cmdCtx.config?.snapshot());
    const selected = onDisk.filter(log => deletionPolicyAllows(rule, sets, log));
    const kept = onDisk.filter(log => !selected.includes(log)).flatMap(log => archivedLogKeptLines(rule, log));
    const listing = selected.length > 0 ? archivedLogLines(selected, dbUniqueNameOf(ctx), ctx).slice(1, -1) : [];
    return { expiredOnly, channel, selected, kept, mismatched, listing };
  }

  private archivelogRun(args: string[], cmdCtx: RmanCommandContext, stage: 'all' | 'proceed'): Result<string[], RmanError> {
    const { range, candidates } = this.archivelogCandidates(args, cmdCtx);
    const { expiredOnly, channel, selected, kept, mismatched, listing } = this.archivelogPlan(candidates, cmdCtx);
    if (candidates.length === 0) return ok([...channel, (range.backedUpTimes === undefined && range.onTape !== true) || expiredOnly ? NO_ARCHIVED_LOG : '', '']);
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
