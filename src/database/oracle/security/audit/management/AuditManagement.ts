import { OracleError } from '../../../../engine/types/DatabaseError';
import { ORACLE_ERRORS, oracleError, oracleErrorCode } from '../../../OracleConfig';

export type TrailKind = 'AUD_STD' | 'FGA_STD' | 'DB_STD' | 'OS' | 'XML' | 'FILES' | 'ALL' | 'UNIFIED';
export type PropertyKind = 'OS_FILE_MAX_SIZE' | 'OS_FILE_MAX_AGE' | 'DB_DELETE_BATCH_SIZE' | 'FILE_DELETE_BATCH_SIZE' | 'CLEAN_UP_INTERVAL' | 'AUDIT_TRAIL_WRITE_MODE';

const TRAIL_CODES: Readonly<Record<TrailKind, number>> = {
  AUD_STD: 1, FGA_STD: 2, DB_STD: 3, OS: 4, XML: 8, FILES: 12, ALL: 15, UNIFIED: 51,
};

const PROPERTY_CODES: Readonly<Record<PropertyKind, number>> = {
  OS_FILE_MAX_SIZE: 16, OS_FILE_MAX_AGE: 17, CLEAN_UP_INTERVAL: 21, DB_DELETE_BATCH_SIZE: 23, FILE_DELETE_BATCH_SIZE: 26, AUDIT_TRAIL_WRITE_MODE: 33,
};

export const TRAIL_LABEL: Readonly<Record<TrailKind, string>> = {
  AUD_STD: 'STANDARD AUDIT TRAIL', FGA_STD: 'FGA AUDIT TRAIL', DB_STD: 'STANDARD AND FGA AUDIT TRAIL', OS: 'OS AUDIT TRAIL',
  XML: 'XML AUDIT TRAIL', FILES: 'OS AND XML AUDIT TRAIL', ALL: 'ALL AUDIT TRAILS', UNIFIED: 'UNIFIED AUDIT TRAIL',
};

const COVERS: Readonly<Record<TrailKind, readonly TrailKind[]>> = {
  AUD_STD: ['AUD_STD'], FGA_STD: ['FGA_STD'], DB_STD: ['AUD_STD', 'FGA_STD'], OS: ['OS'], XML: ['XML'],
  FILES: ['OS', 'XML'], ALL: ['AUD_STD', 'FGA_STD', 'OS', 'XML'], UNIFIED: ['UNIFIED'],
};

const PROPERTY_RANGES: Readonly<Partial<Record<PropertyKind, readonly [number, number]>>> = {
  OS_FILE_MAX_SIZE: [1, 2_000_000], OS_FILE_MAX_AGE: [1, 497], DB_DELETE_BATCH_SIZE: [100, 1_000_000],
  FILE_DELETE_BATCH_SIZE: [100, 1_000_000], CLEAN_UP_INTERVAL: [1, 999],
};

const PROPERTY_DEFAULTS: Readonly<Partial<Record<PropertyKind, number>>> = {
  OS_FILE_MAX_SIZE: 10000, OS_FILE_MAX_AGE: 5, DB_DELETE_BATCH_SIZE: 10000, FILE_DELETE_BATCH_SIZE: 1000,
};

const PROPERTY_LABEL: Readonly<Record<PropertyKind, string>> = {
  OS_FILE_MAX_SIZE: 'AUDIT FILE MAX SIZE', OS_FILE_MAX_AGE: 'AUDIT FILE MAX AGE', DB_DELETE_BATCH_SIZE: 'DB AUDIT CLEAN BATCH SIZE',
  FILE_DELETE_BATCH_SIZE: 'OS FILE CLEAN BATCH SIZE', CLEAN_UP_INTERVAL: 'DEFAULT CLEAN UP INTERVAL', AUDIT_TRAIL_WRITE_MODE: 'AUDIT WRITE MODE',
};

const PROPERTY_TRAILS: Readonly<Record<PropertyKind, readonly TrailKind[]>> = {
  OS_FILE_MAX_SIZE: ['OS', 'XML', 'UNIFIED'], OS_FILE_MAX_AGE: ['OS', 'XML', 'UNIFIED'], DB_DELETE_BATCH_SIZE: ['AUD_STD', 'FGA_STD'],
  FILE_DELETE_BATCH_SIZE: ['OS', 'XML'], CLEAN_UP_INTERVAL: ['AUD_STD', 'FGA_STD', 'OS', 'XML'], AUDIT_TRAIL_WRITE_MODE: ['UNIFIED'],
};

