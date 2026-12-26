import { lookupFailureFor } from '@/network/devices/NameResolution';
import { plainPrompt } from '@/bash/runtime/PromptString';
import type { SshHostKey } from '@/network/protocols/ssh/SshHostKey';
/**
 * wireSshLogin — opening an SSH session over the real wire, for any
 * terminal that can type `ssh`.
 *
 * There is one SSH client in the simulator, not one per vendor. What a
 * Linux, Windows or router terminal supplies is only what genuinely
 * differs: which device it runs on, which local account it runs as, and
 * where that vendor keeps its client files. Everything after that — the
 * reachability question, the TCP connection, the authentication
 * exchange, the shell channel — happens here and is identical whoever
 * asked (docs/PRD-SSH-Unification.md §4bis B4).
 *
 * The connection this opens is the only one the login makes: the
 * pre-flight reachability question is answered from the cabled topology
 * rather than dialled, so the server never sees a handshake for a
 * connection no client kept.
 */

import { opensshIdentificationFor } from '@/network/protocols/ssh/serverIdentification';
import type { Equipment } from '@/network/equipment/Equipment';
import type { TcpConnector } from '@/network/tcp/types';
import { SshSession } from '@/network/protocols/ssh/session/SshSession';
import { SshConnectOptionsBuilder, type SshClientAuthentication, type StrictHostKeyChecking, type SuppliedPassword } from '@/network/protocols/ssh/SshConnectOptions';
import { sshClientProfileOf } from '@/network/protocols/ssh/SshClientProfile';
import type { SshAlgorithmPreferences } from '@/network/protocols/ssh/transport/SshTransport';
import { TerminalSshInteractionHandler } from '@/network/protocols/ssh/session/TerminalSshInteractionHandler';
import { SilentSshInteractionHandler } from '@/network/protocols/ssh/session/ISshInteractionHandler';
import { QueuedTerminalIO, QueuedTerminalIOCancelled } from '@/network/protocols/ssh/session/QueuedTerminalIO';
import type { ITerminalIO } from '@/network/protocols/ssh/session/TerminalSshInteractionHandler';
import { isOk } from '@/network/protocols/ssh/Result';
import type { ISshShellChannel } from '@/network/protocols/ssh/channels/ISshChannel';
import { peerLiveness } from '@/network/protocols/ssh/sessionLiveness';
import type { AgentPort } from '@/network/protocols/ssh/agent/AgentService';
import { sshLocalFsFor, knownHostsPathFor, sshLocalIdentityFor, defaultIdentityFilesFor, sshClientFileNameFor } from '@/network/protocols/ssh/localFs/sshLocalFsFor';
import { openSshReleaseFor } from '@/network/protocols/ssh/OpenSshRelease';
import { IPAddress } from '@/network/core/types';
import { OPENSSH_SSH, sshWireFailureLine, type SshDialect } from '@/terminal/ssh/sshDialect';
import { parseDialAddress } from '@/network/tcp/dial';
import type { TcpFlags, TcpWireOutcome } from '@/network/tcp/types';
import type { StatelessProbeReply, TcpOpenAttempt, TcpStack } from '@/network/tcp/TcpStack';
import { retransmitSilentSyn } from '@/network/tcp/SynRetransmission';
import { getDefaultScheduler } from '@/events/Scheduler';

type WireProbeDevice = {
  getTcpStack(): {
    scanProbe(remoteIp: string, remotePort: number, flags: TcpFlags): StatelessProbeReply;
  };
};

const OUTCOME_OF_REPLY: Readonly<Record<StatelessProbeReply, TcpWireOutcome>> = {
  'syn-ack': 'open',
  rst: 'refused',
  'rst-window': 'refused',
  'icmp-unreachable': 'refused',
  'icmp-prohibited': 'prohibited',
  none: 'timeout',
};

export function wireReachOutcome(
  device: object | null | undefined, destIp: string, port: number,
): TcpWireOutcome {
  const probe = device as WireProbeDevice | null | undefined;
  if (!probe || typeof probe.getTcpStack !== 'function') return 'open';
  const stack = probe.getTcpStack();
  if (!stack || typeof stack.scanProbe !== 'function') return 'open';
  if (parseDialAddress(destIp) === null) return 'open';
  const syn: TcpFlags = {
    fin: false, syn: true, rst: false, psh: false, ack: false, urg: false, ece: false, cwr: false,
  };
  return OUTCOME_OF_REPLY[stack.scanProbe(destIp, port, syn)];
}

