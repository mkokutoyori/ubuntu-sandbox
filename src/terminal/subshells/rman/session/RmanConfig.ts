/**
 * RmanConfig — session-scoped mutable configuration driven by
 * CONFIGURE commands. ShowCommand renders its current state.
 *
 * Each setter records the new value and returns the (key, oldValue,
 * newValue) tuple so RmanSession can emit a CONFIG_CHANGED event.
 */

import type { IRetentionPolicy } from '../policy/IRetentionPolicy';
import { RedundancyPolicy } from '../policy/RedundancyPolicy';

export interface TapeDevice {
  readonly parallelism: number;
  readonly backupType: 'BACKUPSET' | 'COMPRESSED BACKUPSET' | 'COPY';
  readonly backupTypeFirst: boolean;
}

export type CompressionAlg = string;
export const COMPRESSION_ALGORITHMS: ReadonlyArray<string> = ['BASIC', 'LOW', 'MEDIUM', 'HIGH'];
export type EncryptionAlg  = 'AES128' | 'AES192' | 'AES256';
export type ArchivelogDelPolicy = 'NONE' | 'APPLIED_ON_ALL_STANDBY' | 'BACKED_UP';

export interface ArchivelogDeletionBackups {
  readonly times: number;
  readonly device: 'DISK' | 'SBT_TAPE';
}

export interface RmanConfigSnapshot {
  readonly retentionPolicy:        IRetentionPolicy;
  readonly controlfileAutobackup:  boolean;
  readonly controlfileAutobackupFormat: string;
  readonly defaultDeviceType:      string;
  readonly deviceParallelism:      number;
  readonly defaultBackupType:      'BACKUPSET' | 'COMPRESSED BACKUPSET' | 'COPY';
  readonly backupTypeFirst:        boolean;
  readonly tapeDevice:             TapeDevice | null;
  readonly tapeDeviceTouched:      boolean;
  readonly parallelismWarningShown: boolean;
  readonly datafileBackupCopies:   number;
  readonly archivelogBackupCopies: number;
  readonly maxSetSize:             string; // 'UNLIMITED' or '<n>[KMGT]'
  readonly compressionAlgorithm:   CompressionAlg;
  readonly compressionOptimizeForLoad: boolean;
  readonly encryptionForDatabase:  boolean;
  readonly encryptionAlgorithm:    EncryptionAlg;
  readonly archivelogDeletionPolicy: ArchivelogDelPolicy;
  readonly archivelogDeletionBackups: ArchivelogDeletionBackups | null;
  readonly backupOptimization:     boolean;
  /** FORMAT '<x>' applied to the default channel of the active device. */
  readonly channelFormat:          string | undefined;
  readonly channelOptions:         ReadonlyMap<string, string>;
  /** Tablespaces marked EXCLUDED via CONFIGURE EXCLUDE FOR TABLESPACE. */
  readonly excludedTablespaces:    ReadonlySet<string>;
  /** CONFIGURE SNAPSHOT CONTROLFILE NAME TO '<x>'; undefined while the default applies. */
  readonly snapshotControlfile:    string | undefined;
  readonly auxnames:               ReadonlyMap<number, string>;
  readonly dbUniqueNames:          ReadonlyMap<string, string>;
  /** Value CONFIGURE CONTROLFILE AUTOBACKUP has until a CONFIGURE sets it. */
  readonly controlfileAutobackupDefault: boolean;
}

export interface ConfigDelta {
  readonly key:      string;
  readonly oldValue: string;
  readonly newValue: string;
}

export const CONTROLFILE_AUTOBACKUP_DEFAULT = true;

export class RmanConfig {
  private _retentionPolicy: IRetentionPolicy;
  private _controlfileAutobackup: boolean;
  private _controlfileAutobackupFormat = '%F';
  private _defaultDeviceType = 'DISK';
  private readonly _dbUniqueNames = new Map<string, string>();
  private _deviceParallelism = 1;
  private _defaultBackupType: 'BACKUPSET' | 'COMPRESSED BACKUPSET' | 'COPY' = 'BACKUPSET';
  private _backupTypeFirst = false;
  private _tapeDevice: TapeDevice | null = null;
  private _tapeDeviceTouched = false;
  private _parallelismWarningShown = false;
  private _datafileBackupCopies = 1;
  private _archivelogBackupCopies = 1;
  private _maxSetSize = 'UNLIMITED';
  private _compressionAlgorithm: CompressionAlg = 'BASIC';
  private _compressionOptimizeForLoad = true;
  private _encryptionForDatabase = false;
  private _encryptionAlgorithm: EncryptionAlg = 'AES128';
  private _archivelogDeletionPolicy: ArchivelogDelPolicy = 'NONE';
  private _archivelogDeletionBackups: ArchivelogDeletionBackups | null = null;
  private _backupOptimization = false;
  private _channelFormat: string | undefined;
  private readonly _channelOptions = new Map<string, string>();
  private _excludedTablespaces = new Set<string>();
  private _snapshotControlfile: string | undefined;
  private readonly _auxnames = new Map<number, string>();
  private readonly _controlfileAutobackupDefault: boolean;
  private readonly _recordSlots: Array<string | null> = [];
  private _recordWrites = 0;

