import { readArchiveDestinations } from '../dataguard/ArchiveDestination';
import { parameterDefinition } from '../parameterDefinitions';
import { omfArchivedLogPath } from './OracleManagedFiles';

export interface ArchivedLogIdentity {
  readonly thread: number;
  readonly sequence: number;
  readonly resetlogsId: number;
  readonly activationId: number;
  readonly dbId: number;
}

export type LocalArchiveDestination =
  | { readonly kind: 'directory'; readonly directory: string }
  | { readonly kind: 'recovery-area'; readonly recoveryArea: string }
  | { readonly kind: 'default'; readonly prefix: string };

export type ArchivingRole = 'PRIMARY_ROLE' | 'STANDBY_ROLE';

const RECOVERY_AREA_KEYWORD = 'USE_DB_RECOVERY_FILE_DEST';

export function defaultLogArchiveFormat(): string {
  return parameterDefinition('log_archive_format')?.defaultValue ?? '';
}

export function logArchiveFormatIsUnique(format: string): boolean {
  return /%[sS]/.test(format) && /%[tT]/.test(format) && format.includes('%r');
}

export function localArchiveDestination(
  params: ReadonlyMap<string, string>,
  oracleHome: string,
  role: ArchivingRole = 'PRIMARY_ROLE',
): LocalArchiveDestination {
  const recoveryArea = (params.get('db_recovery_file_dest') ?? '').trim();
  const local = readArchiveDestinations(params).find((destination) =>
    destination.kind === 'LOCATION' && destination.state === 'ENABLE'
    && (destination.validRole === 'ALL_ROLES' || destination.validRole === role));
  if (local !== undefined && local.target.toUpperCase() !== RECOVERY_AREA_KEYWORD) {
    return { kind: 'directory', directory: local.target };
  }
  const legacy = (params.get('log_archive_dest') ?? '').trim();
  if (local === undefined && legacy.length > 0) return { kind: 'directory', directory: legacy };
  if (recoveryArea.length > 0) return { kind: 'recovery-area', recoveryArea };
  return { kind: 'default', prefix: `${oracleHome}/dbs/arch` };
}

export function archiveLogListDestination(destination: LocalArchiveDestination): string {
  switch (destination.kind) {
    case 'directory': return destination.directory;
    case 'recovery-area': return RECOVERY_AREA_KEYWORD;
    case 'default': return destination.prefix;
  }
}

const hex = (value: number): string => (value >>> 0).toString(16);

export function expandLogArchiveFormat(format: string, identity: ArchivedLogIdentity): string {
  return format.replace(/%[sStTrad]/g, (token) => {
    switch (token) {
      case '%s': return String(identity.sequence);
      case '%S': return String(identity.sequence).padStart(10, '0');
      case '%t': return String(identity.thread);
      case '%T': return String(identity.thread).padStart(4, '0');
      case '%r': return String(identity.resetlogsId);
      case '%a': return hex(identity.activationId);
      default: return hex(identity.dbId);
    }
  });
}

export interface ArchivedLogPlacement {
  readonly oracleHome: string;
  readonly dbUniqueName: string;
  readonly at: Date;
  readonly role?: ArchivingRole;
  readonly unique?: string;
}

export function archivedLogPath(
  params: ReadonlyMap<string, string>,
  identity: ArchivedLogIdentity,
  placement: ArchivedLogPlacement,
): string {
  const destination = localArchiveDestination(params, placement.oracleHome, placement.role);
  const format = params.get('log_archive_format') || defaultLogArchiveFormat();
  switch (destination.kind) {
    case 'recovery-area':
      return omfArchivedLogPath(
        destination.recoveryArea, placement.dbUniqueName, identity.thread, identity.sequence, placement.at, placement.unique);
    case 'directory':
      return `${destination.directory.replace(/\/+$/, '')}/${expandLogArchiveFormat(format, identity)}`;
    case 'default':
      return `${destination.prefix}${expandLogArchiveFormat(format, identity)}`;
  }
}
