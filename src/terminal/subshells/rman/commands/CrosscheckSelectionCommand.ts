import { chosenBackups } from '../core/backupChoice';
import { chosenCopies } from '../core/copyChoice';
import { ok, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import type { BackupSet } from '../catalog/types';
import { JobBuilder } from '../job/JobBuilder';
import type { RmanJob } from '../job/types';
import { isCrosscheckable } from '../core/availabilityChange';
import { archivedLogTimeFailure, inCurrentIncarnation, parseArchivedLogRange, selectArchivedLogs, timesBackedUp } from '../core/archivedLogRange';
import { rmanNowMs } from '../core/pureUtils';
import { NO_ARCHIVED_LOG, NO_BACKUP, NO_CONTROLFILE_COPY, NO_DATAFILE_COPY } from '../core/datafileCopyListing';

export type CrosscheckSelection = 'BACKUP' | 'COPY' | 'ARCHIVELOG';

const NO_SET = '-1';
const keysOf = (sets: readonly BackupSet[]): string => (sets.length === 0 ? NO_SET : sets.map(set => set.bsKey).join(','));
const isAvailable = (log: { readonly unavailable?: boolean }): boolean => log.unavailable !== true;

export class CrosscheckSelectionCommand implements IRmanCommand<void> {
  readonly name = 'CROSSCHECK';
  constructor(private readonly selection: CrosscheckSelection) {}

  execute(args: string[], context: RmanCommandContext): Result<void, RmanError> {
    const snapshot = context.catalog.listAll();
    if (snapshot.ok === false) return snapshot;
    context.engine.run(this._job(args[0] ?? '', snapshot.value.sets, context));
    return ok(undefined);
  }

  private _job(target: string, recorded: readonly BackupSet[], { ctx }: RmanCommandContext): RmanJob {
    const refused = (lines: readonly string[]): RmanJob => JobBuilder.refused(JobBuilder.crosscheck('BACKUP'), lines.join('\n'));
    switch (this.selection) {
      case 'BACKUP': {
        const choice = chosenBackups(target, recorded, ctx, isCrosscheckable);
        if ('refusal' in choice) return refused(choice.refusal);
        if (choice.sets.length === 0) return JobBuilder.crosscheck('BACKUP', { emptyMessage: NO_BACKUP });
        return JobBuilder.crosscheck('BACKUP', { setKeys: keysOf(choice.sets), pieceKeys: choice.sets.flatMap(set => set.pieces).map(piece => piece.key.bpKey).join(',') });
      }
      case 'ARCHIVELOG': {
        const range = parseArchivedLogRange(target, rmanNowMs(ctx), ctx.hostZoneName?.());
        if (range.timeError !== undefined) return refused(archivedLogTimeFailure(range.timeError));
        const selected = selectArchivedLogs(ctx.getArchivedLogs?.()?.filter(isAvailable) ?? [], range, log => timesBackedUp(recorded, log), inCurrentIncarnation(ctx));
        return JobBuilder.crosscheck('ARCHIVELOG', selected.length === 0 ? { emptyMessage: range.backedUpTimes === undefined && range.onTape !== true ? NO_ARCHIVED_LOG : '' } : { logs: selected.map(log => log.path).join('\n') });
      }
      case 'COPY': {
        const choice = chosenCopies(target, recorded, ctx, { piece: isCrosscheckable, archivedLog: isAvailable });
        if ('refusal' in choice) return refused(choice.refusal);
        if (/^(?:DATAFILECOPY\b|COPY OF (?!CONTROLFILE))/i.test(target)) {
          return JobBuilder.crosscheck('DATAFILECOPY', choice.copies.length === 0 ? { emptyMessage: NO_DATAFILE_COPY } : { setKeys: keysOf(choice.copies) });
        }
        if (/^(?:CONTROLFILECOPY|COPY OF CONTROLFILE)\b/i.test(target)) {
          return JobBuilder.crosscheck('CONTROLFILECOPY', choice.copies.length === 0 ? { emptyMessage: NO_CONTROLFILE_COPY } : { setKeys: keysOf(choice.copies) });
        }
        const noLogKnown = !(ctx.getArchivedLogs?.() ?? []).some(isAvailable);
        return JobBuilder.crosscheck('COPY', {
          setKeys: keysOf(choice.copies),
          ...(choice.archivedLogs.length > 0 ? { logs: choice.archivedLogs.map(log => log.path).join('\n') } : noLogKnown || /^COPY$/i.test(target) ? {} : { withoutLogs: true }),
        });
      }
    }
  }
}
