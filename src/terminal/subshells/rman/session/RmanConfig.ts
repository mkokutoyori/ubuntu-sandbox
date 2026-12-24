/**
 * RmanConfig — session-scoped mutable configuration driven by
 * CONFIGURE commands. ShowCommand renders its current state.
 *
 * Each setter records the new value and returns the (key, oldValue,
 * newValue) tuple so RmanSession can emit a CONFIG_CHANGED event.
 */

import type { IRetentionPolicy } from '../policy/IRetentionPolicy';
import { RedundancyPolicy } from '../policy/RedundancyPolicy';
import { retentionPolicyFrom, savedRetentionPolicy, type SavedRetentionPolicy } from '../policy/savedRetentionPolicy';

export interface TapeDevice {
  readonly parallelism: number;
  readonly backupType: 'BACKUPSET' | 'COMPRESSED BACKUPSET' | 'COPY';
  readonly backupTypeFirst: boolean;
}

export type CompressionAlg = string;
export const COMPRESSION_ALGORITHMS: ReadonlyArray<string> = ['BASIC', 'LOW', 'MEDIUM', 'HIGH'];
export type EncryptionAlg  = 'AES128' | 'AES192' | 'AES256';

export interface RmanConfigSnapshot {
  readonly retentionPolicy:        IRetentionPolicy;
  readonly controlfileAutobackup:  boolean;
  readonly controlfileAutobackupFormat: string;
  readonly defaultDeviceType:      string;
  readonly deviceParallelism:      number;
  readonly defaultBackupType:      'BACKUPSET' | 'COMPRESSED BACKUPSET' | 'COPY';
  readonly backupTypeFirst:        boolean;
  readonly tapeDevice:             TapeDevice | null;
  readonly tapeSettings:           TapeSettings;
  readonly datafileBackupCopies:   number;
  readonly archivelogBackupCopies: number;
  readonly maxSetSize:             string; // 'UNLIMITED' or '<n>[KMGT]'
  readonly compressionAlgorithm:   CompressionAlg;
  readonly compressionOptimizeForLoad: boolean;
  readonly encryptionForDatabase:  boolean;
  readonly encryptionAlgorithm:    EncryptionAlg;
  readonly archivelogDeletionPolicy: string;
  readonly backupOptimization:     boolean;
  readonly outputKeptDays:         number;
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

export interface TapeSettings {
  readonly autobackupFormat: string;
  readonly datafileBackupCopies: number;
  readonly archivelogBackupCopies: number;
  readonly channelOptions: ReadonlyArray<readonly [string, string]>;
}

const DEFAULT_TAPE_SETTINGS: TapeSettings = { autobackupFormat: '%F', datafileBackupCopies: 1, archivelogBackupCopies: 1, channelOptions: [] };

export const DEFAULT_OUTPUT_KEPT_DAYS = 7;

export interface ConfigDelta {
  readonly key:      string;
  readonly oldValue: string;
  readonly newValue: string;
}

export interface SavedRmanConfig extends Omit<RmanConfigSnapshot,
  'retentionPolicy' | 'channelOptions' | 'excludedTablespaces' | 'auxnames' | 'dbUniqueNames' | 'controlfileAutobackupDefault'> {
  readonly retention: SavedRetentionPolicy;
  readonly channelOptions: ReadonlyArray<readonly [string, string]>;
  readonly excludedTablespaces: readonly string[];
  readonly auxnames: ReadonlyArray<readonly [number, string]>;
  readonly dbUniqueNames: ReadonlyArray<readonly [string, string]>;
  readonly recordSlots: ReadonlyArray<string | null>;
  readonly recordWrites: number;
}

function refill<K, V>(target: Map<K, V>, entries: ReadonlyArray<readonly [K, V]>): void {
  target.clear();
  for (const [key, value] of entries) target.set(key, value);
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
  private _tapeSettings: TapeSettings = DEFAULT_TAPE_SETTINGS;
  private _datafileBackupCopies = 1;
  private _archivelogBackupCopies = 1;
  private _maxSetSize = 'UNLIMITED';
  private _compressionAlgorithm: CompressionAlg = 'BASIC';
  private _compressionOptimizeForLoad = true;
  private _encryptionForDatabase = false;
  private _encryptionAlgorithm: EncryptionAlg = 'AES128';
  private _archivelogDeletionPolicy = 'NONE';
  private _outputKeptDays = DEFAULT_OUTPUT_KEPT_DAYS;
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
      tapeSettings:           this._tapeSettings,
      datafileBackupCopies:   this._datafileBackupCopies,
      archivelogBackupCopies: this._archivelogBackupCopies,
      maxSetSize:             this._maxSetSize,
      compressionAlgorithm:   this._compressionAlgorithm,
      compressionOptimizeForLoad: this._compressionOptimizeForLoad,
      encryptionForDatabase:  this._encryptionForDatabase,
      encryptionAlgorithm:    this._encryptionAlgorithm,
      archivelogDeletionPolicy: this._archivelogDeletionPolicy,
      outputKeptDays:         this._outputKeptDays,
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

  save(): SavedRmanConfig | undefined {
    if (this._recordWrites === 0 && this._excludedTablespaces.size === 0 && this._auxnames.size === 0) return undefined;
    const { retentionPolicy, controlfileAutobackupDefault: _factoryValue, ...plain } = this.snapshot();
    return {
      ...plain,
      retention: savedRetentionPolicy(retentionPolicy),
      channelOptions: [...this._channelOptions],
      excludedTablespaces: [...this._excludedTablespaces],
      auxnames: [...this._auxnames],
      dbUniqueNames: [...this._dbUniqueNames],
      recordSlots: [...this._recordSlots],
      recordWrites: this._recordWrites,
    };
  }

  load(saved: SavedRmanConfig): void {
    this._retentionPolicy = retentionPolicyFrom(saved.retention);
    this._controlfileAutobackup = saved.controlfileAutobackup;
    this._controlfileAutobackupFormat = saved.controlfileAutobackupFormat;
    this._defaultDeviceType = saved.defaultDeviceType;
    this._deviceParallelism = saved.deviceParallelism;
    this._defaultBackupType = saved.defaultBackupType;
    this._backupTypeFirst = saved.backupTypeFirst;
    this._tapeDevice = saved.tapeDevice;
    this._tapeSettings = saved.tapeSettings ?? DEFAULT_TAPE_SETTINGS;
    this._datafileBackupCopies = saved.datafileBackupCopies;
    this._archivelogBackupCopies = saved.archivelogBackupCopies;
    this._maxSetSize = saved.maxSetSize;
    this._compressionAlgorithm = saved.compressionAlgorithm;
    this._compressionOptimizeForLoad = saved.compressionOptimizeForLoad;
    this._encryptionForDatabase = saved.encryptionForDatabase;
    this._encryptionAlgorithm = saved.encryptionAlgorithm;
    this._archivelogDeletionPolicy = saved.archivelogDeletionPolicy;
    this._outputKeptDays = saved.outputKeptDays ?? DEFAULT_OUTPUT_KEPT_DAYS;
    this._backupOptimization = saved.backupOptimization;
    this._channelFormat = saved.channelFormat;
    this._snapshotControlfile = saved.snapshotControlfile;
    this._excludedTablespaces = new Set(saved.excludedTablespaces);
    refill(this._channelOptions, saved.channelOptions);
    refill(this._auxnames, saved.auxnames);
    refill(this._dbUniqueNames, saved.dbUniqueNames);
    this._recordSlots.splice(0, this._recordSlots.length, ...saved.recordSlots);
    this._recordWrites = saved.recordWrites;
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
    return { key: 'tapeDevice', oldValue: old, newValue: device === null ? '<default>' : `${device.parallelism}` };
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

  setOutputKeptDays(days: number): ConfigDelta {
    const old = String(this._outputKeptDays);
    this._outputKeptDays = days;
    return { key: 'outputKeptDays', oldValue: old, newValue: String(days) };
  }

  setArchivelogDeletionPolicy(p: string): ConfigDelta {
    const old = this._archivelogDeletionPolicy;
    this._archivelogDeletionPolicy = p;
    return { key: 'archivelogDeletionPolicy', oldValue: old, newValue: p };
  }

  setTapeSetting<K extends keyof TapeSettings>(key: K, value: TapeSettings[K]): ConfigDelta {
    const old = this._tapeSettings[key];
    this._tapeSettings = { ...this._tapeSettings, [key]: value };
    return { key: `tape.${key}`, oldValue: String(old), newValue: String(value) };
  }

  setTapeChannelOptions(selector: string, options: string | undefined): ConfigDelta {
    const others = this._tapeSettings.channelOptions.filter(([known]) => known !== selector);
    return this.setTapeSetting('channelOptions', options === undefined ? others : [...others, [selector, options]]);
  }

  setChannelFormat(fmt: string | undefined): ConfigDelta {
    const old = this._channelFormat ?? '<unset>';
    this._channelFormat = fmt;
    return { key: 'channelFormat', oldValue: old, newValue: fmt ?? '<unset>' };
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
