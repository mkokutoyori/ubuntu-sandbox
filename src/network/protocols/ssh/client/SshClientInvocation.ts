import { strerror } from '@/network/core/Errno';
import type { ISshLocalFs } from '../ISshLocalFs';
import { expandTilde } from '../SshPureUtils';
import { sshPathOfWindowsFileName, windowsPathOfSshPath } from '../localFs/WindowsSshLocalFs';
import { loadClientConfigOptions, SshClientSettings, type ClientConfigLocations } from './SshClientSettings';

export interface ClientPlatformLayout {
  readonly home: string;
  readonly profileDirectory: string;
  readonly localPathOf: (fileName: string) => string;
  readonly userConfig: string;
  readonly systemConfig: string;
  readonly systemKnownHosts: readonly string[];
}

export interface ClientInvocation {
  readonly flags: readonly string[];
  readonly target: string;
  readonly fs: ISshLocalFs;
  readonly localUser: string;
  readonly localHostName: string;
  readonly uid: number;
  readonly layout: ClientPlatformLayout;
  readonly cwd?: string;
}

export function linuxClientLayout(home: string): ClientPlatformLayout {
  return {
    home,
    profileDirectory: home,
    localPathOf: (fileName) => fileName,
    userConfig: `${home}/.ssh/config`,
    systemConfig: '/etc/ssh/ssh_config',
    systemKnownHosts: ['/etc/ssh/ssh_known_hosts', '/etc/ssh/ssh_known_hosts2'],
  };
}

export function windowsClientLayout(home: string): ClientPlatformLayout {
  return {
    home,
    profileDirectory: windowsPathOfSshPath(home),
    localPathOf: sshPathOfWindowsFileName,
    userConfig: `${home}/.ssh/config`,
    systemConfig: '/ProgramData/ssh/ssh_config',
    systemKnownHosts: ['/ProgramData/ssh/ssh_known_hosts', '/ProgramData/ssh/ssh_known_hosts2'],
  };
}

const COMMAND_LINE_OPTIONS: Readonly<Record<string, (value: string) => string | null>> = {
  l: (value) => `user ${value}`,
  p: (value) => `port ${value}`,
  i: (value) => `identityfile ${value}`,
  o: (value) => value,
  J: (value) => `proxyjump ${value}`,
};

const COMMAND_LINE_SWITCHES: Readonly<Record<string, string>> = {
  A: 'forwardagent yes',
  a: 'forwardagent no',
  q: 'loglevel quiet',
  v: 'loglevel debug1',
  '4': 'addressfamily inet',
  '6': 'addressfamily inet6',
  C: 'compression yes',
  T: 'requesttty no',
  t: 'requesttty yes',
  X: 'forwardx11 yes',
  Y: 'forwardx11trusted yes',
  x: 'forwardx11 no',
};

function commandLineOptions(flags: readonly string[]): { options: string[]; configFile: string | null } {
  const options: string[] = [];
  let configFile: string | null = null;
  for (let at = 0; at < flags.length; at += 1) {
    const flag = flags[at];
    if (!flag.startsWith('-') || flag.length !== 2) continue;
    const letter = flag[1];
    if (letter === 'F') { configFile ??= flags[at + 1] ?? null; at += 1; continue; }
    const withValue = COMMAND_LINE_OPTIONS[letter];
    if (withValue !== undefined) {
      const value = flags[at + 1];
      at += 1;
      if (value === undefined) continue;
      const option = withValue(value);
      if (option !== null) options.push(option);
      continue;
    }
    const switchOption = COMMAND_LINE_SWITCHES[letter];
    if (switchOption !== undefined) options.push(switchOption);
  }
  return { options, configFile };
}

/**
 * Short `ssh` options that consume a value — the character right after
 * the dash (`-p 22`, `-L spec`, `-o Name=val`, …). `-q` / `-Q` are
 * deliberately excluded: the simulator treats them as the quiet switch.
 */
export const SSH_VALUE_FLAGS = new Set(
  ['b', 'c', 'D', 'E', 'e', 'F', 'I', 'i', 'J', 'L', 'l', 'm', 'O', 'o', 'p', 'R', 's', 'S', 'W', 'w'],
);

/**
 * Walk argv: separate option flags from positionals (host, then remote
 * command tokens). Combined short-flag bundles (`-fNL`) are expanded into
 * their constituents, and a value-taking flag captures its argument
 * whether it is glued on (`-p22`) or a separate token (`-p 22`).
 *
 * Once the host token (the first positional) is found, everything after
 * it is the remote command — even tokens that look like options — which
 * matches OpenSSH semantics where flags after the host belong to the
 * remote shell, e.g. `ssh host sudo -l`.
 */
