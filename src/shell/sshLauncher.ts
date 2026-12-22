/**
 * sshLauncher — OpenSSH-faithful entry point for `ssh` typed inside any
 * shell (bash, cmd, PowerShell).
 *
 * Goals:
 *  - Mirror real OpenSSH client behaviour as closely as the simulator
 *    permits: hostkey warning, MOTD, "Last login", proper exit codes,
 *    realistic error messages (Connection refused, No route to host,
 *    Permission denied (publickey,password)).
 *  - Support `-p <port>`, `-V` (version), and exec mode
 *    (`ssh user@host cmd args…`).
 *  - Issue the password challenge via `pendingInput` so the OUTER
 *    terminal masks keystrokes regardless of which shell intercepted.
 */

import { Equipment } from '@/network/equipment/Equipment';
import { WireRemoteShell } from './WireRemoteShell';
import {
  openWireSshShell, openWireSshConnection, resolveSshTarget, sshDiallerOf,
  type DialledSsh, type SshEndpoint,
  type WireSshConnectOutcome, type WireSshLoginOutcome,
} from '@/terminal/ssh/wireSshLogin';
import { QueuedTerminalIO } from '@/network/protocols/ssh/session/QueuedTerminalIO';
import { OPENSSH_SSH } from '@/terminal/ssh/sshDialect';
import { SshInteractiveSubShell } from '@/terminal/subshells/SshInteractiveSubShell';
import type { IShell, PendingInputDirective, ShellLineResult } from './IShell';
import { sshReplyWithoutSession } from '@/network/protocols/ssh/SshClientCommandLine';
import { parseSshCommandLine, WINDOWS_SSH_COMMAND_WORD } from '@/terminal/sessions/sshArgs';
import type { SshAlgorithmPreferences } from '@/network/protocols/ssh/transport/SshTransport';
import type { StrictHostKeyChecking } from '@/network/protocols/ssh/SshConnectOptions';
import { OPENSSH_UBUNTU_22_04, OPENSSH_WINDOWS_8_6 } from '@/network/protocols/ssh/OpenSshRelease';
import { splitCmdArgs } from '@/network/devices/windows/cmdline';
import { parseBashPrompt } from '@/network/devices/linux/shell/BashPrompt';
export { SSH_PASSWORD_PROMPTS } from '@/network/protocols/ssh/session/SshSession';
import { connectionClosedLine, remoteTerminalOptions } from '@/terminal/ssh/remoteTerminal';
import type { SshSession } from '@/network/protocols/ssh/session/SshSession';
import { establishedSessionLiveness } from '@/network/protocols/ssh/sessionLiveness';

import type { TcpWireOutcome } from '@/network/tcp/types';
export type { TcpWireOutcome };

export interface SshLaunchOptions {
  /** Default user when the ssh line omits `user@`. */
  readonly defaultUser: string;
  /** The device this shell runs on: the machine the connection leaves from. */
  readonly sourceDevice?: Equipment;
  /** Source IP (the launching shell's device IP). */
  readonly sourceIp?: string;
  /** Source hostname of the launching device. */
  readonly sourceHostname?: string;
}

/**
 * A login under way. It lives from the first password prompt to the
 * session (or the refusal): one TCP connection, so the SERVER counts the
 * failed attempts and the SERVER decides when to hang up.
 */
type LoginOutcome = WireSshConnectOutcome | WireSshLoginOutcome;

type ExecOutcome =
  | { readonly kind: 'executed'; readonly lines: string[]; readonly exitCode: number }
  | { readonly kind: 'rejected'; readonly message: string };

type RunOutcome = LoginOutcome | ExecOutcome;

interface LoginRun {
  readonly io: QueuedTerminalIO;
  readonly lines: string[];
  readonly settled: Promise<RunOutcome>;
  readonly endpoint: () => SshEndpoint | null;
  readonly release: (outcome: LoginOutcome) => void;
  parked: LoginEvent | null;
  nextEvent(): Promise<LoginEvent>;
}

type LoginEvent =
  | { readonly kind: 'prompt'; readonly text: string; readonly secret: boolean }
  | { readonly kind: 'settled'; readonly outcome: RunOutcome };

