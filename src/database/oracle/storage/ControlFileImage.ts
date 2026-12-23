import type { RuntimeArchivedLogRecord } from '../views/OracleRuntimeState';

const PAYLOAD_MARKER = 'ORACLE-CONTROL-FILE-IMAGE';

export interface ControlFileDatafile {
  readonly fileNo: number;
  readonly path: string;
  readonly sizeBytes: number;
  readonly tablespace: string;
}

export interface ControlFileIncarnation {
  readonly key: number;
  readonly resetScn: number;
  readonly resetTime: number;
  readonly status: 'CURRENT' | 'PARENT' | 'ORPHAN';
  readonly priorKey: number;
}

export interface ControlFileRecords {
  readonly archivedLogs: readonly RuntimeArchivedLogRecord[];
  readonly incarnations: readonly ControlFileIncarnation[];
}

export interface ControlFileImage extends Partial<ControlFileRecords> {
  readonly dbName: string;
  readonly dbId: number;
  readonly datafiles: readonly ControlFileDatafile[];
  readonly backupSets: readonly unknown[];
  readonly spfile?: string;
  readonly version?: number;
}

export type ControlFileStructure = Omit<ControlFileImage, 'backupSets' | 'version' | keyof ControlFileRecords>;

export function renderControlFileImage(banner: string, image: ControlFileImage): string {
  return `${banner}\n${PAYLOAD_MARKER} ${JSON.stringify(image)}\n`;
}

const CONTROL_FILE_BANNER = '[ORACLE CONTROL FILE ';

export function controlFileBanner(index: number): string {
  return `${CONTROL_FILE_BANNER}${index + 1}]`;
}

export function hasControlFileBanner(text: string): boolean {
  return text.startsWith(CONTROL_FILE_BANNER);
}

export function controlFileBody(index: number, image: ControlFileImage): string {
  return renderControlFileImage(controlFileBanner(index), image);
}

export function controlFileStructureOf(
  dbName: string,
  dbId: number,
  datafiles: readonly ControlFileDatafile[],
): ControlFileStructure {
  return { dbName, dbId, datafiles: [...datafiles] };
}

export function mergeControlFileImage(
  existing: ControlFileImage | null,
  structure: ControlFileStructure,
): ControlFileImage {
  return {
    ...structure,
    ...(existing?.archivedLogs === undefined ? {} : { archivedLogs: existing.archivedLogs }),
    ...(existing?.incarnations === undefined ? {} : { incarnations: existing.incarnations }),
    backupSets: existing?.backupSets ?? [],
    ...(existing?.version === undefined ? {} : { version: existing.version }),
  };
}

export interface ControlFileCopy {
  readonly path: string;
  readonly text: string | null;
}

export interface ControlFileVersion {
  readonly path: string;
  readonly version: number;
}

export function controlFileVersions(copies: readonly ControlFileCopy[]): ControlFileVersion[] {
  return copies.flatMap(({ path, text }) => {
    const image = parseControlFileImage(text);
    return image === null ? [] : [{ path, version: image.version ?? 0 }];
  });
}

export function latestControlFileVersion(copies: readonly ControlFileCopy[]): number {
  return Math.max(0, ...controlFileVersions(copies).map((copy) => copy.version));
}

export function inconsistentControlFiles(copies: readonly ControlFileCopy[]): { readonly newer: ControlFileVersion; readonly older: ControlFileVersion } | null {
  const [first, ...others] = controlFileVersions(copies);
  const other = others.find((copy) => copy.version !== first.version);
  if (other === undefined) return null;
  return first.version > other.version ? { newer: first, older: other } : { newer: other, older: first };
}

export function parseControlFileImage(text: string | null): ControlFileImage | null {
  if (!text) return null;
  const line = text.split('\n').find((l) => l.startsWith(`${PAYLOAD_MARKER} `));
  if (!line) return null;
  try {
    const parsed: unknown = JSON.parse(line.slice(PAYLOAD_MARKER.length + 1));
    if (!parsed || typeof parsed !== 'object') return null;
    const candidate = parsed as Partial<ControlFileImage>;
    if (typeof candidate.dbName !== 'string' || typeof candidate.dbId !== 'number') return null;
    return {
      dbName: candidate.dbName,
      dbId: candidate.dbId,
      datafiles: Array.isArray(candidate.datafiles) ? candidate.datafiles : [],
      backupSets: Array.isArray(candidate.backupSets) ? candidate.backupSets : [],
      ...(Array.isArray(candidate.archivedLogs) ? { archivedLogs: candidate.archivedLogs } : {}),
      ...(Array.isArray(candidate.incarnations) ? { incarnations: candidate.incarnations } : {}),
      ...(typeof candidate.spfile === 'string' ? { spfile: candidate.spfile } : {}),
      ...(typeof candidate.version === 'number' ? { version: candidate.version } : {}),
    };
  } catch {
    return null;
  }
}
