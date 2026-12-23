/**
 * LinuxSshClient — outbound `ssh user@host` simulation.
 *
 * Bridges the local shell, the topology lookup, and the remote SSH
 * server's reactive state. Replaces the hardcoded "Connection refused"
 * with real behavior:
 *
 *   1. Resolve the destination through the simulated topology.
 *   2. Ask the remote device whether its `ssh` service is active
 *      (via {@link OSFeatureGate}, the cross-OS gating utility).
 *   3. Consult `/etc/ssh/sshd_config` for PermitRootLogin.
 *   4. On accept, write to the remote's /var/log/auth.log so the
 *      audit trail is coherent.
 *
 * Used identically by `LinuxPC` and `LinuxServer` — both expose
 * inbound SSH, so the client logic is shared rather than duplicated.
 */

import { connectionClosedLine } from '@/terminal/ssh/remoteTerminal';
import { installedVersionIn } from '../packages/PackageState';
import { ubuntuOpenSshRelease } from '../../../protocols/ssh/OpenSshRelease';
import { compareAndRecordHostKey, type KnownHostsVfs } from '../../../protocols/ssh/hostkey/HostKeyChangedWarning';
import { simulationDate, simulationNowMs } from '@/network/core/SystemClock';

import { parseStrictHostKeyChecking, type StrictHostKeyChecking } from '../../../protocols/ssh/SshConnectOptions';
import { findHostByAddress, isPathReachable } from './HostLookup';
import type { ExecChannelOptions } from '../../../protocols/ssh/channels/ISshChannel';
import { sshUnreachableReason, wireReachOutcome } from '@/terminal/ssh/wireSshLogin';
import { OPENSSH_SSH, sshWireFailureLine } from '@/terminal/ssh/sshDialect';
import { sshReplyWithoutSession } from '@/network/protocols/ssh/SshClientCommandLine';
import { unprotectedPrivateKeyWarning } from '@/network/protocols/ssh/PrivateKeyPermissions';
import { OPENSSH_UBUNTU_22_04 } from '@/network/protocols/ssh/OpenSshRelease';
import { IPAddress } from '../../../core/types';
import { parseDialAddress } from '../../../tcp/dial';
import type { TcpWireOutcome } from '../../../tcp/types';
import { type SshHostKeyType } from './SshKnownHostEntry';
import { SshPortForward } from './SshPortForward';
import type { AccountLifecycleVerdict, AuthMethodType } from '@/network/protocols/ssh/auth/ISshAuthMethod';
import {
  OPENSSH_DEFAULT_IDENTITY_FILES,
  OPENSSH_USERAUTH_METHODS,
  sshClientAlgorithms,
  sshClientAuthentication,
  type SshClientAuthentication,
} from '@/network/protocols/ssh/SshConnectOptions';
import { sshOptionValues } from '@/network/protocols/ssh/SshClientCommandLine';
import { PortNumber } from '@/network/core/ports/PortNumber';
import { everySshOption, firstSshOption, sshFlag } from '@/network/protocols/ssh/SshClientOptions';
import type { SshForwardingTable } from './SshForwardingTable';
import type { TcpStack } from '../../../tcp/TcpStack';
import type { SshSession } from '../../../protocols/ssh/session/SshSession';
import type { SshAgent } from '../../../protocols/ssh/SshAgent';
import { fmtHumanDate } from '../LinuxLogManager';
import type { LinuxMachine } from '../../LinuxMachine';
import { isSshExecTarget, type SshExecTarget } from '../../../protocols/ssh/server/SshExecTarget';
import type { ISshLocalFs } from '../../../protocols/ssh/ISshLocalFs';
import { linuxClientLayout, missingIdentityWarnings, resolveClientInvocation, splitSshCommandLine, type ClientInvocation } from '../../../protocols/ssh/client/SshClientInvocation';
import type { SshAlgorithmPreferences } from '../../../protocols/ssh/transport/SshTransport';
import type { NegotiatedAlgorithms } from '../../../protocols/ssh/transport/SshKexInit';
import { OPENSSH_UBUNTU_CLIENT_VERSION, SSH_SERVER_IDENTIFICATION } from '../../../protocols/ssh/serverIdentification';
import { SshKnownHostsFile } from '../../../protocols/ssh/SshKnownHostsFile';
import type { CrossVendorSshHost } from '../../../protocols/ssh/server/CrossVendorSshHost';
import { SshConnectionRequest } from '../../../protocols/ssh/server/SshConnectionRequest';
import { authorizedKeyAdmits, parseAuthorizedKeysLine, sshWildcardMatches, type AuthorizedKey } from '../../../protocols/ssh/SshPureUtils';
import { proxyJumpRoute } from '../../../protocols/ssh/client/ProxyJumpRoute';
import type { SshClientSettings } from '../../../protocols/ssh/client/SshClientSettings';
import type { WrittenChunk } from '@/bash/runtime/OutputLog';
import type { JumpHop } from './SshProxyJump';
import { localListenerFailure, NO_LOCAL_FORWARDING, remoteForwardReport } from '../../../protocols/ssh/ForwardOpening';

