import type { BackupSet } from '../catalog/types';
import type { IRmanOracleContext } from '../integration/IRmanOracleContext';
import { completedWithin, parseCompletedClause } from './completedTime';
import { rmanNowMs } from './pureUtils';
import { backsUp } from '../commands/ListBackupCommand';

export function selectBackupSetsByFilter(specification: string, sets: ReadonlyArray<BackupSet>, ctx: IRmanOracleContext): BackupSet[] {
  const tag = /\bTAG '([^']+)'/i.exec(specification)?.[1]?.toUpperCase();
  const of = /\bOF (DATABASE|TABLESPACE \S+|DATAFILE \d+|ARCHIVELOG ALL|CONTROLFILE)/i.exec(specification)?.[1];
  const completed = /\bCOMPLETED (?:BEFORE|AFTER|BETWEEN) .+$/i.exec(specification)?.[0];
  const window = completed === undefined ? null : parseCompletedClause(completed, rmanNowMs(ctx), ctx.hostZoneName?.());
  const tablespaceFiles = new Set(ctx.getDatafiles().filter(file => of !== undefined && file.tablespace.toUpperCase() === of.replace(/^TABLESPACE\s+/i, '').toUpperCase()).map(file => file.fileNo));
  return sets.filter(set =>
    (tag === undefined || set.tag.label.toUpperCase() === tag)
    && (of === undefined || backsUp(set, of.toUpperCase(), tablespaceFiles))
    && (window === null || completedWithin(window, set.completionTime)));
}
