import { datafileFailure, oracleFailure } from '../OracleFailure';
import { ORACLE_ERRORS, databaseFilePath, oracleError } from '../OracleConfig';
import type { OracleInstance } from '../OracleInstance';
import type { NumberedDatafile, OracleStorage } from '../OracleStorage';

const DATAFILE_DESIGNATOR = /^(?:\d+|'[^']*')$/;
const BOUND = /\sUNTIL\s+(CANCEL|TIME\s+'[^']+'|CHANGE\s+\d+|[^\s;]+)/i;
const KNOWN_BOUND = /^(?:CANCEL|TIME\s|CHANGE\s)/i;
const LEADING_OPTIONS = /^RECOVER\b\s*(?:AUTOMATIC\s*)?(?:FROM\s+'[^']*'\s*)?/i;
const TRAILING_OPTIONS = /\s+(?:UNTIL|USING\s+BACKUP\s+CONTROLFILE)\b.*$/i;

type RecoveryScope = 'DATABASE' | 'TABLESPACE' | 'DATAFILE';

interface RecoveryRequest {
  readonly scope: RecoveryScope;
  readonly names: readonly string[];
  readonly until: string;
}

const isOffline = ({ entry, tablespace }: NumberedDatafile): boolean => entry.offline === true || tablespace.status === 'OFFLINE';
const isDamaged = ({ entry }: NumberedDatafile): boolean => entry.needsRecovery === true;
const cancelled = (...causes: string[]): Error => oracleFailure([ORACLE_ERRORS.ORA_00283, ...causes].join('\n'));

export function parseMediaRecovery(statement: string): RecoveryRequest {
  const text = statement.trim().replace(/;\s*$/, '');
  const bound = BOUND.exec(text)?.[1];
  if (bound !== undefined && !KNOWN_BOUND.test(bound)) throw oracleFailure(ORACLE_ERRORS.ORA_00277, bound.toUpperCase());
  const until = bound === undefined ? '' : ` UNTIL ${bound.replace(/^CHANGE\b/i, 'SCN')}`;
  const [word = '', ...rest] = text.replace(LEADING_OPTIONS, '').replace(TRAILING_OPTIONS, '').split(/\s+/);
  const scope = word.toUpperCase();
  const names = rest.join(' ').split(',').map(name => name.trim()).filter(name => name !== '');
  if (scope === '' || scope === 'DATABASE') return { scope: 'DATABASE', names: [], until };
  if (scope === 'TABLESPACE') {
    if (names.length === 0) throw oracleFailure(ORACLE_ERRORS.ORA_00931);
    return { scope, names: names.map(name => name.toUpperCase()), until };
  }
  if (scope !== 'DATAFILE') throw oracleFailure(ORACLE_ERRORS.ORA_00905);
  if (names.length === 0 || !names.every(name => DATAFILE_DESIGNATOR.test(name))) throw oracleFailure(ORACLE_ERRORS.ORA_02236);
  return { scope, names, until };
}

export class MediaRecovery {
  constructor(private readonly storage: OracleStorage, private readonly instance: OracleInstance) {}

  rmanStatementFor(statement: string): string {
    const request = parseMediaRecovery(statement);
    const files = this.filesOf(request);
    if (this.instance.state === 'OPEN') this.requireRecoverable(files);
    const target = request.scope === 'DATABASE' ? '' : request.scope === 'TABLESPACE' ? ` ${request.names.join(', ')}` : ` ${files.map(({ fileNo }) => fileNo).join(', ')}`;
    return `RECOVER ${request.scope}${target}${request.until}`;
  }

  private filesOf({ scope, names }: RecoveryRequest): NumberedDatafile[] {
    const files = this.storage.numberedDatafiles();
    if (scope === 'DATABASE') return files;
    if (scope === 'DATAFILE') return names.map(designator => this.datafile(files, designator));
    return names.flatMap(name => {
      const members = files.filter(({ tablespace }) => tablespace.name === name);
      if (members.length === 0) throw oracleFailure(ORACLE_ERRORS.ORA_00959, name);
      return members;
    });
  }

  private datafile(files: readonly NumberedDatafile[], designator: string): NumberedDatafile {
    const path = designator.startsWith("'") ? databaseFilePath(designator.slice(1, -1)) : null;
    const file = files.find(({ fileNo, entry }) => (path === null ? fileNo === Number(designator) : entry.path === path));
    if (file === undefined) throw oracleFailure(ORACLE_ERRORS.ORA_01179, path ?? designator);
    return file;
  }

  private requireRecoverable(files: readonly NumberedDatafile[]): void {
    const inUse = files.find(file => !isOffline(file));
    if (inUse !== undefined) {
      const fileNo = String(inUse.fileNo);
      throw cancelled(oracleError(ORACLE_ERRORS.ORA_01124, fileNo), oracleError(ORACLE_ERRORS.ORA_01110, fileNo, inUse.entry.path));
    }
    if (!files.some(isDamaged)) throw cancelled(ORACLE_ERRORS.ORA_00264);
  }
}

export function managedRecoveryRequest(statement: string): 'START' | 'CANCEL' | null {
  const managed = /^\s*RECOVER\s+MANAGED\s+STANDBY\s+DATABASE\b(.*)$/i.exec(statement);
  if (managed === null) return null;
  return /\bCANCEL\b/i.test(managed[1]) ? 'CANCEL' : 'START';
}