/** The four-tuple of a TCP handshake the SSH client performed. */
export interface SshConnectionTuple {
  localIp: string;
  peerIp: string;
  peerPort: number;
}

export interface SshClientOutcome {
  output: string;
  stderr?: string;
  interleaved?: string;
  chunks?: readonly WrittenChunk[];
  exitCode: number;
}

export interface RelayedCommand {
  readonly output: string;
  readonly stderr?: string;
  readonly chunks?: readonly WrittenChunk[];
  readonly exitCode: number;
}

export interface SshClientResult {
  output: string;
  stderr?: string;
  chunks?: readonly WrittenChunk[];
  exitCode: number;
  /**
   * Set once the TCP handshake reached a live sshd. Lets the caller
   * record the connection for `tcpdump` / socket accounting.
   */
  connection?: SshConnectionTuple;
  /**
   * Set when an outbound SYN was sent toward `peerIp:peerPort` but the
   * handshake never completed because a transit ACL dropped it. Lets the
   * caller log the lone SYN so `tcpdump` shows the same trace a real
   * client gets when a Cisco extended ACL eats the packet.
   */
  droppedSyn?: SshConnectionTuple;
}

export interface SshClientOpts {
  /** argv passed to `ssh` (excluding the verb itself). */
  args: string[];
  /**
   * The machine running `ssh`. The target is resolved by walking the
   * cable plant from here (docs/PRD-Frame-Only-Refactor.md P6).
   */
  sourceDevice?: object | null;
  /** Local hostname for the line written to auth.log on success. */
  sourceHostname: string;
  /** Local IP — appears as the "from" field in the remote auth.log. */
  sourceIp: string;
  /** Local user invoking ssh (defaults to "root"). */
  sourceUser: string;
  /** Local VFS — needed to read/write ~/.ssh/known_hosts. */
  localVfs?: {
    readFile: (p: string) => string | null;
    writeFile: (p: string, c: string, uid: number, gid: number, umask: number) => void;
    resolveInode?: (p: string, followSymlinks?: boolean) => { uid: number; gid: number; permissions: number } | null;
    mkdirp?: (p: string, perm: number, uid: number, gid: number) => boolean;
  };
  /** Home dir for the source user (resolves the path of ~/.ssh/known_hosts). */
  sourceHome?: string;
  sourceUid?: number;
  sourceGid?: number;
  resolveName?: (name: string) => string | null;
  /**
   * Shell environment of the `ssh` invocation (exported variables plus
   * `VAR=val` prefix assignments). Drives SendEnv/AcceptEnv forwarding.
   */
  callerEnv?: Record<string, string>;
  execRelay?: (
    command: string, env: Record<string, string>,
  ) => { output: string; exitCode: number } | null;
  wireAuthenticated?: boolean;
  wireMethod?: string;
  wireAuthRefused?: boolean;
  wireDenial?: string;
  wireOutcome?: TcpWireOutcome;
  shellRelay?: () => { output: string; exitCode: number } | null;
  /**
   * Client-side messages produced BEFORE authentication — the
   * known-hosts notice above all. OpenSSH writes them first, ahead of
   * the server's login banner, so they cannot travel inside the relayed
   * session's output.
   */
  wireNotices?: readonly string[];
  /**
   * The local machine's port-forwarding table — `-L` / `-D` listeners are
   * bound here so the tunnel surfaces through `ss` / `netstat`.
   */
  localForwarding?: SshForwardingTable;
  forwardingSession?: ForwardingSession;
  clientProcess?: () => number;
  wirePeerIp?: string;
  /**
   * The local machine's ssh-agent — when `-A` (agent forwarding) is used,
   * its identities are exposed to the remote command for its duration.
   */
  localAgent?: SshAgent;
  /**
   * Password offered to the remote (heredoc / piped stdin or `sshpass -p`).
   * When set, the simulator's password-auth path validates it against the
   * remote userMgr's checkPassword and emits an `auth_failure` event on
   * mismatch — that's what wires the brute-force detection chain
   * end-to-end.
   */
  offeredPassword?: string;
}