/** Resolved SSH target a shell can finalise once it has the password. */
export interface PendingSshAuth {
  readonly user: string;
  readonly host: string;
  readonly port: number;
  /** The address the host name resolved to — where the SYN went. */
  readonly address: string;
  /** Source IP / hostname of the launching device. */
  sourceIp?: string;
  sourceHostname?: string;
  /** Local account the client runs as — picks which known_hosts store
   *  the connection reads and writes. */
  sourceUser?: string;
  /** The launching device — see {@link SshLaunchOptions.sourceDevice}. */
  sourceDevice?: Equipment;
  /** Set for `ssh user@host cmd` — the command runs on the remote over
   *  its own exec channel instead of an interactive shell. */
  execCommand?: string;
  readonly onTerminal: boolean;
  readonly quiet: boolean;
  readonly algorithms?: SshAlgorithmPreferences;
  readonly strict?: StrictHostKeyChecking;
  readonly typedArguments: readonly string[];
  run?: LoginRun;
}

export type SshLaunchInterpretation =
  | { kind: 'noop'; result: ShellLineResult }
  | { kind: 'error'; result: ShellLineResult }
  | { kind: 'exec'; result: ShellLineResult }
  | { kind: 'pending'; result: ShellLineResult; pendingAuth: PendingSshAuth };

/**
 * Interpret `line` as an ssh invocation. Returns null when it is not an
 * ssh command at all. Otherwise emits:
 *  - `noop`  for informational forms (`ssh -V`).
 *  - `error` for unreachable / refused / unknown-host failures — whatever
 *            the wire answered to the first SYN, never what the target
 *            machine's own state says.
 *  - `pending` for a login — the caller must ask the user for a password
 *            via pendingInput, then call finalisePendingAuth.
 */
export async function tryInterpretSshLaunch(
  line: string,
  opts: SshLaunchOptions,
): Promise<SshLaunchInterpretation | null> {
  const onWindows = opts.sourceDevice?.getOSType?.() === 'windows';
  const parsed = parseSshCommandLine(line, onWindows ? WINDOWS_SSH_COMMAND_WORD : undefined);
  if (!parsed) return null;

  const release = onWindows ? OPENSSH_WINDOWS_8_6 : OPENSSH_UBUNTU_22_04;
  const withoutSession = sshReplyWithoutSession(line.trim().split(/\s+/).slice(1), release);
  if (withoutSession) {
    return {
      kind: withoutSession.exitCode === 0 ? 'noop' : 'error',
      result: { output: withoutSession.output.split('\n') },
    };
  }

  const user = parsed.user ?? opts.defaultUser;
  const port = parsed.port;
  if (!opts.sourceDevice) {
    return {
      kind: 'error',
      result: { output: [OPENSSH_SSH.unreachable(parsed.host, port)] },
    };
  }
  const dials = sshDiallerOf(opts.sourceDevice) !== null;
  const resolution = dials
    ? { kind: 'ready' as const, address: parsed.host }
    : await resolveSshTarget(opts.sourceDevice, parsed.host, port, OPENSSH_SSH);
  if (resolution.kind === 'failed') {
    return { kind: 'error', result: { output: [resolution.line] } };
  }

  const pendingAuth: PendingSshAuth = {
    user, host: parsed.host, port, address: resolution.address,
    sourceIp: opts.sourceIp,
    sourceHostname: opts.sourceHostname,
    sourceUser: opts.defaultUser,
    sourceDevice: opts.sourceDevice,
    ...(parsed.command !== null ? { execCommand: parsed.command } : {}),
    onTerminal: parsed.requestTty === 'yes' || parsed.requestTty === 'force',
    quiet: parsed.quiet,
    algorithms: parsed.algorithms,
    strict: parsed.strict,
    typedArguments: splitCmdArgs(line.trim()).slice(1),
  };
  const run = pendingAuth.run = startLoginRun(pendingAuth);
  const first = await run.nextEvent();
  if (first.kind === 'settled' && (first.outcome.kind === 'connected' || first.outcome.kind === 'executed')) {
    run.parked = first;
    return { kind: 'pending', result: { output: drain(run) }, pendingAuth };
  }
  if (first.kind === 'settled') {
    const refusal = await outcomeOf(pendingAuth, run, first.outcome);
    return {
      kind: 'error',
      result: { output: refusal.kind === 'refused' && refusal.message !== '' ? refusal.message.split('\n') : [] },
    };
  }
  run.parked = first;
  return {
    kind: 'pending',
    result: {
      output: drain(run),
      pendingInput: promptDirective(first),
    },
    pendingAuth,
  };
}