export function wireReachOutcomeRetransmitting(
  device: object | null | undefined, destIp: string, port: number,
): Promise<TcpWireOutcome> {
  return retransmitSilentSyn(
    () => wireReachOutcome(device, destIp, port),
    (outcome) => outcome === 'timeout',
    (ms) => getDefaultScheduler().delay(ms),
  );
}


export interface WireSshLoginRequest {
  /** The device typing `ssh`. */
  readonly device: Equipment;
  /** Local account the client runs as — picks the known_hosts store. */
  readonly localUser: string;
  readonly localUid?: number;
  readonly localGid?: number;
  /** Remote account being logged into. */
  readonly user: string;
  readonly host: string;
  readonly address?: string;
  readonly port: number;
  /**
   * Reactive IO the auth exchange prompts through, for terminals that
   * let the SSH layer raise its own challenge.
   */
  readonly io: ITerminalIO;
  /**
   * Password already collected by the caller's own challenge. Supplied
   * instead of letting the SSH layer prompt — the exchange on the wire
   * is the same either way, only the keyboard route differs.
   */
  readonly password?: SuppliedPassword;
  readonly fileNames?: ReadonlyMap<string, string>;
  readonly strict?: StrictHostKeyChecking;
  readonly identityFiles?: readonly string[];
  readonly certificateFiles?: readonly string[];
  readonly revokedHostKeys?: string;
  readonly credentialless?: boolean;
  readonly quiet?: boolean;
  readonly authentication?: SshClientAuthentication;
  readonly agent?: AgentPort;
  readonly algorithms?: SshAlgorithmPreferences;
  readonly knownHosts?: { readonly user: readonly string[]; readonly global: readonly string[] };
  readonly hashKnownHosts?: boolean;
  readonly identitiesOnly?: boolean;
  readonly connector?: TcpConnector;
}

export type WireSshLoginOutcome =
  | { kind: 'connected'; session: SshSession; channel: ISshShellChannel }
  | { kind: 'unreachable'; message: string }
  | { kind: 'rejected'; message: string }
  /** The host presented a key that differs from the stored one. */
  | { kind: 'host-key-changed' }
  /** Authentication failed — already reported to the user by the SSH layer. */
  | { kind: 'auth-failed'; methods?: string }
  | { kind: 'cancelled' };

/**
 * The password is already in hand at this point, so the connection needs
 * no keyboard: anything the SSH layer would ask goes nowhere. Shared by
 * every caller that has already collected the password through its own
 * vendor-specific prompt (Linux/Windows/Cisco/Huawei outbound `ssh`) and
 * just needs `SshSession.connect()` to authenticate silently with it.
 */
export function silentConnectIo(): QueuedTerminalIO {
  return new QueuedTerminalIO({
    writeLine: () => undefined,
    beginPrompt: () => undefined,
    endPrompt: () => undefined,
  });
}

/** The TCP dialler this device exposes, whatever shape it comes in. */
function tcpConnectorFor(device: Equipment): TcpConnector | null {
  const dev = device as unknown as {
    tcpConnect?: (host: string, port: number) => Promise<unknown>;
    getTcpStack?: () => { connect: (host: string, port: number) => unknown };
  };
  if (typeof dev.tcpConnect === 'function') {
    return ((host, port) => dev.tcpConnect!(host, port)) as TcpConnector;
  }
  const stack = dev.getTcpStack?.();
  if (stack) {
    return ((host, port) => Promise.resolve(stack.connect(host, port))) as TcpConnector;
  }
  return null;
}

/**
 * Outcome of the connect + authenticate half, with no shell asked for.
 * Same failure shapes as {@link WireSshLoginOutcome} minus the channel.
 */
export interface SshEndpoint {
  readonly user: string;
  readonly host: string;
  readonly address: string;
  readonly port: number;
}