const RE_USERHOST = /^(?:([\w.-]+)@)?([\w.:-]+)$/;

function deniedLine(user: string, host: string, methods: readonly string[] | string | null): string {
  const list = methods === null ? 'publickey,password' : typeof methods === 'string' ? methods : methods.join(',');
  return `${user}@${host}: Permission denied (${list}).`;
}



function clientOption(args: string[], name: string): string | null {
  const value = firstSshOption(sshOptionValues(args), name.toLowerCase());
  return value === undefined ? null : (value.split(/\s+/)[0] ?? '').toLowerCase();
}










// ─── SendEnv / AcceptEnv environment forwarding ─────────────────────

/** OpenSSH ships these in the stock ssh_config / sshd_config. */
const DEFAULT_ENV_PATTERNS: readonly string[] = ['LANG', 'LC_*'];

/** Match an environment variable name against a glob pattern set. */
function envNameMatches(name: string, patterns: readonly string[]): boolean {
  return patterns.some((p) => sshWildcardMatches(p, name));
}

/** Collect every value of a directive from an sshd_config / ssh_config blob. */
function collectDirective(content: string, name: string): string[] {
  const out: string[] = [];
  const re = new RegExp(`^\\s*${name}\\s+(.+)$`, 'i');
  for (const line of content.split('\n')) {
    const m = re.exec(line.trim());
    if (m) out.push(...m[1].trim().split(/\s+/).filter(Boolean));
  }
  return out;
}

function clientSendEnvPatterns(opts: SshClientOpts, flags: string[]): string[] {
  const requested = everySshOption(sshOptionValues(flags), 'sendenv')
    .flatMap((value) => value.split(/\s+/).filter(Boolean));
  const configured = opts.localVfs
    ? collectDirective(opts.localVfs.readFile(`${opts.sourceHome ?? '/root'}/.ssh/config`) ?? '', 'SendEnv')
    : [];
  const patterns: string[] = [];
  for (const entry of [...requested, ...configured, ...DEFAULT_ENV_PATTERNS]) {
    if (!entry.startsWith('-')) {
      patterns.push(entry);
      continue;
    }
    for (let i = patterns.length - 1; i >= 0; i--) {
      if (envNameMatches(patterns[i], [entry.slice(1)])) patterns.splice(i, 1);
    }
  }
  return patterns;
}



export const NO_TERMINAL_ON_STDIN = 'Pseudo-terminal will not be allocated because stdin is not a terminal.';

export function readsNothing(args: string[]): boolean {
  const { flags } = splitSshCommandLine(args);
  return flags.includes('-n') || flags.includes('-f');
}

export function runsPipedScripts(serverIdentification: string | null): boolean {
  return serverIdentification !== null && /OpenSSH/i.test(serverIdentification) && !/windows/i.test(serverIdentification);
}

function terminalWish(flags: readonly string[]): 'none' | 'asked' | 'forced' {
  if (flags.includes('-T')) return 'none';
  const asked = flags.filter((flag) => flag === '-t').length;
  if (flags.includes('-tt') || asked > 1) return 'forced';
  return asked === 1 ? 'asked' : 'none';
}

export function terminalRefusedByStdin(args: string[], withoutCommand: boolean, piped: boolean): boolean {
  const { flags } = splitSshCommandLine(args);
  if (!piped || flags.includes('-T') || flags.includes('-q')) return false;
  const wish = terminalWish(flags);
  return wish === 'asked' || (withoutCommand && wish === 'none');
}