  constructor(initialPolicy: IRetentionPolicy = new RedundancyPolicy(1), initialAutobackup = CONTROLFILE_AUTOBACKUP_DEFAULT) {
    this._retentionPolicy = initialPolicy;
    this._controlfileAutobackup = initialAutobackup;
    this._controlfileAutobackupDefault = initialAutobackup;
  }

  snapshot(): RmanConfigSnapshot {
    return {
      retentionPolicy:        this._retentionPolicy,
      controlfileAutobackup:  this._controlfileAutobackup,
      controlfileAutobackupFormat: this._controlfileAutobackupFormat,
      defaultDeviceType:      this._defaultDeviceType,
      deviceParallelism:      this._deviceParallelism,
      defaultBackupType:      this._defaultBackupType,
      backupTypeFirst:        this._backupTypeFirst,
      tapeDevice:             this._tapeDevice,
      tapeDeviceTouched:      this._tapeDeviceTouched,
      parallelismWarningShown: this._parallelismWarningShown,
      datafileBackupCopies:   this._datafileBackupCopies,
      archivelogBackupCopies: this._archivelogBackupCopies,
      maxSetSize:             this._maxSetSize,
      compressionAlgorithm:   this._compressionAlgorithm,
      compressionOptimizeForLoad: this._compressionOptimizeForLoad,
      encryptionForDatabase:  this._encryptionForDatabase,
      encryptionAlgorithm:    this._encryptionAlgorithm,
      archivelogDeletionPolicy: this._archivelogDeletionPolicy,
      archivelogDeletionBackups: this._archivelogDeletionBackups,
      backupOptimization:     this._backupOptimization,
      channelFormat:          this._channelFormat,
      channelOptions:         this._channelOptions,
      excludedTablespaces:    this._excludedTablespaces,
      snapshotControlfile:    this._snapshotControlfile,
      auxnames:               this._auxnames,
      dbUniqueNames:          this._dbUniqueNames,
      controlfileAutobackupDefault: this._controlfileAutobackupDefault,
    };
  }

  isRecorded(key: string): boolean {
    return this._recordSlots.includes(key);
  }

  recordSlots(): ReadonlyArray<string | null> {
    return this._recordSlots;
  }

  recordWrites(): number {
    return this._recordWrites;
  }

  storeRecord(key: string): void {
    this.eraseRecord(key);
    const free = this._recordSlots.indexOf(null);
    if (free === -1) this._recordSlots.push(key);
    else this._recordSlots[free] = key;
    this._recordWrites += 1;
  }

  eraseRecord(key: string): void {
    const slot = this._recordSlots.indexOf(key);
    if (slot === -1) return;
    this._recordSlots[slot] = null;
    this._recordWrites += 1;
  }

  // ── Setters return a ConfigDelta for the session to emit ─────────

  setRetentionPolicy(p: IRetentionPolicy): ConfigDelta {
    const old = this._retentionPolicy.describe();
    this._retentionPolicy = p;
    return { key: 'retention', oldValue: old, newValue: p.describe() };
  }

  setControlfileAutobackup(on: boolean): ConfigDelta {
    const old = String(this._controlfileAutobackup);
    this._controlfileAutobackup = on;
    return { key: 'controlfileAutobackup', oldValue: old, newValue: String(on) };
  }

  setDeviceParallelism(n: number): ConfigDelta {
    const old = String(this._deviceParallelism);
    this._deviceParallelism = n;
    return { key: 'deviceParallelism', oldValue: old, newValue: String(n) };
  }

  setDefaultDeviceType(t: string): ConfigDelta {
    const old = this._defaultDeviceType;
    this._defaultDeviceType = t;
    return { key: 'defaultDeviceType', oldValue: old, newValue: t };
  }

  setDbUniqueName(name: string, connectIdentifier: string): ConfigDelta {
    const old = this._dbUniqueNames.get(name) ?? '<unset>';
    this._dbUniqueNames.set(name, connectIdentifier);
    return { key: 'dbUniqueName', oldValue: old, newValue: connectIdentifier };
  }

  clearDbUniqueName(name: string): ConfigDelta {
    const old = this._dbUniqueNames.get(name) ?? '<unset>';
    this._dbUniqueNames.delete(name);
    return { key: 'dbUniqueName', oldValue: old, newValue: '<unset>' };
  }

  setBackupOptimization(on: boolean): ConfigDelta {
    const old = String(this._backupOptimization);
    this._backupOptimization = on;
    return { key: 'backupOptimization', oldValue: old, newValue: String(on) };
  }

  setSnapshotControlfile(path: string | undefined): ConfigDelta {
    const old = this._snapshotControlfile ?? '<default>';
    this._snapshotControlfile = path;
    return { key: 'snapshotControlfile', oldValue: old, newValue: path ?? '<default>' };
  }

