import type { AccountNames } from './AclText';
import type { AclWalkHost } from './AclWalk';
import type { LinuxUserManager } from '../LinuxUserManager';

export const ACL_VERSION = '2.3.1';

export function aclAccountNames(users: LinuxUserManager): AccountNames {
  return {
    userName: (uid) => users.getUserByUid(uid)?.username ?? null,
    groupName: (gid) => users.getGroupByGid(gid)?.name ?? null,
    uidOf: (name) => users.getUser(name)?.uid ?? null,
    gidOf: (name) => users.getGroup(name)?.gid ?? null,
  };
}

export interface AclCommandHost extends AclWalkHost {
  readonly names: AccountNames;
  readonly uid: number;
  readonly stdoutIsTerminal: boolean;
  readFile(path: string): { readonly text: string } | { readonly refusal: string };
}

export interface AclCommandResult {
  readonly output: string;
  readonly stderr: string;
  readonly interleaved: string;
  readonly exitCode: number;
}

export class AclStreams {
  private stdout = '';
  private stderr = '';
  private both = '';

  out(line: string): void { this.stdout += `${line}\n`; this.both += `${line}\n`; }
  err(line: string): void { this.stderr += `${line}\n`; this.both += `${line}\n`; }

  result(exitCode: number): AclCommandResult {
    return { output: this.stdout, stderr: this.stderr, interleaved: this.both, exitCode };
  }
}

export function inputLines(text: string): string[] {
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  return lines;
}