export function execChannelOptionsFor(opts: SshClientOpts, args: string[], piped = false): ExecChannelOptions {
  const { flags } = splitSshCommandLine(args);
  const callerEnv = opts.callerEnv ?? {};
  const send = clientSendEnvPatterns(opts, flags);
  const environment = new Map<string, string>();
  for (const [name, value] of Object.entries(callerEnv)) {
    if (envNameMatches(name, send)) environment.set(name, value);
  }
  const wish = terminalWish(flags);
  const wantsTty = wish === 'forced' || (wish === 'asked' && !piped);
  return {
    environment,
    ...(wantsAgentForwarding(flags) ? { forwardAgent: true } : {}),
    ...(wantsTty
      ? {
        pty: {
          term: callerEnv['TERM'] ?? 'xterm',
          columns: Number(callerEnv['COLUMNS'] ?? 80) || 80,
          rows: Number(callerEnv['LINES'] ?? 24) || 24,
        },
      }
      : {}),
  };
}

/** Extract -p <port> from argv (default 22). */
export interface WireExecTarget {
  host: string;
  user: string;
  port: number;
  identities: string[];
  certificateFiles: string[];
  revokedHostKeys?: string;
  command: string;
  commandWords: string[];
  holdOnly: boolean;
  forksToBackground: boolean;
  forwardAgent: boolean;
  stdioForward: StdioForwardSpec | null;
  proxyCommand: string | null;
  jumps: readonly JumpHop[];
  jumpLoop?: string;
  strict: StrictHostKeyChecking;
  authentication: SshClientAuthentication;
  algorithms: SshAlgorithmPreferences;
  knownHosts: { readonly user: readonly string[]; readonly global: readonly string[] };
  hashKnownHosts: boolean;
  identitiesOnly: boolean;
  identityWarnings: string[];
}

export type StdioForwardSpec =
  | { readonly kind: 'target'; readonly host: string; readonly port: number }
  | { readonly kind: 'invalid'; readonly spec: string };

function stdioForwardOf(flags: string[]): StdioForwardSpec | null {
  const at = flags.indexOf('-W');
  if (at < 0) return null;
  const spec = flags[at + 1] ?? '';
  const match = /^(?:\[([^\]]+)\]|([^:\[\]]+)):(\d+)$/.exec(spec);
  const port = match === null ? NaN : Number(match[3]);
  if (match === null || !PortNumber.isValid(port)) return { kind: 'invalid', spec };
  return { kind: 'target', host: match[1] ?? match[2], port };
}

function proxyCommandOf(optionValues: readonly string[]): string | null {
  const value = firstSshOption(optionValues, 'proxycommand');
  const jump = optionValues.findIndex((line) => /^\s*proxyjump[\s=]/i.test(line));
  const command = optionValues.findIndex((line) => /^\s*proxycommand[\s=]/i.test(line));
  if (jump >= 0 && (command < 0 || jump < command)) return null;
  return value === undefined || value.toLowerCase() === 'none' ? null : value;
}

export function wantsAgentForwarding(flags: string[]): boolean {
  if (flags.includes('-a')) return false;
  return flags.includes('-A') || sshFlag(clientOption(flags, 'ForwardAgent') ?? '') === true;
}

export function wireExecTarget(
  args: string[],
  vfs: ISshLocalFs,
  cwd: string,
  defaultUser: string,
  home = '/root',
  uid = 1000,
  defaultStrict: StrictHostKeyChecking = 'accept-new',
): WireExecTarget | null {
  const { positional, flags } = splitSshCommandLine(args);
  const target = positional[0];
  if (target === undefined) return null;
  const at = target.indexOf('@');
  const typedHost = at >= 0 ? target.slice(at + 1) : target;
  if (typedHost === '') return null;
  const invocation: ClientInvocation = {
    flags, target, fs: vfs, localUser: defaultUser, localHostName: 'localhost', uid, layout: linuxClientLayout(home),
  };
  const settings = resolveClientInvocation(invocation);
  const route = proxyJumpRoute(invocation, settings);
  return {
    ...wireHopOf(settings, vfs, cwd, defaultStrict),
    command: joinRemoteCommand(positional.slice(1)),
    commandWords: positional.slice(1),
    holdOnly: flags.includes('-N'),
    forksToBackground: flags.includes('-f'),
    forwardAgent: settings.forwardAgent,
    stdioForward: stdioForwardOf(flags),
    proxyCommand: proxyCommandOf(settings.optionValues),
    jumps: route.kind === 'loop' ? [] : route.hops.map((hop) => wireHopOf(hop, vfs, cwd, defaultStrict)),
    ...(route.kind === 'loop' ? { jumpLoop: route.message } : {}),
  };
}