export type LocatedTrail = 'AUD_STD' | 'FGA_STD' | 'UNIFIED';
const LOCATED_TRAILS: readonly LocatedTrail[] = ['AUD_STD', 'FGA_STD', 'UNIFIED'];
const FACTORY_AUDIT_TABLESPACE = 'SYSAUX';
const QUEUED_WRITE_MODE = 'QUEUED WRITE MODE';

export interface PurgeJob {
  name: string;
  trail: TrailKind;
  intervalHours: number;
  useLastArchiveTimestamp: boolean;
  enabled: boolean;
}

export interface CleanEvent {
  trail: TrailKind;
  cleanupTime: Date;
  deleteCount: number;
  wasForced: boolean;
}

export interface AuditManagementPorts {
  tablespaceType(name: string): string | undefined;
  now(): Date;
  purge(trail: 'AUD_STD' | 'FGA_STD' | 'UNIFIED', before: Date | null): number;
  purgeFiles(extension: 'aud' | 'xml', before: Date | null): number;
  createJob(job: PurgeJob): void;
  dropJob(name: string): void;
  setJobEnabled(name: string, enabled: boolean): void;
  setJobInterval(name: string, intervalHours: number): void;
}

function failure(template: string, ...values: readonly (string | number)[]): OracleError {
  const message = oracleError(template, ...values);
  return new OracleError(oracleErrorCode(message), message);
}

export class AuditManagement {
  private readonly initialized = new Map<TrailKind, number>();
  private readonly properties = new Map<string, number>();
  private readonly lastArchive = new Map<TrailKind, Date>();
  private readonly locations = new Map<LocatedTrail, string>();
  private readonly jobs = new Map<string, PurgeJob>();
  private readonly events: CleanEvent[] = [];

  constructor(private readonly ports: AuditManagementPorts) {}

  static trailOf(text: string, routine: string, argument = 'audit_trail_type'): TrailKind {
    const symbol = text.trim().toUpperCase().replace(/^DBMS_AUDIT_MGMT\./, '');
    const byName = /^AUDIT_TRAIL_(AUD_STD|FGA_STD|DB_STD|OS|XML|FILES|ALL|UNIFIED)$/.exec(symbol);
    if (byName) return byName[1] as TrailKind;
    const byCode = (Object.keys(TRAIL_CODES) as TrailKind[]).find(k => String(TRAIL_CODES[k]) === symbol);
    if (byCode) return byCode;
    throw failure(ORACLE_ERRORS.ORA_46250, argument, routine);
  }

  static codeOf(trail: TrailKind): number {
    return TRAIL_CODES[trail];
  }

  static propertyOf(text: string, routine: string): PropertyKind {
    const symbol = text.trim().toUpperCase().replace(/^DBMS_AUDIT_MGMT\./, '');
    const names = Object.keys(PROPERTY_CODES) as PropertyKind[];
    const found = names.find(n => n === symbol || String(PROPERTY_CODES[n]) === symbol || (symbol === 'CLEANUP_INTERVAL' && n === 'CLEAN_UP_INTERVAL'));
    if (found) return found;
    throw failure(ORACLE_ERRORS.ORA_46250, 'audit_trail_property', routine);
  }

  initCleanup(trail: TrailKind, intervalHours: number): void {
    if (trail === 'UNIFIED') throw failure(ORACLE_ERRORS.ORA_46250, 'audit_trail_type', 'INIT_CLEANUP');
    if (!Number.isInteger(intervalHours) || intervalHours < 1 || intervalHours > 999) {
      throw failure(ORACLE_ERRORS.ORA_46251, 'default_cleanup_interval');
    }
    if (this.initialized.has(trail)) throw failure(ORACLE_ERRORS.ORA_46263);
    for (const covered of COVERS[trail]) if (this.initialized.has(covered) && COVERS[trail].length > 1) throw failure(ORACLE_ERRORS.ORA_46265);
    for (const other of this.initialized.keys()) {
      if (COVERS[other].length > 1 && COVERS[other].some(k => COVERS[trail].includes(k)) && other !== trail) throw failure(ORACLE_ERRORS.ORA_46265);
    }
    this.initialized.set(trail, intervalHours);
  }

