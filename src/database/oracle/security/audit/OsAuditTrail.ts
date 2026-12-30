import { osAuditFileHeader, osAuditFileName, type AuditProcessIdentity, type OsAuditRecord } from './OsAuditFile';
import { SyslogLevel } from './SyslogLevel';

const AUDIT_IDENT = 'Oracle Audit';
const UNIFIED_AUDIT_IDENT = 'Oracle Unified Audit';

export interface OsAuditProcess {
  readonly spid: number;
  readonly orapid: number;
  readonly image: string;
  readonly beforeMount?: boolean;
}

export interface OsAuditTrailHost {
  directory(): string;
  identity(process: OsAuditProcess): AuditProcessIdentity;
  wallNow(): Date;
  append(path: string, text: string, created: boolean): void;
  stamp(): string;
  parameter(name: string): string | undefined;
  sendToSyslog(level: SyslogLevel, ident: string, spid: number, message: string): void;
}

export class OsAuditTrail {
  private readonly files = new Map<string, string>();
  private readonly unifiedFacility = new Map<number, SyslogLevel>();
  private gathered: Map<string, string[]> | null = null;

  constructor(private readonly host: OsAuditTrailHost, private readonly random: () => number = Math.random) {}

  gatheringRecords(work: () => void): void {
    if (this.gathered !== null) {
      work();
      return;
    }
    this.gathered = new Map();
    try {
      work();
    } finally {
      const gathered = this.gathered;
      this.gathered = null;
      for (const [path, records] of gathered) this.host.append(path, records.join(''), false);
    }
  }

  append(process: OsAuditProcess, record: OsAuditRecord): void {
    const level = this.levelOf('audit_syslog_level');
    if (level !== null) {
      const opened = this.unifiedFacility.get(process.spid);
      for (const message of record.syslogMessages()) {
        this.host.sendToSyslog(opened ? level.withFacilityOf(opened) : level, opened ? UNIFIED_AUDIT_IDENT : AUDIT_IDENT, process.spid, message);
      }
      return;
    }
    this.appendToFile(process, record.fileText(this.host.stamp()));
  }

  sendUnified(spid: number, message: () => string): void {
    const level = this.levelOf('unified_audit_systemlog');
    if (level === null) return;
    this.unifiedFacility.set(spid, level);
    this.host.sendToSyslog(level, UNIFIED_AUDIT_IDENT, spid, message());
  }

  private levelOf(parameter: string): SyslogLevel | null {
    return SyslogLevel.parse(this.host.parameter(parameter) ?? '');
  }

  private appendToFile(process: OsAuditProcess, record: string): void {
    const key = `${process.spid}:${process.orapid}`;
    const existing = this.files.get(key);
    if (existing !== undefined) {
      if (this.gathered === null) this.host.append(existing, record, false);
      else if (!this.gathered.get(existing)?.push(record)) this.gathered.set(existing, [record]);
      return;
    }
    const identity = this.host.identity(process);
    const path = `${this.host.directory()}/${osAuditFileName(identity.instanceName, process.spid, this.host.wallNow(), this.random)}`;
    this.files.set(key, path);
    this.host.append(path, osAuditFileHeader(path, identity) + record, true);
  }

  close(spid: number): void {
    this.unifiedFacility.delete(spid);
    for (const key of [...this.files.keys()]) {
      if (key.startsWith(`${spid}:`)) this.files.delete(key);
    }
  }
}

export function sysOperationsAudited(instance: { getParameter(name: string): string | undefined }): boolean {
  return String(instance.getParameter('audit_sys_operations') ?? 'TRUE').toUpperCase() !== 'FALSE';
}