export interface DialledSsh {
  readonly outcome: WireSshConnectOutcome | WireSshLoginOutcome;
  readonly endpoint: SshEndpoint | null;
  readonly release: () => void;
}

export interface SshDialler {
  dialSsh(args: readonly string[], io: ITerminalIO): Promise<DialledSsh>;
}

export function sshDiallerOf(device: unknown): SshDialler | null {
  return typeof (device as Partial<SshDialler> | null)?.dialSsh === 'function' ? device as SshDialler : null;
}

export type WireSshConnectOutcome =
  | { kind: 'connected'; session: SshSession }
  | Exclude<WireSshLoginOutcome, { kind: 'connected' }>;

/**
 * Connect and authenticate — nothing more.
 *
 * This is what a caller wants when it needs the login to be *real* (a TCP
 * handshake on the cable, the server's own auth policy, an `Accepted
 * password` in auth.log) but is not going to drive the session through
 * the wire afterwards. Asking for a shell channel it will never type into
 * would make the server open a login session and spawn a `-bash` it has
 * to SIGHUP a moment later, narrating a login and a logout in syslog for
 * a session the user never ended — the one thing the operator reading
 * `/var/log/syslog` must not see, because a single `ssh` is a single
 * login.
 */
/**
 * ENETUNREACH and EHOSTUNREACH are different failures and OpenSSH prints
 * `strerror(errno)` verbatim (sshconnect.c). No route at all is
 * ENETUNREACH — `Network is unreachable`; a route that resolves but a
 * peer that never answers is EHOSTUNREACH — `No route to host`. Numbers
 * and texts from include/uapi/asm-generic/errno.h (101 and 113).
 */
export function sshUnreachableReason(device: unknown, host: string): string {
  const stack = (device as {
    getTcpStack?: () => { hasEgressTo(ip: string): boolean };
  } | null)?.getTcpStack?.();
  const routed = stack ? stack.hasEgressTo(host) : true;
  return routed ? 'No route to host' : 'Network is unreachable';
}

async function dialRetransmitting(device: Equipment, address: string, port: number): Promise<TcpWireOutcome> {
  const stack = (device as unknown as { getTcpStack?: () => Partial<Pick<TcpStack, 'openForLaterDial'>> }).getTcpStack?.();
  if (stack?.openForLaterDial === undefined) return wireReachOutcomeRetransmitting(device, address, port);
  const opened = await retransmitSilentSyn<TcpOpenAttempt>(
    (previous, last) => stack.openForLaterDial!(address, port, { halfOpen: previous?.halfOpen, keepHalfOpen: !last }),
    (attempt) => attempt.outcome === 'timeout',
    (ms) => getDefaultScheduler().delay(ms),
  );
  return opened.outcome;
}

export type SshTargetResolution =
  | { readonly kind: 'ready'; readonly address: string }
  | {
    readonly kind: 'failed'; readonly line: string;
    readonly address?: string; readonly outcome?: Exclude<TcpWireOutcome, 'open'>;
  };

export async function resolveSshTarget(
  device: Equipment, typedHost: string, port: number, dialect: SshDialect = OPENSSH_SSH,
): Promise<SshTargetResolution> {
  const resolver = device as unknown as { resolveHostname(name: string): Promise<IPAddress | null> };
  const literal = parseDialAddress(typedHost) !== null ? typedHost : null;
  const resolved = literal ?? IPAddress.tryParse(typedHost) ?? await resolver.resolveHostname(typedHost);
  if (!resolved) {
    return { kind: 'failed', line: dialect.unresolved(typedHost, port, lookupFailureFor(device, typedHost)) };
  }
  const address = resolved.toString();
  if (!peerLiveness(device, address)()) {
    const unrouted = sshUnreachableReason(device, address) === 'Network is unreachable';
    return { kind: 'failed', line: unrouted ? dialect.unreachable(typedHost, port) : dialect.noRoute(typedHost, port) };
  }
  const reach = await dialRetransmitting(device, address, port);
  if (reach !== 'open') {
    return { kind: 'failed', line: sshWireFailureLine(dialect, reach, typedHost, port), address, outcome: reach };
  }
  return { kind: 'ready', address };
}

