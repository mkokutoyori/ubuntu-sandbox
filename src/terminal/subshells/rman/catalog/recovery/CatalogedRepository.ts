import { keepAttributes, type KeepLimit } from '../keep';
import { ok, type Result } from '../../core/Result';
import type { RmanError } from '../../core/RmanError';
import type { ArchivedLogRecord } from '../../integration/IRmanOracleContext';
import type { RmanObservable } from '../../reactive/RmanSubject';
import type { RmanEvent } from '../../core/types';
import { DbId } from '../../values/DbId';
import { RmanTag } from '../../values/RmanTag';
import { Scn } from '../../values/Scn';
import type { BackupKey } from '../../values/BackupKey';
import type { IRmanCatalogRepository } from '../IRmanCatalogRepository';
import type { BackupPiece, BackupSet, BackupType, CatalogSnapshot, DatafileEntry, PieceStatus } from '../types';
import { catalogTime } from './CatalogStore';
import type { CatalogRow, CatalogValue } from './records';
import { newestFirst } from '../completionOrder';

export interface CatalogReading {
  records(table: string): readonly CatalogRow[];
  forgetBackupSet(bsKey: number): void;
  forgetBackupPiece(bpKey: number): void;
  setPieceStatus(bpKey: number, status: string): void;
  setBackupSetKeep(bsKey: number, limit: KeepLimit, zone: string | undefined): void;
}

const PIECE_STATUS: Readonly<Record<string, PieceStatus>> = { A: 'AVAILABLE', X: 'EXPIRED', U: 'UNAVAILABLE', D: 'DELETED' };
const STATUS_CODE: Readonly<Partial<Record<PieceStatus, string>>> = { AVAILABLE: 'A', EXPIRED: 'X', UNAVAILABLE: 'U' };

export class CatalogedRepository implements IRmanCatalogRepository {
  readonly changes$: RmanObservable<Extract<RmanEvent, { type: 'CATALOG_UPDATED' }>>;

  constructor(
    private readonly local: IRmanCatalogRepository,
    private readonly reading: () => CatalogReading | null,
    private readonly controlFileMounted: () => boolean,
    private readonly zone: () => string | undefined,
    private readonly dbId: () => DbId,
  ) {
    this.changes$ = local.changes$;
  }

  recordBackupSet(set: BackupSet): Result<void, RmanError> {
    return this.local.recordBackupSet(withLocalKeys(set));
  }

  expirePiece(key: BackupKey): Result<void, RmanError> {
    if (this._isLocal(key.bsKey) || key.recid === undefined) return this.local.expirePiece(this._localKey(key));
    this.reading()?.setPieceStatus(key.bpKey, 'X');
    return ok(undefined);
  }

  deleteBackupSet(bsKey: number, bpKeys?: ReadonlyArray<number>): Result<void, RmanError> {
    const recorded = this._sets().find(candidate => candidate.bsKey === bsKey)?.pieces ?? [];
    const doomed = recorded.filter(piece => bpKeys === undefined || bpKeys.includes(piece.key.bpKey));
    if (this._isLocal(bsKey)) return this.local.deleteBackupSet(this._localSetKey(bsKey), bpKeys === undefined ? undefined : doomed.map(recidOf));
    if (doomed.length === recorded.length) this.reading()?.forgetBackupSet(bsKey);
    else for (const piece of doomed) this.reading()?.forgetBackupPiece(piece.key.bpKey);
    return ok(undefined);
  }

  setSetStatus(bsKey: number, status: 'AVAILABLE' | 'UNAVAILABLE', bpKeys?: ReadonlyArray<number>): Result<void, RmanError> {
    const set = this._sets().find(candidate => candidate.bsKey === bsKey);
    const pieces = (set?.pieces ?? []).filter(piece => bpKeys === undefined || bpKeys.includes(piece.key.bpKey));
    if (this._isLocal(bsKey)) return this.local.setSetStatus(this._localSetKey(bsKey), status, set === undefined ? bpKeys : pieces.map(recidOf));
    for (const piece of pieces) this.reading()?.setPieceStatus(piece.key.bpKey, STATUS_CODE[status] as string);
    return ok(undefined);
  }