type WireHopSettings = Pick<WireExecTarget,
  'host' | 'user' | 'port' | 'identities' | 'certificateFiles' | 'revokedHostKeys' | 'strict' | 'authentication'
  | 'algorithms' | 'knownHosts' | 'hashKnownHosts' | 'identitiesOnly' | 'identityWarnings'>;

function wireHopOf(
  settings: SshClientSettings, vfs: ISshLocalFs, cwd: string, defaultStrict: StrictHostKeyChecking,
): WireHopSettings {
  return {
    host: settings.hostName,
    user: settings.user,
    port: settings.port,
    identities: settings.identityFiles.map((file) => vfs.normalizePath(file, cwd)),
    certificateFiles: settings.certificateFiles.map((file) => vfs.normalizePath(file, cwd)),
    ...(settings.revokedHostKeys === undefined ? {} : { revokedHostKeys: vfs.normalizePath(settings.revokedHostKeys, cwd) }),
    strict: settings.strictHostKeyChecking ?? defaultStrict,
    authentication: sshClientAuthentication(settings.optionValues),
    algorithms: sshClientAlgorithms(settings.optionValues),
    knownHosts: { user: settings.userKnownHostsFiles, global: settings.globalKnownHostsFiles },
    hashKnownHosts: settings.hashKnownHosts,
    identitiesOnly: settings.identitiesOnly,
    identityWarnings: missingIdentityWarnings(settings.identityFiles, (file) => vfs.resolveInode(vfs.normalizePath(file, cwd)) !== null),
  };
}

function clientPort(args: string[]): number {
  const i = args.indexOf('-p');
  if (i >= 0 && args[i + 1]) {
    const n = Number.parseInt(args[i + 1], 10);
    if (Number.isFinite(n) && n > 0 && n < 65536) return n;
  }
  return 22;
}


export interface ForwardingSession {
  readonly session: SshSession;
  readonly clientHost: { getTcpStack(): TcpStack };
  readonly resolveHost: (name: string) => string | null;
}

function setupPortForwards(opts: SshClientOpts, flags: string[]): string {
  const forwards = SshPortForward.collect(flags);
  if (forwards.length === 0) return '';
  const table = opts.localForwarding;
  const carrier = opts.forwardingSession;
  const clientProcess = opts.clientProcess;
  let diagnostics = '';
  let localRequested = 0;
  let localOpened = 0;
  for (const fwd of forwards) {
    if (fwd.listensOnServer) {
      const bound = table !== undefined && carrier !== undefined
        ? table.openRemote(fwd, carrier.session, carrier.clientHost, carrier.resolveHost)
        : null;
      const report = remoteForwardReport(fwd.listenPort, bound, fwd.destHost!, fwd.destPort!);
      if (report !== null) diagnostics += `${report}\n`;
      continue;
    }
    localRequested++;
    if (table === undefined || carrier === undefined || clientProcess === undefined) continue;
    const opening = table.openLocal(fwd, carrier.session, clientProcess(), opts.sourceUid);
    if (opening !== 'opened') {
      diagnostics += localListenerFailure(fwd.bindAddress, fwd.listenPort, opening).map((l) => `${l}\n`).join('');
      continue;
    }
    localOpened++;
  }
  if (localRequested > 0 && localOpened === 0) diagnostics += `${NO_LOCAL_FORWARDING}\n`;
  return diagnostics;
}

function wireFailure(
  opts: SshClientOpts, host: string, destIp: string, port: number,
  outcome: Exclude<TcpWireOutcome, 'open'>,
): SshClientResult {
  return {
    output: `${sshWireFailureLine(OPENSSH_SSH, outcome, host, port)}\n`,
    exitCode: 255,
    droppedSyn: { localIp: opts.sourceIp, peerIp: destIp, peerPort: port },
  };
}


