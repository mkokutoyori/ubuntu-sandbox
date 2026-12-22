import { osAuditFileHeader, osAuditFileName, type AuditProcessIdentity } from './OsAuditFile';

export interface OsAuditProcess {
  readonly spid: number;
  readonly orapid: number;
  readonly image: string;
}

export interface OsAuditTrailHost {
  directory(): string;
  identity(process: OsAuditProcess): AuditProcessIdentity;
  wallNow(): Date;
  append(path: string, text: string, created: boolean): void;
}

export class OsAuditTrail {
  private readonly files = new Map<string, string>();

  constructor(private readonly host: OsAuditTrailHost, private readonly random: () => number = Math.random) {}

  append(process: OsAuditProcess, record: string): void {
    const key = `${process.spid}:${process.orapid}`;
    const existing = this.files.get(key);
    if (existing !== undefined) {
      this.host.append(existing, record, false);
      return;
    }
    const identity = this.host.identity(process);
    const path = `${this.host.directory()}/${osAuditFileName(identity.instanceName, process.spid, this.host.wallNow(), this.random)}`;
    this.files.set(key, path);
    this.host.append(path, osAuditFileHeader(path, identity) + record, true);
  }

  close(spid: number): void {
    for (const key of [...this.files.keys()]) {
      if (key.startsWith(`${spid}:`)) this.files.delete(key);
    }
  }
}

export function sysOperationsAudited(instance: { getParameter(name: string): string | undefined }): boolean {
  return String(instance.getParameter('audit_sys_operations') ?? 'TRUE').toUpperCase() !== 'FALSE';
}