  setSetKeep(bsKey: number, limit: KeepLimit): Result<void, RmanError> {
    if (this._isLocal(bsKey)) return this.local.setSetKeep(this._localSetKey(bsKey), limit);
    this.reading()?.setBackupSetKeep(bsKey, limit, this.zone());
    return ok(undefined);
  }

  findByKey(key: BackupKey): Result<BackupSet, RmanError> {
    const found = this._sets().find(set => set.bsKey === key.bsKey);
    return found === undefined ? this.local.findByKey(this._localKey(key)) : ok(found);
  }

  findByTag(tag: RmanTag): Result<BackupSet[], RmanError> {
    return ok(this._sets().filter(set => set.tag.label === tag.label));
  }

  listAll(): Result<CatalogSnapshot, RmanError> {
    const sets = this._sets();
    return ok({ sets, pieces: sets.flatMap(set => set.pieces), dbId: sets[0]?.dbId ?? this.dbId() });
  }

  listExpired(): Result<BackupPiece[], RmanError> {
    return ok(this._sets().flatMap(set => set.pieces).filter(piece => piece.status === 'EXPIRED'));
  }

  listObsolete(redundancy: number): Result<BackupSet[], RmanError> {
    return ok(this._sets().sort(newestFirst).slice(redundancy));
  }

  keyed(logs: ReadonlyArray<ArchivedLogRecord>): ReadonlyArray<ArchivedLogRecord> {
    const reading = this.reading();
    if (reading === null) return logs;
    const rows = reading.records('AL');
    const known = logs.map(log => {
      const row = rows.find(candidate => candidate.RECID === log.recid);
      return row === undefined ? log : { ...log, key: Number(row.AL_KEY) };
    });
    return this.controlFileMounted() ? known : rows.map(row => this._archivedLog(row));
  }

  private _localSets(): readonly BackupSet[] {
    const listing = this.local.listAll();
    return listing.ok ? listing.value.sets : [];
  }

  private _sets(): BackupSet[] {
    const reading = this.reading();
    const local = this._localSets();
    if (reading === null) return [...local];
    const mounted = this.controlFileMounted();
    const setRows = reading.records('BS');
    const pieceRows = reading.records('BP');
    const copyRows = reading.records('CDF').concat(reading.records('CCF'));
    const used = new Set<string>();
    const sets: BackupSet[] = [];
    for (const set of local) {
      const copy = isImageCopy(set);
      const row = (copy ? copyRows : setRows).find(candidate => candidate.RECID === (copy ? set.pieces[0]?.key.bpKey : set.bsKey));
      if (row === undefined) {
        if (mounted) sets.push(set);
        continue;
      }
      used.add(rowIdentity(row));
      sets.push(copy ? rekeyedCopy(set, Number(row.CDF_KEY ?? row.CCF_KEY)) : rekeyedSet(set, Number(row.BS_KEY), pieceRows));
    }
    const rebuilt = [
      ...setRows.filter(row => !used.has(rowIdentity(row))).map(row => this._set(row, reading, pieceRows)),
      ...copyRows.filter(row => !used.has(rowIdentity(row))).map(row => this._copy(row)),
    ].filter((set): set is BackupSet => set !== null);
    return [...sets, ...rebuilt].sort((a, b) => a.bsKey - b.bsKey);
  }

  private _isLocal(bsKey: number): boolean {
    const wanted = this._localSetKey(bsKey);
    return this._localSets().some(set => set.bsKey === wanted);
  }

  private _localSetKey(bsKey: number): number {
    const found = this._sets().find(set => set.bsKey === bsKey);
    return found?.recid ?? bsKey;
  }

  private _localKey(key: BackupKey): BackupKey {
    return key.recid === undefined ? key : { ...key, bsKey: this._localSetKey(key.bsKey), bpKey: key.recid };
  }

  private _time(value: CatalogValue): number {
    return catalogTime(value, this.zone());
  }