export function splitSshFlags(args: string[]): string[] {
  return splitSshCommandLine(args).flags;
}

export function sshClientRefusal(opts: SshClientOpts): SshClientResult | null {
  const withoutSession = sshReplyWithoutSession(opts.args, ubuntuOpenSshRelease(opts.localVfs === undefined ? undefined : installedVersionIn(opts.localVfs, 'openssh-client')));
  if (withoutSession) return { ...withoutSession, output: withoutSession.output.replace(/\n?$/, '\n') };
  const { positional, flags } = splitSshCommandLine(opts.args);
  const target = positional[0];
  const port = clientPort(flags);
  const iIdx = flags.indexOf('-i');
  const iVal = iIdx >= 0 ? flags[iIdx + 1] : undefined;
  if (iVal && opts.localVfs?.resolveInode) {
    const inode = opts.localVfs.resolveInode(iVal, true);
    const warning = inode ? unprotectedPrivateKeyWarning(iVal, inode.permissions) : null;
    if (warning) {
      return {
        output: [
          ...warning,
          `Load key "${iVal}": bad permissions`,
          `${opts.sourceUser}@${target ?? ''}: Permission denied (publickey,password).`,
        ].join('\n'),
        exitCode: 255,
      };
    }
  }
  if (opts.sourceIp === '127.0.0.1' || !opts.sourceIp) {
    return {
      output: `ssh: connect to host ${(target ?? '').replace(/^[^@]*@/, '')} port ${port}: Network is unreachable\n`,
      exitCode: 255,
    };
  }
  if (!target) return { output: OPENSSH_UBUNTU_22_04.sshUsage, exitCode: 255 };
  if (!RE_USERHOST.test(target)) {
    return {
      output: `ssh: Could not resolve hostname ${target}: Name or service not known\n`,
      exitCode: 255,
    };
  }
  return null;
}

export interface WireSshFailure {
  readonly host: string;
  readonly user: string;
  readonly address: string | null;
  readonly port: number;
  readonly unreachableLine?: string;
  readonly reach?: Exclude<TcpWireOutcome, 'open'>;
  readonly keyExchange?: string;
  readonly hostKey?: string;
  readonly denial?: string;
  readonly authRefused?: boolean;
  readonly connectionLine?: string;
  readonly notices?: readonly string[];
}

export function sshWireFailureResult(opts: SshClientOpts, failure: WireSshFailure): SshClientResult {
  const result = sshWireFailureWithoutNotices(opts, failure);
  const notices = (failure.notices ?? []).map((line) => `${line}\n`).join('');
  return notices === '' ? result : { ...result, output: `${notices}${result.output}` };
}

function sshWireFailureWithoutNotices(opts: SshClientOpts, failure: WireSshFailure): SshClientResult {
  if (failure.unreachableLine !== undefined) return { output: `${failure.unreachableLine}\n`, exitCode: 255 };
  if (failure.reach !== undefined && failure.address !== null) {
    return wireFailure(opts, failure.host, failure.address, failure.port, failure.reach);
  }
  if (failure.keyExchange !== undefined) return { output: failure.keyExchange, exitCode: 255 };
  if (failure.hostKey !== undefined) return { output: failure.hostKey, exitCode: 255 };
  if (failure.authRefused === true) {
    return { output: `${failure.denial ?? deniedLine(failure.user, failure.host, null)}\n`, exitCode: 255 };
  }
  return {
    output: `${failure.connectionLine ?? `ssh: connect to host ${failure.host} port ${failure.port}: Network is unreachable`}\n`,
    exitCode: 255,
  };
}

export interface SshPasswordDriver {
  promptedAgain(notices: readonly string[]): { output: string; exitCode: number };
}

export interface WireSshSuccess {
  readonly host: string;
  readonly address: string;
  readonly port: number;
  readonly method: string | undefined;
  readonly serverHostKey: { readonly algorithm: string; readonly fingerprint: string; readonly certificate?: string } | null;
  readonly negotiated?: NegotiatedAlgorithms | null;
  readonly peerIdentification?: string | null;
  readonly user?: string;
  readonly command: string;
  readonly settled: RelayedCommand | null;
  readonly onTerminal?: boolean;
  readonly shell: { readonly output: string; readonly exitCode: number } | null;
  readonly notices: readonly string[];
  readonly authTrace?: readonly string[];
}

