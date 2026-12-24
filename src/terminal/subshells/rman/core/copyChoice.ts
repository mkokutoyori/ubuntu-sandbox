import { ORACLE_CONFIG } from '@/database/oracle/OracleConfig';
import { likeRegExp } from '@/database/oracle/functions/likePattern';
import type { BackupPiece, BackupSet } from '../catalog/types';
import type { ArchivedLogRecord, IRmanOracleContext } from '../integration/IRmanOracleContext';
import { tablespaceNamesOf } from '../commands/ListBackupCommand';
import { selectArchivedLogs } from './archivedLogRange';
import { completedWindowOf, MAINTENANCE_FILTERS, onTape, outsideQuotes, TABLESPACE_NAME } from './backupChoice';
import { completedWithin } from './completedTime';
import { copiesInListingOrder, NO_ARCHIVED_LOG, NO_CONTROLFILE_COPY, NO_DATAFILE_COPY } from './datafileCopyListing';
import { chosenDatafileCopies } from './datafileCopySpecification';
import { unquoted } from './pureUtils';
import { RMAN_ERRORS, rmanMessage } from './RmanMessages';
import { unknownTargetLines } from './unknownTarget';

const QUOTED = `(?:'[^']*'|"[^"]*")`;
const ITEMS = `(?:\\d+|${QUOTED})(?:\\s*,\\s*(?:\\d+|${QUOTED}))*`;
const COPY_SCOPE = `OF (?:DATABASE|DATAFILE \\d+(?:\\s*,\\s*\\d+)*|TABLESPACE ${TABLESPACE_NAME}(?:\\s*,\\s*${TABLESPACE_NAME})*|CONTROLFILE|SPFILE)`;

export const COPY_TARGET = `COPY(?: ${COPY_SCOPE})?${MAINTENANCE_FILTERS}|DATAFILECOPY (?:ALL|(?:LIKE|TAG) ${QUOTED}|${ITEMS})(?: DEVICE TYPE (?:DISK|SBT))?|CONTROLFILECOPY (?:TAG ${QUOTED}|${ITEMS})(?: DEVICE TYPE (?:DISK|SBT))?`;

export interface ChosenCopies {
  readonly datafileCopies: readonly BackupSet[];
  readonly controlfileCopies: readonly BackupSet[];
  readonly copies: readonly BackupSet[];
  readonly archivedLogs: readonly ArchivedLogRecord[];
  readonly missing: readonly string[];
  readonly inTypedOrder: boolean;
}

export type CopyChoice = ChosenCopies | { readonly refusal: readonly string[] };

export interface CopyEligibility {
  readonly piece: (piece: BackupPiece) => boolean;
  readonly archivedLog: (log: ArchivedLogRecord) => boolean;
}

export const ANY_COPY: CopyEligibility = { piece: () => true, archivedLog: () => true };
export const EXPIRED_COPY: CopyEligibility = { piece: piece => piece.status === 'EXPIRED', archivedLog: log => log.expired === true };

function only(datafileCopies: readonly BackupSet[], controlfileCopies: readonly BackupSet[], missing: readonly string[], inTypedOrder = false): ChosenCopies {
  const copies = inTypedOrder ? [...datafileCopies, ...controlfileCopies] : copiesInListingOrder([...datafileCopies, ...controlfileCopies]);
  return { datafileCopies, controlfileCopies, copies, archivedLogs: [], missing, inTypedOrder };
}

function chosenControlfileCopies(specification: string, eligible: readonly BackupSet[]): CopyChoice {
  const all = eligible.filter(set => set.type === 'CONTROLFILECOPY');
  const tag = /^TAG\s+(.+)$/i.exec(specification)?.[1];
  if (tag !== undefined) {
    const tagged = all.filter(set => set.tag.label.toUpperCase() === unquoted(tag).toUpperCase());
    return tagged.length === 0 ? { refusal: [RMAN_ERRORS.RMAN_20220] } : only([], tagged, []);
  }
  const copies: BackupSet[] = [];
  for (const item of specification.match(/\d+|'[^']*'|"[^"]*"/g) ?? []) {
    const name = /^\d+$/.test(item) ? null : unquoted(item);
    const path = name === null || name.startsWith('/') ? name : `${ORACLE_CONFIG.HOME}/dbs/${name}`;
    const found = all.filter(set => (path === null ? set.bsKey === Number(item) : set.pieces[0]?.path === path));
    if (found.length === 0) return { refusal: [RMAN_ERRORS.RMAN_20220, ...(path === null ? [] : [rmanMessage(RMAN_ERRORS.RMAN_06090, path)])] };
    copies.push(...found.filter(set => !copies.includes(set)));
  }
  return only([], copies, [], true);
}