  private _archivedLog(row: CatalogRow): ArchivedLogRecord {
    return {
      thread: Number(row['THREAD#']), sequence: Number(row['SEQUENCE#']), path: String(row.NAME ?? ''), firstScn: Number(row['FIRST_CHANGE#']), nextScn: Number(row['NEXT_CHANGE#']),
      firstTime: this._time(row.FIRST_TIME), nextTime: this._time(row.NEXT_TIME), recid: Number(row.RECID), key: Number(row.AL_KEY), expired: row.STATUS === 'X', unavailable: row.STATUS === 'U',
    };
  }

  private _set(row: CatalogRow, reading: CatalogReading, pieceRows: readonly CatalogRow[]): BackupSet | null {
    const within = (table: string): readonly CatalogRow[] => reading.records(table).filter(other => other.SET_STAMP === row.SET_STAMP && other.SET_COUNT === row.SET_COUNT);
    const pieces = pieceRows.filter(piece => piece.SET_STAMP === row.SET_STAMP && piece.SET_COUNT === row.SET_COUNT);
    if (pieces.length === 0) return null;
    const files = within('BDF');
    const logs = within('BRL');
    const controlFiles = within('BCF');
    const [parameterFile] = within('BSF');
    const bsKey = Number(row.BS_KEY);
    const scn = scnOf(controlFiles[0]?.['CHECKPOINT_CHANGE#'] ?? files[0]?.['CHECKPOINT_CHANGE#']);
    const completionTime = this._time(row.COMPLETION_TIME);
    const level = Number(row.INCREMENTAL_LEVEL ?? 0) === 1 ? 1 : 0;
    const content = (): BackupType => {
      if (logs.length > 0) return 'ARCHIVELOG';
      if (files.length === 0) return controlFiles.length > 0 ? 'CONTROLFILE' : 'SPFILE';
      if (row.INCREMENTAL_LEVEL === null) return 'FULL';
      return level === 1 ? 'INCREMENTAL_1' : 'INCREMENTAL_0';
    };
    const tag = RmanTag.of(String(pieces[0].TAG));
    return Object.freeze({
      bsKey, recid: Number(row.RECID), type: content(), level, dbId: this.dbId(), tag,
      pieces: pieces.map(piece => this._piece(piece, bsKey, Number(piece.BP_KEY), String(piece.HANDLE), scn)),
      startTime: this._time(row.START_TIME), completionTime, sizeBytes: pieces.reduce((total, piece) => total + Number(piece.BYTES ?? 0), 0),
      datafiles: files.map((file): DatafileEntry => this._datafile(file, reading)),
      ...(logs.length === 0 ? {} : { archivedLogs: logs.map(log => ({
        thread: Number(log['THREAD#']), sequence: Number(log['SEQUENCE#']), lowScn: Number(log['FIRST_CHANGE#']), lowTime: this._time(log.FIRST_TIME), nextScn: Number(log['NEXT_CHANGE#']), nextTime: this._time(log.NEXT_TIME),
      })) }),
      autobackup: controlFiles.length > 0 && controlFiles[0].AUTOBACKUP_DATE !== null, spfileIncluded: parameterFile !== undefined, setCount: Number(row.SET_COUNT), ...this._keep(row),
      ...(parameterFile === undefined ? {} : { spfileDbUniqueName: String(parameterFile.DB_UNIQUE_NAME ?? '') }),
    });
  }

  private _keep(row: CatalogRow): Pick<BackupSet, 'keepUntilMs' | 'keepForever' | 'keepLogs'> {
    if (row.KEEP !== 'YES') return {};
    const limit = row.KEEP_UNTIL === null ? 'forever' : this._time(row.KEEP_UNTIL);
    return { ...keepAttributes(limit), keepLogs: row.KEEP_OPTIONS !== 'NOLOGS' };
  }

  private _datafile(row: CatalogRow, reading: CatalogReading): DatafileEntry {
    const file = reading.records('DF').find(candidate => candidate['FILE#'] === row['FILE#']);
    return {
      fileNo: Number(row['FILE#']), level: Number(row.INCREMENTAL_LEVEL ?? 0) === 1 ? 1 : 0, ckpScn: scnOf(row['CHECKPOINT_CHANGE#']), ckpTime: this._time(row.CHECKPOINT_TIME), path: String(file?.NAME ?? row.NAME ?? ''),
    };
  }

