import { oracleStampOfWall } from '@/database/oracle/time/RedoTimestamp';

export type ImageCopyKind = 'datafile' | 'controlfile';

export interface FormatSpecContext {
  readonly dbName:         string;
  readonly dbId:           number;
  readonly activationId:   number;
  readonly setNumber:      number;
  readonly pieceNumber:    number;
  readonly copyNumber:     number;
  readonly logSequence:    number;
  readonly logThread:      number;
  readonly at:             Date;
  /** `%f`/`%N` ne valent que pour une COPIE IMAGE, qui porte un seul fichier. */
  readonly fileNumber?:    number;
  readonly tablespace?:    string;
  readonly imageCopy?:     ImageCopyKind;
  readonly autobackupSequence?: number;
}

export const FORMAT_VARIABLES: readonly { readonly token: string; readonly description: string }[] = [
  { token: '%U', description: 'unique filename: %u_%p_%c for a backup piece, data_D-%d_I-%I_TS-%N_FNO-%f_%u for a datafile copy, cf_D-%d_id-%I_%u for a control file copy' },
  { token: '%u', description: '8-character unique name of the backup set' },
  { token: '%d', description: 'database name' },
  { token: '%n', description: 'database name padded to 8 characters' },
  { token: '%I', description: 'DBID of the database' },
  { token: '%T', description: 'date as YYYYMMDD' },
  { token: '%Y', description: 'year (YYYY)' },
  { token: '%M', description: 'month (MM)' },
  { token: '%D', description: 'day of the month (DD)' },
  { token: '%s', description: 'backup set number' },
  { token: '%p', description: 'backup piece number within the set' },
  { token: '%c', description: 'copy number of the piece' },
  { token: '%t', description: 'backup set time stamp' },
  { token: '%F', description: 'autobackup name: c-DBID-YYYYMMDD-QQ' },
  { token: '%e', description: 'archived log sequence number' },
  { token: '%h', description: 'archived log thread number' },
  { token: '%f', description: 'absolute datafile number (image copy)' },
  { token: '%N', description: 'tablespace name (image copy)' },
  { token: '%a', description: 'activation ID of the database' },
  { token: '%%', description: 'a literal percent sign' },
];

const pad = (n: number, width = 2): string => String(n).padStart(width, '0');

function compactDate(at: Date): string {
  return `${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}`;
}

const SHORT_NAME_STAMP_SPAN = 2 ** 30;
const SHORT_NAME_SET_SPAN = 1024;

function backupSetStamp(at: Date): number {
  return oracleStampOfWall(at.getFullYear(), at.getMonth(), at.getDate(), at.getHours(), at.getMinutes(), at.getSeconds());
}

function shortName(ctx: FormatSpecContext): string {
  const packed = (ctx.setNumber % SHORT_NAME_SET_SPAN) * SHORT_NAME_STAMP_SPAN + backupSetStamp(ctx.at) % SHORT_NAME_STAMP_SPAN;
  return packed.toString(32).padStart(8, '0');
}

function paddedDbName(dbName: string): string {
  return dbName.slice(0, 8).padEnd(8, 'x');
}

export function autobackupName(dbId: number, at: Date, sequence: number): string {
  return `c-${dbId}-${compactDate(at)}-${sequence.toString(16).padStart(2, '0')}`;
}

export function autobackupNamePattern(dbId: number, day?: Date): string {
  return `c-${dbId}-${day === undefined ? '\\d{8}' : compactDate(day)}-([0-9a-f]{2})`;
}

export function autobackupPathPattern(format: string, dbId: number, day?: Date): RegExp {
  const escaped = format.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%F/g, autobackupNamePattern(dbId, day));
  return new RegExp(`^${escaped}$`);
}

export function nextAutobackupSequence(format: string, dbId: number, day: Date, paths: Iterable<string>): number {
  const sameDay = autobackupPathPattern(format, dbId, day);
  let next = 0;
  for (const path of paths) {
    const sequence = sameDay.exec(path)?.[1];
    if (sequence !== undefined) next = Math.max(next, parseInt(sequence, 16) + 1);
  }
  return next;
}

function uniqueName(ctx: FormatSpecContext, u: string): string {
  if (ctx.imageCopy === 'datafile') return `data_D-${ctx.dbName}_I-${ctx.dbId}_TS-${ctx.tablespace}_FNO-${ctx.fileNumber}_${u}`;
  if (ctx.imageCopy === 'controlfile') return `cf_D-${ctx.dbName}_id-${ctx.dbId}_${u}`;
  return `${u}_${ctx.pieceNumber}_${ctx.copyNumber}`;
}

/**
 * Les specificateurs qu'un FORMAT peut porter, et ce qu'ils valent.
 *
 * `%%` est traite AVANT les autres : il ne designe pas une lettre, et le
 * balayage qui cherche `%<lettre>` le laissait passer tel quel — un
 * operateur qui voulait un `%` litteral en obtenait deux.
 */
export function resolveFormatSpec(format: string, ctx: FormatSpecContext): string {
  const u = shortName(ctx);
  const at = ctx.at;
  return format
    .split('%%')
    .map((morceau) => morceau.replace(/%[a-zA-Z]/g, (token) => {
      switch (token) {
        case '%a': return String(ctx.activationId);
        case '%c': return String(ctx.copyNumber);
        case '%d': return ctx.dbName;
        case '%D': return pad(at.getDate());
        case '%e': return String(ctx.logSequence);
        case '%f': return ctx.fileNumber === undefined ? token : String(ctx.fileNumber);
        case '%F': return autobackupName(ctx.dbId, at, ctx.autobackupSequence ?? 0);
        case '%h': return String(ctx.logThread);
        case '%I': return String(ctx.dbId);
        case '%M': return pad(at.getMonth() + 1);
        case '%N': return ctx.tablespace ?? token;
        case '%n': return paddedDbName(ctx.dbName);
        case '%p': return String(ctx.pieceNumber);
        case '%s': return String(ctx.setNumber);
        case '%t': return String(backupSetStamp(at));
        case '%T': return compactDate(at);
        case '%u': return u;
        case '%U': return uniqueName(ctx, u);
        case '%Y': return String(at.getFullYear());
        default:   return token;
      }
    }))
    .join('%');
}