function unreachableMessage(req: WireSshLoginRequest): string {
  return `ssh: connect to host ${req.host} port ${req.port}: `
    + sshUnreachableReason(req.device, req.address ?? req.host);
}

export async function openWireSshConnection(
  req: WireSshLoginRequest,
): Promise<WireSshConnectOutcome> {
  const dialled = req.address ?? req.host;
  const deviceConnector = req.connector ?? tcpConnectorFor(req.device);
  const tcpConnector: TcpConnector | null = deviceConnector === null || dialled === req.host
    ? deviceConnector
    : (((host: string, port: number) => deviceConnector(host === req.host ? dialled : host, port)) as TcpConnector);
  if (!tcpConnector) {
    return { kind: 'unreachable', message: `ssh: connect to host ${req.host} port ${req.port}: Network is unreachable` };
  }

  if (req.connector === undefined && IPAddress.tryParse(dialled) && !peerLiveness(req.device, dialled)()) {
    return { kind: 'unreachable', message: unreachableMessage(req) };
  }

  const profile = sshClientProfileOf(req.device);
  const defaultFileName = sshClientFileNameFor(req.device, req.localUser);
  const silentHandler = req.credentialless ? new SilentSshInteractionHandler('') : null;
  const hostKeyAuthority = (req.device as unknown as {
    sshHostKeyAuthority?: () => ((host: string, key: SshHostKey) => boolean) | undefined;
  }).sshHostKeyAuthority?.();
  const session = new SshSession({
    tcpConnector,
    vfs: sshLocalFsFor(req.device) as never,
    localUser: req.localUser,
    localUid: req.localUid ?? sshLocalIdentityFor(req.device, req.localUser).uid,
    localGid: req.localGid ?? sshLocalIdentityFor(req.device, req.localUser).gid,
    knownHostsPath: knownHostsPathFor(req.device, req.localUser),
    localFileName: (path) => req.fileNames?.get(path) ?? defaultFileName(path),
    knownHostsRemovalHint: openSshReleaseFor(req.device.getOSType()).knownHostsRemovalHint,
    credentialless: req.credentialless,
    ...(req.agent && req.identitiesOnly !== true ? { agent: req.agent } : {}),
    ...(hostKeyAuthority ? { hostKeyAuthority } : {}),
    clientIdentification: profile?.identification ?? opensshIdentificationFor(req.device.getOSType()),
    ...(profile ? { clientExtInfo: profile.extInfo } : {}),
    interactionHandler: silentHandler ?? new TerminalSshInteractionHandler(req.io, req.quiet === true),
  });
  const relaySilentOutput = (): void => {
    if (silentHandler === null || req.quiet === true) return;
    for (const { level, text } of silentHandler.takeSaid()) {
      for (const line of level === 'warning' ? text.split('\n') : [text]) req.io.writeLine(line, level);
    }
  };

  const builder = SshConnectOptionsBuilder.create()
    .host(req.host)
    .user(req.user)
    .port(req.port)
    .strictHostKeyChecking(req.strict ?? 'accept-new');
  if (req.password !== undefined) builder.password(req.password);
  const algorithms = { ...profile?.algorithms, ...req.algorithms };
  if (Object.keys(algorithms).length > 0) builder.algorithms(algorithms);
  if (req.authentication) builder.authentication(req.authentication);
  if (req.knownHosts) builder.knownHosts(req.knownHosts);
  if (req.hashKnownHosts !== undefined) builder.hashKnownHosts(req.hashKnownHosts);
  const identities = req.identityFiles && req.identityFiles.length > 0
    ? req.identityFiles
    : req.identitiesOnly === true ? [] : defaultIdentityFilesFor(req.device, req.localUser);
  for (const id of identities) builder.addIdentityFile(id);
  for (const file of req.certificateFiles ?? []) builder.addCertificateFile(file);
  if (req.revokedHostKeys !== undefined) builder.revokedHostKeys(req.revokedHostKeys);

  let result: Awaited<ReturnType<typeof session.connect>> | null = null;
  try {
    result = await session.connect(builder.build());
  } catch (err) {
    if (!(err instanceof QueuedTerminalIOCancelled)) throw err;
    session.disconnect();
    return { kind: 'cancelled' };
  }
  relaySilentOutput();

  if (!result || !isOk(result)) {
    const failure = result && !isOk(result) ? result.error : null;
    const errKind = failure?.kind ?? 'UNKNOWN';
    session.disconnect();
    if (failure?.kind === 'AUTH_FAILED') {
      return failure.methods === undefined ? { kind: 'auth-failed' } : { kind: 'auth-failed', methods: failure.methods };
    }
    if (errKind === 'CONNECTION_REFUSED') {
      return { kind: 'rejected', message: `ssh: connect to host ${req.host} port ${req.port}: Connection refused` };
    }
    if (errKind === 'CONNECTION_TIMEOUT') {
      return { kind: 'rejected', message: `ssh: connect to host ${req.host} port ${req.port}: Connection timed out` };
    }
    if (failure?.kind === 'KEX_FAILED') return { kind: 'rejected', message: failure.message };
    if (errKind === 'HOST_KEY_CHANGED') return { kind: 'host-key-changed' };
    if (errKind === 'HOST_KEY_REJECTED') {
      return { kind: 'rejected', message: 'Host key verification failed.' };
    }
    return { kind: 'rejected', message: `${req.user}@${req.host}: Permission denied (publickey,password).` };
  }

  return { kind: 'connected', session };
}

