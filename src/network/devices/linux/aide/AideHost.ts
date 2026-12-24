import type { SyslogFacilityName } from '@/network/syslog/types';
import type { AccountNames } from '../acl/AclText';
import type { VirtualFileSystem } from '../VirtualFileSystem';

export interface ExecutedProgram {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number;
}

export interface AideHost {
  readonly vfs: VirtualFileSystem;
  readonly names: AccountNames;
  readonly uid: number;
  readonly gid: number;
  readonly cwd: string;
  readonly home: string | null;
  readonly hostname: string;
  readonly timezone: string | undefined;
  readonly input: string;
  nowMs(): number;
  readRefusal(path: string): string | null;
  writeRefusal(path: string): string | null;
  runProgram(path: string, environment: Readonly<Record<string, string>>): ExecutedProgram;
  syslog(facility: SyslogFacilityName, message: string): void;
  auditIntegrityFailure(message: string): void;
}