  setAuxname(fileNo: number, name: string | undefined): ConfigDelta {
    const old = this._auxnames.get(fileNo) ?? '<unset>';
    if (name === undefined || name === '') this._auxnames.delete(fileNo);
    else this._auxnames.set(fileNo, name);
    return { key: 'auxname', oldValue: old, newValue: name || '<unset>' };
  }

  setMaxSetSize(value: string): ConfigDelta {
    const old = this._maxSetSize;
    this._maxSetSize = value;
    return { key: 'maxSetSize', oldValue: old, newValue: value };
  }

  setCompressionAlgorithm(alg: CompressionAlg, optimizeForLoad = true): ConfigDelta {
    const old = this._compressionAlgorithm;
    this._compressionAlgorithm = alg;
    this._compressionOptimizeForLoad = optimizeForLoad;
    return { key: 'compressionAlgorithm', oldValue: old, newValue: alg };
  }

  setEncryptionForDatabase(on: boolean): ConfigDelta {
    const old = String(this._encryptionForDatabase);
    this._encryptionForDatabase = on;
    return { key: 'encryptionForDatabase', oldValue: old, newValue: String(on) };
  }

  setEncryptionAlgorithm(alg: EncryptionAlg): ConfigDelta {
    const old = this._encryptionAlgorithm;
    this._encryptionAlgorithm = alg;
    return { key: 'encryptionAlgorithm', oldValue: old, newValue: alg };
  }

  setControlfileAutobackupFormat(fmt: string): ConfigDelta {
    const old = this._controlfileAutobackupFormat;
    this._controlfileAutobackupFormat = fmt;
    return { key: 'controlfileAutobackupFormat', oldValue: old, newValue: fmt };
  }

  setTapeDevice(device: TapeDevice | null): ConfigDelta {
    const old = this._tapeDevice === null ? '<default>' : `${this._tapeDevice.parallelism}`;
    this._tapeDevice = device;
    this._tapeDeviceTouched = true;
    return { key: 'tapeDevice', oldValue: old, newValue: device === null ? '<default>' : `${device.parallelism}` };
  }

  markParallelismWarningShown(): void {
    this._parallelismWarningShown = true;
  }

  setBackupTypeFirst(first: boolean): void {
    this._backupTypeFirst = first;
  }

  setDefaultBackupType(t: 'BACKUPSET' | 'COMPRESSED BACKUPSET' | 'COPY'): ConfigDelta {
    const old = this._defaultBackupType;
    this._defaultBackupType = t;
    return { key: 'defaultBackupType', oldValue: old, newValue: t };
  }

  setDatafileBackupCopies(n: number): ConfigDelta {
    const old = String(this._datafileBackupCopies);
    this._datafileBackupCopies = n;
    return { key: 'datafileBackupCopies', oldValue: old, newValue: String(n) };
  }

  setArchivelogBackupCopies(n: number): ConfigDelta {
    const old = String(this._archivelogBackupCopies);
    this._archivelogBackupCopies = n;
    return { key: 'archivelogBackupCopies', oldValue: old, newValue: String(n) };
  }

  setArchivelogDeletionPolicy(p: ArchivelogDelPolicy, backups: ArchivelogDeletionBackups | null = null): ConfigDelta {
    const old = this._archivelogDeletionPolicy;
    this._archivelogDeletionPolicy = p;
    this._archivelogDeletionBackups = p === 'BACKED_UP' ? backups : null;
    return { key: 'archivelogDeletionPolicy', oldValue: old, newValue: p };
  }

  setChannelFormat(fmt: string): ConfigDelta {
    const old = this._channelFormat ?? '<unset>';
    this._channelFormat = fmt;
    return { key: 'channelFormat', oldValue: old, newValue: fmt };
  }

  setChannelOptions(selector: string, options: string): ConfigDelta {
    const old = this._channelOptions.get(selector) ?? '<unset>';
    if (options === '') this._channelOptions.delete(selector);
    else this._channelOptions.set(selector, options);
    return { key: 'channelOptions', oldValue: old, newValue: options || '<unset>' };
  }

  clearChannel(selector: string): ConfigDelta {
    const old = this._channelOptions.get(selector) ?? '<unset>';
    this._channelOptions.delete(selector);
    if (selector === '') this._channelFormat = undefined;
    return { key: 'channelOptions', oldValue: old, newValue: '<unset>' };
  }

  addExcludedTablespace(name: string): ConfigDelta {
    const upper = name.toUpperCase();
    const old = [...this._excludedTablespaces].sort().join(',');
    this._excludedTablespaces.add(upper);
    const next = [...this._excludedTablespaces].sort().join(',');
    return { key: 'excludeTablespace', oldValue: old || '<none>', newValue: next };
  }

  removeExcludedTablespace(name: string): ConfigDelta {
    const upper = name.toUpperCase();
    const old = [...this._excludedTablespaces].sort().join(',');
    this._excludedTablespaces.delete(upper);
    const next = [...this._excludedTablespaces].sort().join(',') || '<none>';
    return { key: 'excludeTablespace', oldValue: old || '<none>', newValue: next };
  }
}
