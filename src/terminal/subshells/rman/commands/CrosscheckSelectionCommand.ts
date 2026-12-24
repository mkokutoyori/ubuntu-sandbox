import { chosenDatafileCopies } from '../core/datafileCopySpecification';
import { automaticChannelOpening } from '../core/channelAllocation';
import { ok, err, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import { JobBuilder } from '../job/JobBuilder';
import { RMAN_ERRORS, rmanMessage, rmanStackAfter } from '../core/RmanMessages';
import { formatFailureTime, rmanWall } from '../core/pureUtils';
import { unknownCopyTargetFailure } from '../core/unknownTarget';
import { crosscheckableSets, isCrosscheckable } from '../core/availabilityChange';
import { selectBackupSetsByFilter } from '../core/backupSelection';
import { archivedLogTimeFailure, inCurrentIncarnation, parseArchivedLogRange, selectArchivedLogs, timesBackedUp } from '../core/archivedLogRange';
import { rmanNowMs } from '../core/pureUtils';
import { completedWithin, parseCompletedClause } from '../core/completedTime';
import { NO_ARCHIVED_LOG, NO_BACKUP, NO_CONTROLFILE_COPY, NO_DATAFILE_COPY, selectDatafileCopies } from '../core/datafileCopyListing';
import { ORACLE_CONFIG } from '@/database/oracle/OracleConfig';


export type CrosscheckSelection = 'FILTER' | 'BACKUPSET' | 'BACKUPPIECE' | 'ARCHIVELOG' | 'COPY' | 'DATAFILECOPY' | 'CONTROLFILE_COPY' | 'CONTROLFILECOPY_TAG' | 'CONTROLFILECOPY_NAME' | 'COPY_TAG' | 'COPY_COMPLETED' | 'COPY_SPFILE';

export class CrosscheckSelectionCommand implements IRmanCommand<void> {
  readonly name = 'CROSSCHECK';
  constructor(private readonly selection: CrosscheckSelection) {}

  execute(args: string[], { engine, catalog, ctx, pool }: RmanCommandContext): Result<void, RmanError> {
    const specification = args[0] ?? '';
    const snapshot = catalog.listAll();
    if (snapshot.ok === false) return snapshot;
    const sets = crosscheckableSets(snapshot.value.sets);
    const backups = sets.filter(set => set.type !== 'DATAFILECOPY' && set.type !== 'CONTROLFILECOPY');
    const failure = (...lines: string[]): Result<void, RmanError> =>
      err(rmanStackAfter(automaticChannelOpening(pool), rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'crosscheck', formatFailureTime(rmanWall(ctx))), ...lines));
    switch (this.selection) {
      case 'FILTER': {
        const selected = selectBackupSetsByFilter(specification, backups, ctx);
        const fileNos = /\bOF DATAFILE (\d+)\b/i.exec(specification)?.[1];
        const tablespaces = /\bOF TABLESPACE (\S+)/i.exec(specification)?.[1];
        return engine.run(JobBuilder.crosscheck('BACKUP', { fileNos, tablespaces, ...(selected.length === 0 ? { emptyMessage: NO_BACKUP } : { setKeys: selected.map(set => set.bsKey).join(',') }) }));
      }
      case 'BACKUPSET': {
        const wanted = specification.split(',').map(key => Number(key.trim()));
        const emptied = wanted.find(key => snapshot.value.sets.some(set => set.bsKey === key) && !backups.some(set => set.bsKey === key));
        if (emptied !== undefined) return failure(rmanMessage(RMAN_ERRORS.RMAN_06160, emptied));
        if (wanted.some(key => !backups.some(set => set.bsKey === key))) return failure(RMAN_ERRORS.RMAN_20215, RMAN_ERRORS.RMAN_06159);
        return engine.run(JobBuilder.crosscheck('BACKUP', { setKeys: wanted.join(',') }));
      }
      case 'BACKUPPIECE': {
        const piece = snapshot.value.pieces.find(candidate => isCrosscheckable(candidate) && candidate.path === specification && backups.some(set => set.bsKey === candidate.bsKey));
        if (piece === undefined) return failure(RMAN_ERRORS.RMAN_20260, RMAN_ERRORS.RMAN_06092);
        return engine.run(JobBuilder.crosscheck('BACKUP', { pieceKeys: String(piece.key.bpKey) }));
      }
      case 'ARCHIVELOG': {
        const range = parseArchivedLogRange(specification, rmanNowMs(ctx), ctx.hostZoneName?.());
        if (range.timeError !== undefined) return failure(...archivedLogTimeFailure(range.timeError));
        const selected = selectArchivedLogs(ctx.getArchivedLogs?.()?.filter(log => log.unavailable !== true) ?? [], range, log => timesBackedUp(snapshot.value.sets, log), inCurrentIncarnation(ctx));
        return engine.run(JobBuilder.crosscheck('ARCHIVELOG', selected.length === 0 ? { emptyMessage: NO_ARCHIVED_LOG } : { logs: selected.map(log => log.path).join('\n') }));
      }
      case 'DATAFILECOPY': {
        const choice = chosenDatafileCopies(specification, sets, ctx);
        if ('refusal' in choice) return failure(...choice.refusal);
        return engine.run(JobBuilder.crosscheck('DATAFILECOPY', choice.copies.length === 0 ? { emptyMessage: NO_DATAFILE_COPY } : { setKeys: choice.copies.map(set => set.bsKey).join(',') }));
      }
      case 'COPY_SPFILE':
        return failure(RMAN_ERRORS.RMAN_06535);
      case 'COPY_COMPLETED': {
        const window = parseCompletedClause(specification, rmanNowMs(ctx), ctx.hostZoneName?.());
        const within = sets.filter(set => (set.type === 'DATAFILECOPY' || set.type === 'CONTROLFILECOPY') && (window === null || completedWithin(window, set.completionTime)));
        return engine.run(JobBuilder.crosscheck('COPY', { setKeys: within.length === 0 ? '-1' : within.map(set => set.bsKey).join(',') }));
      }
      case 'CONTROLFILE_COPY': {
        const tag = args.find(arg => !/^COMPLETED\b/i.test(arg));
        const window = parseCompletedClause(args.find(arg => /^COMPLETED\b/i.test(arg)) ?? '', rmanNowMs(ctx), ctx.hostZoneName?.());
        const copies = sets.filter(set => set.type === 'CONTROLFILECOPY' && (tag === undefined || set.tag.label.toUpperCase() === tag.toUpperCase()) && (window === null || completedWithin(window, set.completionTime)));
        return engine.run(JobBuilder.crosscheck('CONTROLFILECOPY', copies.length === 0 ? { emptyMessage: NO_CONTROLFILE_COPY } : { setKeys: copies.map(set => set.bsKey).join(',') }));
      }
      case 'CONTROLFILECOPY_TAG': {
        const copies = sets.filter(set => set.type === 'CONTROLFILECOPY' && set.tag.label.toUpperCase() === specification.toUpperCase());
        if (copies.length === 0) return failure(RMAN_ERRORS.RMAN_20220);
        return engine.run(JobBuilder.crosscheck('CONTROLFILECOPY', { setKeys: copies.map(set => set.bsKey).join(',') }));
      }
      case 'CONTROLFILECOPY_NAME': {
        const path = specification.startsWith('/') ? specification : `${ORACLE_CONFIG.HOME}/dbs/${specification}`;
        const copies = sets.filter(set => set.type === 'CONTROLFILECOPY' && set.pieces[0]?.path === path);
        if (copies.length === 0) return failure(RMAN_ERRORS.RMAN_20220, rmanMessage(RMAN_ERRORS.RMAN_06090, path));
        return engine.run(JobBuilder.crosscheck('CONTROLFILECOPY', { setKeys: copies.map(set => set.bsKey).join(',') }));
      }
      case 'COPY_TAG': {
        const tagged = sets.filter(set => (set.type === 'DATAFILECOPY' || set.type === 'CONTROLFILECOPY') && set.tag.label.toUpperCase() === specification.toUpperCase());
        return engine.run(JobBuilder.crosscheck('COPY', { setKeys: tagged.length === 0 ? '-1' : tagged.map(set => set.bsKey).join(','), withoutLogs: true }));
      }
      case 'COPY': {
        const unknown = unknownCopyTargetFailure(specification, ctx.getDatafiles(), 'crosscheck', formatFailureTime(rmanWall(ctx)), () => automaticChannelOpening(pool));
        if (unknown !== null) return err(unknown);
        const fileNo = /\bOF DATAFILE (\d+)\b/i.exec(specification)?.[1];
        const tablespace = /\bOF TABLESPACE (\S+)/i.exec(specification)?.[1]?.toUpperCase();
        const copies = selectDatafileCopies(sets, ctx, { fileNo, tablespace });
        return engine.run(JobBuilder.crosscheck('DATAFILECOPY', copies.length === 0 ? { emptyMessage: NO_DATAFILE_COPY } : { setKeys: copies.map(set => set.bsKey).join(',') }));
      }
    }
  }
}