  deinitCleanup(trail: TrailKind): void {
    if (trail === 'UNIFIED') throw failure(ORACLE_ERRORS.ORA_46250, 'audit_trail_type', 'DEINIT_CLEANUP');
    if (!this.initialized.has(trail)) throw failure(ORACLE_ERRORS.ORA_46258);
    this.initialized.delete(trail);
  }

  isCleanupInitialized(trail: TrailKind): boolean {
    if (trail === 'OS' || trail === 'XML' || trail === 'FILES') return true;
    if (trail === 'UNIFIED') return true;
    return COVERS[trail].every(k => this.initialized.has(k) || this.initialized.has(trail) || [...this.initialized.keys()].some(i => COVERS[i].includes(k)));
  }

  setLastArchiveTimestamp(trail: TrailKind, when: Date): void {
    if (trail === 'ALL' || trail === 'DB_STD' || trail === 'FILES') throw failure(ORACLE_ERRORS.ORA_46250, 'audit_trail_type', 'SET_LAST_ARCHIVE_TIMESTAMP');
    this.lastArchive.set(trail, when);
  }

  clearLastArchiveTimestamp(trail: TrailKind): void {
    if (trail === 'ALL' || trail === 'DB_STD' || trail === 'FILES') throw failure(ORACLE_ERRORS.ORA_46250, 'audit_trail_type', 'CLEAR_LAST_ARCHIVE_TIMESTAMP');
    this.lastArchive.delete(trail);
  }

  lastArchiveTimestamp(trail: TrailKind): Date | null {
    return this.lastArchive.get(trail) ?? null;
  }

  lastArchiveRows(): { trail: TrailKind; timestamp: Date }[] {
    return [...this.lastArchive.entries()].map(([trail, timestamp]) => ({ trail, timestamp }));
  }

  clean(trail: TrailKind, useLastArchiveTimestamp: boolean): void {
    const targets = COVERS[trail];
    if (trail !== 'UNIFIED' && trail !== 'OS' && trail !== 'XML' && trail !== 'FILES') {
      for (const target of targets) {
        if (!this.isInitializedFor(target)) throw failure(ORACLE_ERRORS.ORA_46258);
      }
    }
    let deleted = 0;
    for (const target of targets) {
      const before = useLastArchiveTimestamp ? (this.lastArchive.get(target) ?? null) : this.ports.now();
      const cutoff = useLastArchiveTimestamp ? before : new Date(this.ports.now().getTime() + 1);
      if (target === 'AUD_STD' || target === 'FGA_STD' || target === 'UNIFIED') deleted += this.ports.purge(target, cutoff);
      else deleted += this.ports.purgeFiles(target === 'OS' ? 'aud' : 'xml', cutoff);
    }
    if (trail !== 'UNIFIED') {
      this.events.push({ trail, cleanupTime: this.ports.now(), deleteCount: deleted, wasForced: !useLastArchiveTimestamp });
    }
  }

  private isInitializedFor(trail: TrailKind): boolean {
    return this.initialized.has(trail) || [...this.initialized.keys()].some(k => COVERS[k].includes(trail));
  }

  setLocation(trail: TrailKind, tablespace: string): void {
    const located = COVERS[trail].filter((kind): kind is LocatedTrail => (LOCATED_TRAILS as readonly TrailKind[]).includes(kind));
    if (located.length !== COVERS[trail].length) throw failure(ORACLE_ERRORS.ORA_38430, '');
    if (tablespace.trim() === '') throw failure(ORACLE_ERRORS.ORA_46250, 'AUDIT_TRAIL_LOCATION_VALUE');
    const type = this.ports.tablespaceType(tablespace);
    if (type === undefined) throw failure(ORACLE_ERRORS.ORA_46262, tablespace);
    if (type !== 'PERMANENT') throw failure(ORACLE_ERRORS.ORA_46390);
    for (const kind of located) this.locations.set(kind, tablespace.toUpperCase());
  }

  locationOf(trail: LocatedTrail): string {
    return this.locations.get(trail) ?? FACTORY_AUDIT_TABLESPACE;
  }

  setProperty(trail: TrailKind, property: PropertyKind, value: number): void {
    const range = PROPERTY_RANGES[property];
    if (range && (!Number.isInteger(value) || value < range[0] || value > range[1])) throw failure(ORACLE_ERRORS.ORA_46251, 'audit_trail_property_value');
    for (const target of COVERS[trail]) this.properties.set(`${target}|${property}`, value);
    if (property === 'CLEAN_UP_INTERVAL') for (const target of COVERS[trail]) this.initialized.set(target, value);
  }