export function verboseTranscript(success: WireSshSuccess, authenticated = true): string {
  const lines = [
    OPENSSH_UBUNTU_CLIENT_VERSION,
    'debug1: Reading configuration data /etc/ssh/ssh_config',
    'debug1: /etc/ssh/ssh_config line 19: include /etc/ssh/ssh_config.d/*.conf matched no files',
    'debug1: /etc/ssh/ssh_config line 21: Applying options for *',
    `debug1: Connecting to ${success.host} [${success.address}] port ${success.port}.`,
    'debug1: Connection established.',
    `debug1: Local version string ${SSH_SERVER_IDENTIFICATION}`,
  ];
  const remote = success.peerIdentification ?? null;
  if (remote !== null) {
    const match = /^SSH-([^-]+)-(.*)$/.exec(remote);
    if (match !== null) lines.push(`debug1: Remote protocol version ${match[1]}, remote software version ${match[2]}`);
  }
  const negotiated = success.negotiated ?? null;
  if (negotiated !== null) {
    lines.push(`debug1: kex: algorithm: ${negotiated.kex}`);
    lines.push(`debug1: kex: host key algorithm: ${negotiated.hostKey}`);
    lines.push(`debug1: kex: server->client cipher: ${negotiated.encryptionServerToClient} MAC: ${negotiated.macServerToClient ?? '<implicit>'} compression: ${negotiated.compressionServerToClient}`);
    lines.push(`debug1: kex: client->server cipher: ${negotiated.encryptionClientToServer} MAC: ${negotiated.macClientToServer ?? '<implicit>'} compression: ${negotiated.compressionClientToServer}`);
  }
  if (success.serverHostKey !== null) {
    lines.push(success.serverHostKey.certificate === undefined
      ? `debug1: Server host key: ${success.serverHostKey.algorithm} ${success.serverHostKey.fingerprint}`
      : `debug1: Server host certificate: ${success.serverHostKey.certificate}`);
  }
  lines.push(...(success.authTrace ?? []));
  if (!authenticated) return `${lines.join('\n')}\n`;
  lines.push(`debug1: Authentication succeeded (${success.method ?? 'password'}).`);
  lines.push(`Authenticated to ${success.host} ([${success.address}]:${success.port}) using "${success.method ?? 'password'}".`);
  return `${lines.join('\n')}\n`;
}

export function sshWireSuccessResult(opts: SshClientOpts, flags: string[], success: WireSshSuccess): SshClientResult {
  const notices = success.notices.map((n) => (n.endsWith('\n') ? n : `${n}\n`)).join('');
  const forwardingError = setupPortForwards(opts, flags);
  if (flags.includes('-N')) return { output: forwardingError, exitCode: 0 };
  const verbose = flags.some((a) => /^-v+$/.test(a));
  const verboseHeader = verbose ? verboseTranscript(success) : '';
  const header = notices + verboseHeader + forwardingError;
  const quiet = flags.some((a) => a === '-q' || a === '-Q');
  if (success.settled !== null) {
    const said = success.settled.chunks ?? [{ fd: 1 as const, text: success.settled.output }];
    const closing = success.onTerminal === true && !quiet ? `${connectionClosedLine(success.host)}\n` : '';
    return {
      output: success.settled.output,
      exitCode: success.settled.exitCode,
      stderr: `${header}${success.settled.stderr ?? ''}${closing}`,
      chunks: [{ fd: 2 as const, text: header }, ...said, { fd: 2 as const, text: closing }].filter(({ text }) => text !== ''),
    };
  }
  if (quiet) return { output: header, exitCode: 0 };
  const lines: string[] = [];
  if (success.shell !== null && success.shell.output.length > 0) lines.push(success.shell.output);
  lines.push(connectionClosedLine(success.host));
  return { output: header + lines.join('\n'), exitCode: 0 };
}

export function joinRemoteCommand(tokens: readonly string[]): string {
  return tokens.join(' ').trim();
}