export function chosenCopies(typed: string, recorded: readonly BackupSet[], ctx: IRmanOracleContext, eligibility: CopyEligibility = ANY_COPY): CopyChoice {
  if (/\sBACKED UP \d+ TIMES\b/i.test(outsideQuotes(typed))) return { refusal: [RMAN_ERRORS.RMAN_06536] };
  const target = typed.replace(/ DEVICE TYPE (?:DISK|SBT)(?=\s|$)/i, '');
  const eligible = recorded.filter(set => set.pieces.some(eligibility.piece));
  const controlfile = /^CONTROLFILECOPY\s+(.+)$/i.exec(target)?.[1];
  if (controlfile !== undefined) return chosenControlfileCopies(controlfile, eligible);
  const datafile = /^DATAFILECOPY\s+(.+)$/i.exec(target)?.[1];
  if (datafile !== undefined) {
    const choice = chosenDatafileCopies(datafile, eligible, ctx);
    return 'refusal' in choice ? choice : only(choice.copies, [], choice.copies.length === 0 ? [NO_DATAFILE_COPY] : [], !/^(?:ALL|TAG|LIKE)\b/i.test(datafile));
  }

  const scope = new RegExp(`\\s(${COPY_SCOPE})`, 'i').exec(target)?.[1].replace(/^OF\s+/i, '').toUpperCase();
  if (scope === 'SPFILE') return { refusal: [RMAN_ERRORS.RMAN_06535] };
  const files = /^DATAFILE\s+(.+)$/.exec(scope ?? '')?.[1];
  const tablespaces = tablespaceNamesOf(scope ?? '');
  const unknown = unknownTargetLines(ctx.getDatafiles(), { fileNo: files, tablespace: tablespaces.join(',') });
  if (unknown !== null) return { refusal: unknown };

  const wantedFiles = files !== undefined
    ? new Set(files.split(',').map(Number))
    : tablespaces.length > 0 ? new Set(ctx.getDatafiles().filter(file => tablespaces.includes(file.tablespace.toUpperCase())).map(file => file.fileNo)) : undefined;
  const tag = new RegExp(`\\sTAG (${QUOTED})`, 'i').exec(target)?.[1];
  const label = tag === undefined ? undefined : unquoted(tag).toUpperCase();
  const like = new RegExp(`\\sLIKE (${QUOTED})`, 'i').exec(target)?.[1];
  const pattern = like === undefined ? null : likeRegExp(unquoted(like));
  const window = completedWindowOf(target, ctx);
  const kept = eligible.filter(set =>
    (label === undefined || set.tag.label.toUpperCase() === label)
    && (pattern === null || set.pieces.some(piece => pattern.test(piece.path)))
    && (window === null || completedWithin(window, set.completionTime)));

  const datafileCopies = scope === 'CONTROLFILE' ? [] : kept.filter(set => set.type === 'DATAFILECOPY' && (wantedFiles === undefined || set.datafiles.some(entry => wantedFiles.has(entry.fileNo))));
  const wantsControlfile = scope === undefined || scope === 'CONTROLFILE';
  const controlfileCopies = wantsControlfile ? kept.filter(set => set.type === 'CONTROLFILECOPY') : [];
  const knownLogs = scope === undefined ? (ctx.getArchivedLogs?.() ?? []).filter(eligibility.archivedLog) : [];
  const archivedLogs = label !== undefined || onTape(typed) ? [] : selectArchivedLogs(knownLogs, {
    ...(like === undefined ? {} : { like: unquoted(like) }), ...(window === null ? {} : { completed: window }),
  });
  return {
    ...only(datafileCopies, controlfileCopies, [
      ...(scope !== 'CONTROLFILE' && datafileCopies.length === 0 ? [NO_DATAFILE_COPY] : []),
      ...(wantsControlfile && controlfileCopies.length === 0 ? [NO_CONTROLFILE_COPY] : []),
      ...(scope === undefined && knownLogs.length === 0 ? [NO_ARCHIVED_LOG] : []),
    ]),
    archivedLogs,
  };
}
