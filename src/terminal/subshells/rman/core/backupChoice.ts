import type { BackupPiece, BackupSet } from '../catalog/types';
import type { IRmanOracleContext } from '../integration/IRmanOracleContext';
import { backsUp, tablespaceNamesOf } from '../commands/ListBackupCommand';
import { copyCountOf, restrictedTo } from './backupSetCopies';
import { completedWithin, parseCompletedClause } from './completedTime';
import { rmanNowMs, unquoted } from './pureUtils';
import { RMAN_ERRORS, rmanMessage } from './RmanMessages';
import { unknownTargetLines } from './unknownTarget';

const QUOTED = `(?:'[^']*'|"[^"]*")`;
export const TABLESPACE_NAME = '[A-Za-z_\\uE000-\\uEFFF][\\w$#\\uE000-\\uEFFF]*';
const NUMBERS = '\\d+(?:\\s*,\\s*\\d+)*';
const PIECE = `(?:\\d+|${QUOTED})`;
const BOUNDS = `(?:(?:BEFORE|AFTER) ${QUOTED}|BETWEEN ${QUOTED} AND ${QUOTED})`;

const DEVICE = 'DEVICE TYPE (?:DISK|SBT)';

export const MAINTENANCE_FILTERS = `(?: (?:TAG ${QUOTED}|LIKE ${QUOTED}|COMPLETED ${BOUNDS}|${DEVICE}|BACKED UP \\d+ TIMES TO (?:DEVICE TYPE )?(?:DISK|SBT)))*`;
export const BACKUP_SCOPE = `OF (?:DATABASE|DATAFILE ${NUMBERS}|TABLESPACE ${TABLESPACE_NAME}(?:\\s*,\\s*${TABLESPACE_NAME})*|ARCHIVELOG ALL|CONTROLFILE|SPFILE)`;
export const BACKUP_TARGET = `BACKUP(?:SET)?(?: ${BACKUP_SCOPE})?${MAINTENANCE_FILTERS}|BACKUPSET ${NUMBERS}(?: ${DEVICE})?|BACKUPPIECE (?:TAG ${QUOTED}|${PIECE}(?:\\s*,\\s*${PIECE})*)(?: ${DEVICE})?`;

export const onTape = (target: string): boolean => /\sDEVICE TYPE SBT\b/i.test(outsideQuotes(target));

export function outsideQuotes(target: string): string {
  return target.replace(/'[^']*'|"[^"]*"/g, "''");
}

function backedUpFilter(target: string): (set: BackupSet) => boolean {
  const clause = /\sBACKED UP (\d+) TIMES TO (?:DEVICE TYPE )?(DISK|SBT)\b/i.exec(outsideQuotes(target));
  if (clause === null) return () => true;
  return set => set.pieces.some(piece => piece.deviceType === clause[2].toUpperCase()) && copyCountOf(set) >= Number(clause[1]);
}

export type BackupChoice =
  | { readonly sets: readonly BackupSet[] }
  | { readonly refusal: readonly string[] };

export const isBackupSet = (set: Pick<BackupSet, 'type'>): boolean => set.type !== 'DATAFILECOPY' && set.type !== 'CONTROLFILECOPY';

function narrowed(sets: readonly BackupSet[], wanted: (piece: BackupPiece) => boolean): BackupSet[] {
  return sets.flatMap(set => {
    const pieces = set.pieces.filter(wanted);
    return pieces.length === 0 ? [] : [restrictedTo(set, pieces)];
  });
}

function chosenPieces(specification: string, eligible: readonly BackupSet[]): BackupChoice {
  const tag = /^TAG\s+(.+)$/i.exec(specification)?.[1];
  if (tag !== undefined) {
    const label = unquoted(tag).toUpperCase();
    const sets = narrowed(eligible, piece => piece.tag.label.toUpperCase() === label);
    return sets.length === 0 ? { refusal: [rmanMessage(RMAN_ERRORS.RMAN_06168, label)] } : { sets: sets.flatMap(set => set.pieces.map(piece => restrictedTo(set, [piece]))).reverse() };
  }
  const sets: BackupSet[] = [];
  for (const item of specification.match(/\d+|'[^']*'|"[^"]*"/g) ?? []) {
    const found = narrowed(eligible, piece => (/^\d+$/.test(item) ? piece.key.bpKey === Number(item) : piece.path === unquoted(item)));
    if (found.length === 0) return { refusal: [RMAN_ERRORS.RMAN_20260, RMAN_ERRORS.RMAN_06092] };
    sets.push(...found);
  }
  return { sets };
}

export function chosenBackups(target: string, recorded: readonly BackupSet[], ctx: IRmanOracleContext, isEligible: (piece: BackupPiece) => boolean = () => true): BackupChoice {
  const backups = recorded.filter(isBackupSet);
  const eligible = onTape(target) ? [] : narrowed(backups, isEligible);
  const pieces = /^BACKUPPIECE\s+(.+)$/i.exec(target)?.[1].replace(/ DEVICE TYPE \w+$/i, '');
  if (pieces !== undefined) return chosenPieces(pieces, eligible);

  const keys = /^BACKUPSET\s+(\d[\d\s,]*)(?:DEVICE TYPE \w+)?$/i.exec(target)?.[1];
  if (keys !== undefined) {
    const sets: BackupSet[] = [];
    for (const key of keys.split(',').map(Number)) {
      if (!backups.some(set => set.bsKey === key)) return { refusal: [RMAN_ERRORS.RMAN_20215, RMAN_ERRORS.RMAN_06159] };
      const found = eligible.find(set => set.bsKey === key);
      if (found === undefined) return { refusal: [rmanMessage(RMAN_ERRORS.RMAN_06160, key)] };
      sets.push(found);
    }
    return { sets };
  }

  if (/\sLIKE\s/i.test(target)) return { refusal: [RMAN_ERRORS.RMAN_06143] };
  const scope = new RegExp(`\\s(${BACKUP_SCOPE})`, 'i').exec(target)?.[1].replace(/^OF\s+/i, '');
  const tablespaces = tablespaceNamesOf(scope ?? '');
  const unknown = unknownTargetLines(ctx.getDatafiles(), { fileNo: /^DATAFILE\s+(.+)$/i.exec(scope ?? '')?.[1], tablespace: tablespaces.join(',') });
  if (unknown !== null) return { refusal: unknown };
  const tablespaceFiles = new Set(ctx.getDatafiles().filter(file => tablespaces.includes(file.tablespace.toUpperCase())).map(file => file.fileNo));
  const tag = new RegExp(`\\sTAG (${QUOTED})`, 'i').exec(target)?.[1];
  const label = tag === undefined ? undefined : unquoted(tag).toUpperCase();
  const window = completedWindowOf(target, ctx);
  const isBackedUp = backedUpFilter(target);
  return {
    sets: eligible.filter(set =>
      (label === undefined || set.tag.label.toUpperCase() === label)
      && isBackedUp(set)
      && (scope === undefined || backsUp(set, scope.toUpperCase(), tablespaceFiles))
      && (window === null || completedWithin(window, set.completionTime))),
  };
}

export function completedWindowOf(target: string, ctx: IRmanOracleContext): ReturnType<typeof parseCompletedClause> {
  const clause = new RegExp(`\\b(COMPLETED ${BOUNDS})`, 'i').exec(target)?.[1];
  return clause === undefined ? null : parseCompletedClause(clause, rmanNowMs(ctx), ctx.hostZoneName?.());
}