/** Result of accepting a successful authentication. */
export interface FinalisedAuth {
  readonly shell: IShell;
  /**
   * Lines to print BEFORE the shell becomes active — what the SSH layer
   * said while connecting (the known_hosts notice, the server's pre-auth
   * banner) and the server's own message of the day. The caller writes
   * them to the host terminal so the SSH push looks like a real login.
   */
  readonly banner: readonly string[];
}

export type FinaliseAuthOutcome =
  | ({ kind: 'success' } & FinalisedAuth)
  /** `ssh user@host cmd` — the command already ran on the remote, over a
   *  real exec channel. `lines` is what it wrote. */
  | { kind: 'exec'; banner: string[]; lines: string[]; exitCode: number }
  | { kind: 'prompt'; lines: string[]; pendingInput: PendingInputDirective }
  /** The server refuses the session outright (host-key mismatch, too many failures, ForceCommand=internal-sftp) — the caller must NOT re-prompt for a password. */
  | { kind: 'refused'; message: string };

function promptDirective(event: Extract<LoginEvent, { kind: 'prompt' }>): PendingInputDirective {
  return { kind: event.secret ? 'password' : 'text', promptText: event.text };
}

function startLoginRun(auth: PendingSshAuth): LoginRun {
  const lines: string[] = [];
  let parked: LoginEvent | null = null;
  let waiter: ((event: LoginEvent) => void) | null = null;
  const io = new QueuedTerminalIO({
    writeLine: (text) => { lines.push(text); },
    beginPrompt: (text, secret) => {
      const event: LoginEvent = { kind: 'prompt', text, secret };
      if (waiter !== null) {
        const deliver = waiter;
        waiter = null;
        deliver(event);
      } else {
        parked = event;
      }
    },
    endPrompt: () => undefined,
  });
  const request = {
    device: auth.sourceDevice!,
    localUser: auth.sourceUser ?? auth.user,
    user: auth.user,
    host: auth.host,
    address: auth.address,
    port: auth.port,
    io,
    strict: auth.strict ?? 'ask' as const,
    algorithms: auth.algorithms,
  };
  const dialler = sshDiallerOf(auth.sourceDevice);
  let dialled: DialledSsh | null = null;
  const login: Promise<LoginOutcome> = dialler !== null
    ? dialler.dialSsh(auth.typedArguments, io).then((result) => { dialled = result; return result.outcome; })
    : auth.execCommand !== undefined ? openWireSshConnection(request) : openWireSshShell(request);
  const release = (outcome: LoginOutcome): void => {
    if (dialled !== null) dialled.release();
    else if (outcome.kind === 'connected') outcome.session.disconnect();
  };
  const settled = login.then(async (outcome): Promise<RunOutcome> => {
    if (outcome.kind !== 'connected' || 'channel' in outcome || auth.execCommand === undefined) return outcome;
    try {
      return await runExecOverTheWire(auth, auth.execCommand, io, outcome.session, dialled?.endpoint?.host ?? auth.host);
    } finally {
      release(outcome);
    }
  });
  const run: LoginRun = {
    io, lines, settled, release,
    endpoint: () => dialled?.endpoint ?? null,
    get parked() { return parked; },
    set parked(event) { parked = event; },
    nextEvent: () => {
      if (parked !== null) {
        const event = parked;
        parked = null;
        return Promise.resolve(event);
      }
      return Promise.race([
        settled.then((outcome): LoginEvent => ({ kind: 'settled', outcome })),
        new Promise<LoginEvent>((resolve) => { waiter = resolve; }),
      ]);
    },
  };
  return run;
}

function drain(run: LoginRun): string[] {
  return run.lines.splice(0);
}

export function abandonPendingAuth(auth: PendingSshAuth): void {
  auth.run?.io.cancel();
}

