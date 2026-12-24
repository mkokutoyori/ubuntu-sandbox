import { WINDOWS_OPENSSH_SSH_CONFIG } from '@/network/protocols/ssh/client/WindowsSshClientConfigFile';
import { WINDOWS_OPENSSH_SSHD_CONFIG } from '@/network/protocols/ssh/server/WindowsSshdConfigFile';
import { sshPathOfWindowsFileName } from '@/network/protocols/ssh/localFs/WindowsSshLocalFs';
import { accountNameOf } from './PrincipalName';
import { grantsRight, type AceInheritFlag, type WinACE, type WindowsFileSystem } from './WindowsFileSystem';

export const WINDOWS_OPENSSH_DIRECTORY = 'C:\\ProgramData\\ssh';

const CONTAINER: readonly AceInheritFlag[] = ['OI', 'CI'];

const FULL_CONTROL: readonly WinACE[] = ['NT AUTHORITY\\SYSTEM', 'BUILTIN\\Administrators'].map((principal) => (
  { principal, type: 'allow', permissions: ['FullControl'], inherit: CONTAINER }));

const READ_FOR_USERS: WinACE = {
  principal: 'NT AUTHORITY\\Authenticated Users', type: 'allow', permissions: ['ReadAndExecute', 'Read', 'Execute'], inherit: CONTAINER,
};

export function createOpenSshDirectories(fs: WindowsFileSystem): void {
  const create = (path: string, acl: readonly WinACE[]): void => {
    if (fs.exists(path)) return;
    fs.mkdirp(path);
    fs.setAclProtection(path, true);
    for (const ace of acl) fs.addACE(path, { ...ace });
  };
  create(WINDOWS_OPENSSH_DIRECTORY, [...FULL_CONTROL, READ_FOR_USERS]);
  create(`${WINDOWS_OPENSSH_DIRECTORY}\\logs`, FULL_CONTROL);
}

const TRUSTED_WRITERS: ReadonlySet<string> = new Set(['administrators', 'system', 'trustedinstaller']);

export interface InsecureKeyFile { readonly principal: string | null }

export function insecureKeyFile(fs: WindowsFileSystem, path: string, user: string): InsecureKeyFile | null {
  const trusted = (principal: string): boolean => {
    const name = accountNameOf(principal);
    return TRUSTED_WRITERS.has(name) || name === accountNameOf(user);
  };
  if (!trusted(fs.getOwner(path))) return { principal: null };
  const writable = fs.aclOf(path).find((ace) => ace.type === 'allow' && !trusted(ace.principal) && grantsRight(ace.permissions, 'write'));
  return writable === undefined ? null : { principal: writable.principal };
}

export function seedWindowsOpenSshFiles(fs: WindowsFileSystem): void {
  createOpenSshDirectories(fs);
  const seed = (name: string, text: string): void => {
    const path = `${WINDOWS_OPENSSH_DIRECTORY}\\${name}`;
    if (!fs.exists(path)) fs.createFile(path, text);
  };
  seed('ssh_config', WINDOWS_OPENSSH_SSH_CONFIG);
  seed('sshd_config', WINDOWS_OPENSSH_SSHD_CONFIG);
}

export function posixClientFlags(flags: readonly string[]): string[] {
  const converted: string[] = [];
  for (let at = 0; at < flags.length; at += 1) {
    converted.push(flags[at]);
    if (flags[at] === '-F' && flags[at + 1] !== undefined) {
      at += 1;
      converted.push(sshPathOfWindowsFileName(flags[at]));
    }
  }
  return converted;
}