  clearProperty(trail: TrailKind, property: PropertyKind, useDefault: boolean): void {
    if (property === 'CLEAN_UP_INTERVAL') throw failure(ORACLE_ERRORS.ORA_46257, 'CLEAN_UP_INTERVAL');
    if (property === 'AUDIT_TRAIL_WRITE_MODE') throw failure(ORACLE_ERRORS.ORA_46257, 'AUDIT_TRAIL_WRITE_MODE');
    for (const target of COVERS[trail]) {
      const fallback = PROPERTY_DEFAULTS[property];
      if (useDefault && fallback !== undefined) this.properties.set(`${target}|${property}`, fallback);
      else this.properties.delete(`${target}|${property}`);
    }
  }

  propertyValue(trail: TrailKind, property: PropertyKind): number | null {
    const key = `${COVERS[trail][0]}|${property}`;
    return this.properties.get(key) ?? PROPERTY_DEFAULTS[property] ?? null;
  }

  configRows(): { name: string; value: string; trail: TrailKind }[] {
    const rows: { name: string; value: string; trail: TrailKind }[] = LOCATED_TRAILS.map(trail => ({ name: 'DB AUDIT TABLESPACE', value: this.locationOf(trail), trail }));
    const addProperties = (unified: boolean): void => {
      for (const property of Object.keys(PROPERTY_DEFAULTS) as PropertyKind[]) {
        for (const trail of PROPERTY_TRAILS[property].filter(kind => (kind === 'UNIFIED') === unified)) {
          const value = this.properties.get(`${trail}|${property}`) ?? PROPERTY_DEFAULTS[property];
          if (value !== undefined) rows.push({ name: PROPERTY_LABEL[property], value: String(value), trail });
        }
      }
    };
    addProperties(false);
    rows.push({ name: PROPERTY_LABEL.AUDIT_TRAIL_WRITE_MODE, value: QUEUED_WRITE_MODE, trail: 'UNIFIED' });
    addProperties(true);
    for (const [trail, interval] of this.initialized) {
      rows.push({ name: PROPERTY_LABEL.CLEAN_UP_INTERVAL, value: String(interval), trail });
    }
    return rows;
  }

  createPurgeJob(trail: TrailKind, intervalHours: number, name: string, useLast: boolean): void {
    if (!Number.isInteger(intervalHours) || intervalHours < 1) throw failure(ORACLE_ERRORS.ORA_46251, 'audit_trail_purge_interval');
    const key = name.toUpperCase();
    if (this.jobs.has(key)) throw failure(ORACLE_ERRORS.ORA_46254, key);
    for (const existing of this.jobs.values()) {
      if (COVERS[existing.trail].some(k => COVERS[trail].includes(k))) throw failure(ORACLE_ERRORS.ORA_46252);
    }
    const job: PurgeJob = { name: key, trail, intervalHours, useLastArchiveTimestamp: useLast, enabled: true };
    this.jobs.set(key, job);
    this.ports.createJob(job);
  }

  dropPurgeJob(name: string): void {
    const key = name.toUpperCase();
    if (!this.jobs.delete(key)) throw failure(ORACLE_ERRORS.ORA_46255);
    this.ports.dropJob(key);
  }

  setPurgeJobStatus(name: string, enabled: boolean): void {
    const job = this.jobs.get(name.toUpperCase());
    if (!job) throw failure(ORACLE_ERRORS.ORA_46255);
    job.enabled = enabled;
    this.ports.setJobEnabled(job.name, enabled);
  }

  setPurgeJobInterval(name: string, intervalHours: number): void {
    const job = this.jobs.get(name.toUpperCase());
    if (!job) throw failure(ORACLE_ERRORS.ORA_46255);
    if (!Number.isInteger(intervalHours) || intervalHours < 1) throw failure(ORACLE_ERRORS.ORA_46251, 'audit_trail_purge_interval');
    job.intervalHours = intervalHours;
    this.ports.setJobInterval(job.name, intervalHours);
  }

  jobRows(): readonly PurgeJob[] { return [...this.jobs.values()]; }

  cleanEvents(): readonly CleanEvent[] { return this.events; }
}