export async function finalisePendingAuth(
  auth: PendingSshAuth,
  password: string,
): Promise<FinaliseAuthOutcome> {
  if (!auth.sourceDevice) {
    return {
      kind: 'refused',
      message: `ssh: connect to host ${auth.host} port ${auth.port}: Network is unreachable`,
    };
  }
  const run = auth.run ??= startLoginRun(auth);
  let event = await run.nextEvent();
  if (event.kind === 'prompt') {
    run.io.submitInput(password);
    event = await run.nextEvent();
    if (event.kind === 'prompt') {
      run.parked = event;
      return { kind: 'prompt', lines: drain(run), pendingInput: promptDirective(event) };
    }
  }
  return outcomeOf(auth, run, event.outcome);
}

async function outcomeOf(
  auth: PendingSshAuth, run: LoginRun, outcome: RunOutcome,
): Promise<FinaliseAuthOutcome> {
  const said = drain(run);
  if (outcome.kind === 'executed') return { kind: 'exec', banner: said, lines: outcome.lines, exitCode: outcome.exitCode };
  if (outcome.kind !== 'connected') {
    if (outcome.kind === 'cancelled') return { kind: 'refused', message: '' };
    if (outcome.kind === 'host-key-changed') {
      return { kind: 'refused', message: [...said, 'Host key verification failed.'].join('\n') };
    }
    if (outcome.kind === 'auth-failed') {
      return { kind: 'refused', message: said.join('\n') };
    }
    return { kind: 'refused', message: [...said, outcome.message].filter((line) => line !== '').join('\n') };
  }
  if (!('channel' in outcome)) return { kind: 'refused', message: said.join('\n') };

  const channel = outcome.channel;
  await channel.untilQuiet?.();
  if (!channel.isOpen) {
    run.release(outcome);
    const closing = (channel.takeUnclaimedOutput?.() ?? '').replace(/\n+$/, '');
    return { kind: 'refused', message: closing };
  }
  const greeting = (channel.initialMotd?.() ?? '').replace(/\n+$/, '');
  const motd = greeting === '' ? [] : greeting.split('\n').filter((line) => line.length > 0);
  const reached = run.endpoint() ?? auth;
  const opening = channel.initialPrompt?.() ?? null;
  const promptHost = (opening !== null ? parseBashPrompt(opening)?.hostname : undefined) ?? reached.host;
  const local = outcome.session.localEndpoint;
  const clientIp = local?.ip ?? auth.sourceIp ?? '0.0.0.0';
  const clientPort = local?.port ?? 0;
  const wire = new SshInteractiveSubShell(
    outcome.session, channel, reached.user, reached.host,
    `/home/${reached.user}`,
    () => run.release(outcome),
    promptHost,
    establishedSessionLiveness(outcome.session, auth.sourceDevice!, reached.address),
  );
  const shell = new WireRemoteShell({
    device: auth.sourceDevice!,
    user: reached.user,
    remoteHost: reached.host,
    primaryKind: channel.loginShellKind?.() ?? 'bash',
    wire,
    sshConnection: `${clientIp} ${clientPort} ${reached.address} ${reached.port}`,
    sshClient: `${clientIp} ${clientPort} ${reached.port}`,
  });
  return { kind: 'success', shell, banner: [...said, ...motd] };
}

async function runExecOverTheWire(
  auth: PendingSshAuth, command: string, io: QueuedTerminalIO, session: SshSession, closingHost: string,
): Promise<ExecOutcome> {
  const channel = session.openExecChannel(command, auth.onTerminal ? remoteTerminalOptions({
    show: (line) => io.writeLine(line),
    ask: (prompt, secret) => io.readInput(prompt, secret).catch(() => null),
  }) : undefined);
  if (!channel.ok) return { kind: 'rejected', message: 'ssh: failed to open exec channel' };
  const result = await channel.value.execute();
  const stdout = result.unshownStdout === undefined ? result.stdout : result.unshownStdout.replace(/^\n/, '');
  const text = [stdout, result.stderr].filter((part) => part.length > 0).join('').replace(/\n+$/, '');
  return {
    kind: 'executed',
    lines: [
      ...(text === '' ? [] : text.split('\n')),
      ...(auth.onTerminal && !auth.quiet ? [connectionClosedLine(closingHost)] : []),
    ],
    exitCode: result.exitCode,
  };
}