export async function relayScriptedShell(
  shell: ISshShellChannel, stdin: string, skipLines: number, withMotd = false,
): Promise<{ output: string; exitCode: number }> {
  const lines: string[] = [];
  if (withMotd) {
    const motd = (shell as { initialMotd?: () => string | null }).initialMotd?.() ?? '';
    if (motd.trim().length > 0) lines.push(motd.replace(/\n+$/, ''));
  }
  await shell.untilQuiet?.();
  const unsolicited = shell.takeUnclaimedOutput?.() ?? '';
  if (unsolicited !== '') lines.push(unsolicited.replace(/\n+$/, ''));
  if (!shell.isOpen) return { output: lines.join('\n'), exitCode: shell.remoteExitStatus?.() ?? 0 };
  let prompt = plainPrompt(shell.initialPrompt() ?? '');
  let awaitingChallenge = false;
  let remaining = skipLines;
  let ended = false;
  let nested = false;
  let ranAnyLine = false;
  let status = 0;
  const typedLines = stdin.split('\n');
  if (typedLines[typedLines.length - 1] === '') typedLines.pop();
  for (const raw of typedLines) {
    if (remaining > 0) { remaining -= 1; continue; }
    if (ended) break;
    const line = nested && !awaitingChallenge ? raw.replace(/\r$/, '') : raw.trim();
    if (!awaitingChallenge && !nested && line.length === 0) continue;
    const result = awaitingChallenge
      ? await shell.provideInput(line)
      : await shell.runLine(line);
    ranAnyLine = true;
    status = result.exitCode;
    if (!awaitingChallenge) lines.push(`${prompt}${line}`);
    const merged = `${result.stdout}${result.stderr}`.replace(/\n+$/, '');
    if (merged.length > 0) lines.push(merged);
    prompt = result.prompt === undefined ? prompt : plainPrompt(result.prompt);
    awaitingChallenge = result.pendingInput !== undefined;
    ended = result.sessionEnded === true;
    nested = result.nested === true;
  }
  if (!ranAnyLine && prompt.length > 0 && shell.supportsInlineHelp()) lines.push(prompt);
  return { output: lines.join('\n'), exitCode: status };
}

/**
 * Connect and open an interactive shell channel. Returns what happened
 * rather than printing it — the caller owns its own terminal's wording.
 */
export async function openWireSshShell(
  req: WireSshLoginRequest,
): Promise<WireSshLoginOutcome> {
  const outcome = await openWireSshConnection(req);
  if (outcome.kind !== 'connected') return outcome;

  const { session } = outcome;
  const channelResult = session.openShellChannel();
  if (!isOk(channelResult)) {
    session.disconnect();
    return { kind: 'rejected', message: 'ssh: failed to open shell channel' };
  }

  return { kind: 'connected', session, channel: channelResult.value as never };
}