  private _piece(row: CatalogRow, bsKey: number, key: number, path: string, checkpointScn: Scn): BackupPiece {
    return Object.freeze({
      key: { _tag: 'BackupKey' as const, bsKey, bpKey: key, copy: Number(row['COPY#'] ?? 1), recid: Number(row.RECID) }, bsKey, status: PIECE_STATUS[String(row.STATUS)] ?? 'AVAILABLE', path,
      tag: RmanTag.of(String(row.TAG ?? '')), deviceType: 'DISK', sizeBytes: Number(row.BYTES ?? Number(row.BLOCKS ?? 0) * Number(row.BLOCK_SIZE ?? 0)), checkpointScn,
      completionTime: this._time(row.COMPLETION_TIME), compressed: row.COMPRESSED === 'YES', encrypted: row.ENCRYPTED === 'YES',
    });
  }

  private _copy(row: CatalogRow): BackupSet {
    const type: BackupType = row.CCF_KEY !== undefined ? 'CONTROLFILECOPY' : 'DATAFILECOPY';
    const key = Number(row.CDF_KEY ?? row.CCF_KEY);
    const scn = scnOf(row['CHECKPOINT_CHANGE#']);
    const piece = this._piece(row, key, key, String(row.NAME), scn);
    return Object.freeze({
      bsKey: key, recid: Number(row.RECID), type, level: Number(row.INCREMENTAL_LEVEL ?? 0) === 1 ? 1 as const : 0 as const, dbId: this.dbId(), tag: piece.tag, pieces: [piece],
      startTime: piece.completionTime, completionTime: piece.completionTime, sizeBytes: piece.sizeBytes,
      datafiles: type === 'CONTROLFILECOPY' ? [] : [{ fileNo: Number(row['FILE#']), level: 0 as const, ckpScn: scn, ckpTime: this._time(row.CHECKPOINT_TIME), path: String(row.NAME) }],
    });
  }
}

export function recidOf(piece: { readonly key: BackupKey }): number {
  return piece.key.recid ?? piece.key.bpKey;
}

function scnOf(value: CatalogValue | undefined): Scn {
  const scn = Scn.of(Number(value ?? 0));
  return scn.ok ? scn.value : Scn.ZERO;
}

function isImageCopy(set: BackupSet): boolean {
  return set.type === 'DATAFILECOPY' || set.type === 'CONTROLFILECOPY';
}

function rowIdentity(row: CatalogRow): string {
  return `${row.BS_KEY ?? ''}/${row.CDF_KEY ?? ''}/${row.CCF_KEY ?? ''}`;
}

function rekeyedPiece(piece: BackupPiece, bsKey: number, bpKey: number): BackupPiece {
  return Object.freeze({ ...piece, bsKey, key: { ...piece.key, bsKey, bpKey, recid: piece.key.bpKey } });
}

function rekeyedSet(set: BackupSet, bsKey: number, pieceRows: readonly CatalogRow[]): BackupSet {
  return Object.freeze({
    ...set, bsKey, recid: set.bsKey,
    pieces: set.pieces.map(piece => rekeyedPiece(piece, bsKey, Number(pieceRows.find(row => row.RECID === piece.key.bpKey)?.BP_KEY ?? piece.key.bpKey))),
  });
}

function rekeyedCopy(set: BackupSet, key: number): BackupSet {
  return Object.freeze({ ...set, bsKey: key, recid: set.bsKey, pieces: set.pieces.map(piece => rekeyedPiece(piece, key, key)) });
}

function withLocalKeys(set: BackupSet): BackupSet {
  if (set.recid === undefined) return set;
  const { recid, ...rest } = set;
  return Object.freeze({
    ...rest, bsKey: recid,
    pieces: set.pieces.map(piece => {
      const { recid: pieceRecid, ...key } = piece.key;
      return Object.freeze({ ...piece, bsKey: recid, key: { ...key, bsKey: recid, bpKey: pieceRecid ?? key.bpKey } });
    }),
  });
}
