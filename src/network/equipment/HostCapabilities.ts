/**
 * Segregated host capability interfaces (formerly lying stubs on Equipment).
 * Hosts declare what they implement; consumers use optional calls
 * (`device.canSudo?.() ?? false`) or the type guards below.
 */

import type { LinuxShellSession } from '@/network/devices/linux/shell/LinuxShellSession';
import type { ClientFiles } from '@/database/oracle/commands/ClientFiles';
import type { Equipment } from './Equipment';
import type { SshKeygenTerminal } from '@/network/protocols/ssh/SshKeygenCommand';
import type { OsSecurityContext } from '@/database/oracle/security/types';

/** Validates <user, password> against the device's local credential store. */
export interface CredentialAuthenticator {
  checkPassword(username: string, password: string): boolean;
}

/** Local user-account management (Linux / Windows hosts). */
export interface UserAccountHost extends CredentialAuthenticator {
  setUserPassword(username: string, password: string): void;
  userExists(username: string): boolean;
}

/** Shell identity and su/sudo session semantics (POSIX-like hosts). */
export interface ShellIdentityHost {
  getCurrentUser(): string;
  getCurrentUid(): number;
  canSudo(): boolean;
}

/** Editable filesystem surface for terminal editors and the Oracle FS sync. */
export interface FileEditorHost {
  getCwd(): string;
  resolveAbsolutePath(path: string): string;
  readFileForEditor(path: string): string | null;
  writeFileFromEditor(path: string, content: string): boolean;
  makeDirectoryAsOracle(path: string): boolean;
}

export interface ClientProgram {
  readonly pid: number;
  readonly name: string;
  readonly user: string;
}

export interface ClientProcess {
  readonly pid: number;
  run<T>(work: () => T): T;
  end(exitCode: number): void;
}

export interface OracleClientHost {
  startClientProcess(command: string, user?: string): ClientProcess;
  clientProgram(): ClientProgram | null;
  oracleCaller(program: string, user?: string): OsSecurityContext;
  oracleClientFiles(session?: LinuxShellSession): ClientFiles;
}

/** An Equipment that MAY expose host capabilities. */
export type HostCapableDevice = Equipment &
  Partial<UserAccountHost & ShellIdentityHost & FileEditorHost & OracleClientHost>;

const hasFn = (obj: unknown, name: string): boolean =>
  typeof (obj as Record<string, unknown> | null)?.[name] === 'function';

export function isCredentialAuthenticator(dev: unknown): dev is CredentialAuthenticator {
  return hasFn(dev, 'checkPassword');
}

export function isUserAccountHost(dev: unknown): dev is UserAccountHost {
  return hasFn(dev, 'checkPassword')
    && hasFn(dev, 'setUserPassword')
    && hasFn(dev, 'userExists');
}

export function isShellIdentityHost(dev: unknown): dev is ShellIdentityHost {
  return hasFn(dev, 'getCurrentUser')
    && hasFn(dev, 'getCurrentUid')
    && hasFn(dev, 'canSudo');
}

export function isFileEditorHost(dev: unknown): dev is FileEditorHost {
  return hasFn(dev, 'getCwd')
    && hasFn(dev, 'resolveAbsolutePath')
    && hasFn(dev, 'readFileForEditor')
    && hasFn(dev, 'writeFileFromEditor');
}

export interface SshKeygenCapableHost {
  runSshKeygenInteractive(args: readonly string[], terminal: SshKeygenTerminal): Promise<number>;
}

export function isSshKeygenCapableHost(dev: unknown): dev is SshKeygenCapableHost {
  return hasFn(dev, 'runSshKeygenInteractive');
}

/**
 * Le nombre de ports CONSOLE physiques du chassis. Un routeur ou un
 * commutateur en a exactement un ; un hote (Linux, Windows) a plusieurs
 * consoles virtuelles et n'implemente pas cette capacite.
 */
export interface ConsolePortHost {
  consoleLineCount(): number;
}

export interface PackedTextsHost {
  readPackedTextsAhead(): Promise<void>;
}

export function isPackedTextsHost(dev: unknown): dev is PackedTextsHost {
  return hasFn(dev, 'readPackedTextsAhead');
}

export function isConsolePortHost(dev: unknown): dev is ConsolePortHost {
  return hasFn(dev, 'consoleLineCount');
}

export function consolePortUnique(dev: unknown): boolean {
  return isConsolePortHost(dev) && dev.consoleLineCount() === 1;
}