export function splitSshCommandLine(args: string[]): { positional: string[]; flags: string[] } {
  const positional: string[] = [];
  const flags: string[] = [];
  let hostFound = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (hostFound || !a.startsWith('-') || a === '-') {
      positional.push(a);
      hostFound = true;
      continue;
    }
    if (a.startsWith('--')) { flags.push(a); continue; }
    // Expand a bundle of short flags: `-fNL` → -f -N -L, `-p22` → -p 22.
    const chars = a.slice(1);
    for (let c = 0; c < chars.length; c++) {
      const ch = chars[c];
      flags.push('-' + ch);
      if (SSH_VALUE_FLAGS.has(ch)) {
        const glued = chars.slice(c + 1);
        flags.push(glued !== '' ? glued : (args[++i] ?? ''));
        break;
      }
    }
  }
  return { positional, flags };
}

export interface ClientFileCall {
  readonly flags: readonly string[];
  readonly fs: ISshLocalFs;
  readonly cwd: string;
}

export interface IdentityFileCall extends ClientFileCall {
  readonly layout: ClientPlatformLayout;
}

function typedFiles(flags: readonly string[], letter: string): Array<{ readonly file: string; readonly at: number }> {
  const found: Array<{ file: string; at: number }> = [];
  for (let at = 0; at < flags.length; at += 1) {
    if (flags[at].length !== 2 || flags[at][0] !== '-' || !SSH_VALUE_FLAGS.has(flags[at][1])) continue;
    at += 1;
    if (flags[at - 1][1] === letter && flags[at] !== undefined) found.push({ file: flags[at], at });
  }
  return found;
}

function identityPath(file: string, { fs, cwd, layout }: IdentityFileCall): string {
  return fs.normalizePath(layout.localPathOf(expandTilde(file, layout.profileDirectory)), cwd);
}

export function missingIdentityWarnings(call: IdentityFileCall, typed: readonly string[] = call.flags): string[] {
  const { flags, fs, layout } = call;
  return typedFiles(flags, 'i').flatMap(({ file, at }) => {
    const path = identityPath(file, call);
    if (fs.resolveInode(path) !== null) return [];
    return [`Warning: Identity file ${expandTilde(typed[at], layout.profileDirectory)} not accessible: ${fs.absenceOf?.(path) ?? strerror('ENOENT')}.`];
  });
}

export function configFileFailure({ flags, fs, cwd }: ClientFileCall, typed: readonly string[] = flags): string | null {
  const named = typedFiles(flags, 'F')[0];
  if (named === undefined || named.file === 'none') return null;
  const path = fs.normalizePath(named.file, cwd);
  const refusal = fs.readRefusal?.(path) ?? (fs.readFile(path) === null ? strerror('ENOENT') : null);
  return refusal === null ? null : `Can't open user config file ${typed[named.at]}: ${refusal}`;
}

export function resolveClientInvocation(invocation: ClientInvocation): SshClientSettings {
  const at = invocation.target.lastIndexOf('@');
  const typedHost = at >= 0 ? invocation.target.slice(at + 1) : invocation.target;
  const typedUser = at >= 0 ? invocation.target.slice(0, at) : null;
  const { flags, fs, layout, cwd = layout.home } = invocation;
  const absent = new Set(typedFiles(flags, 'i').filter(({ file }) => fs.resolveInode(identityPath(file, { flags, fs, cwd, layout })) === null).map(({ at }) => at));
  const { options, configFile } = commandLineOptions(flags.filter((_, index) => !absent.has(index) && !absent.has(index + 1)));
  const commandLine = typedUser === null ? options : [`user ${typedUser}`, ...options];
  const cliUser = commandLine.find((line) => line.startsWith('user '))?.slice('user '.length).trim();
  const locations: ClientConfigLocations = {
    userConfig: invocation.layout.userConfig,
    systemConfig: invocation.layout.systemConfig,
    explicitConfig: configFile === null ? null : fs.normalizePath(configFile, cwd),
  };
  const fromFiles = loadClientConfigOptions(
    invocation.fs,
    locations,
    { originalHost: typedHost, user: cliUser ?? invocation.localUser, localUser: invocation.localUser },
    invocation.layout.home,
  );
  return SshClientSettings.resolve([...commandLine, ...fromFiles], {
    home: invocation.layout.home,
    profileDirectory: invocation.layout.profileDirectory,
    localPathOf: invocation.layout.localPathOf,
    localUser: invocation.localUser,
    localHostName: invocation.localHostName,
    typedHost,
    defaultUser: invocation.localUser,
    uid: invocation.uid,
    systemKnownHosts: invocation.layout.systemKnownHosts,
  });
}
