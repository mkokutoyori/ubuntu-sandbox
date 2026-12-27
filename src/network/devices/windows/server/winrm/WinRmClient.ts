/**
 * WinRmClient — outbound WinRM dialer used by `Invoke-Command
 * -ComputerName`, `Enter-PSSession`, `Test-WSMan` (PRD-Windows-Server.md
 * §5 P4). Real TCP/5985 dial through the device's `TcpStack` — genuine
 * routing/cables/firewalls, not a topology-wide lookup — replacing the
 * `findHostByAddress` shortcut the pre-P4 remoting provider used.
 */

import type { TcpStack, TcpSocket } from '@/network/tcp/TcpStack';
import type { TcpStream } from '@/network/tcp/types';
import { TlsClientSession } from '@/network/tls/TlsClientSession';
import { tlsClientStream } from '@/network/tls/TlsClientStream';
import { CertificateVerifier, certificateMatchesHostname, validityProblem, type VerificationReason } from '@/network/pki/CertificateVerifier';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import type { StartedWork } from '@/powershell/nativeAsync';
import { bytesToBase64 } from '@/crypto/encoding';
import { JsonMessageAssembler } from '../JsonMessageAssembler';
import type { WinRmShellReply, WinRmShellCompletion } from './WinRmShell';
import { WINRM_HTTP_PORT } from '../../WindowsWinRmConfig';

export interface WinRmDialResult {
  ok: boolean;
  error?: string;
}

const SERVICE_NOT_RUNNING = 'WinRM cannot complete the operation. Verify that the WinRM service is running on the destination.';
export const WINRM_UNREACHABLE = 'WinRM cannot complete the operation. Verify that the specified computer name is valid, that the computer '
  + 'is accessible over the network, and that a firewall exception for the WinRM service is enabled and allows '
  + 'access from this computer.';

export const WINRM_CANNOT_CONNECT = 'The client cannot connect to the destination specified in the request. Verify that the service on the destination '
  + 'is running and is accepting requests. Consult the logs and documentation for the WS-Management service running on the destination, '
  + 'most commonly IIS or WinRM. If the destination is the WinRM service, run the following command on the destination to analyze and '
  + 'configure the WinRM service: "winrm quickconfig".';
export const WINRM_BAD_CREDENTIALS = 'The user name or password is incorrect.';
export const WINRM_ACCESS_DENIED = 'Access is denied.';
export const WINRM_NAME_NOT_RESOLVED = 'The WinRM client cannot process the request because the server name cannot be resolved.';
export const WINRM_UNTRUSTED_HOST = 'The WinRM client cannot process the request. If the authentication scheme is different from Kerberos, '
  + 'or if the client computer is not joined to a domain, then HTTPS transport must be used or the destination machine must be added to the '
  + 'TrustedHosts configuration setting. Use winrm.cmd to configure TrustedHosts. Note that computers in the TrustedHosts list might not be '
  + 'authenticated. You can get more information about that by running the following command: winrm help config.';
export const WINRM_ADDRESS_NEEDS_CREDENTIAL = 'The WinRM client cannot process the request. Default authentication may be used with an IP address '
  + 'under the following conditions: the transport is HTTPS or the destination is in the TrustedHosts list, and explicit credentials are provided. '
  + 'Use winrm.cmd to configure TrustedHosts. Note that computers in the TrustedHosts list might not be authenticated. '
  + 'For more information on how to set TrustedHosts run the following command: winrm help config.';

export interface WinRmConnectionRequest {
  readonly computerName: string;
  readonly credential?: { username: string; password: string };
  readonly useSsl?: boolean;
  readonly port?: number;
  readonly skipCaCheck?: boolean;
  readonly skipCnCheck?: boolean;
  readonly throughRpc?: boolean;
}

function roundTrip(socket: TcpStream, payload: Record<string, unknown>): Record<string, unknown> | null {
  const assembler = new JsonMessageAssembler();
  let response: Record<string, unknown> | null = null;
  const unsubscribe = socket.onData((data) => {
    response ??= assembler.push(String(data))[0] ?? null;
  });
  socket.write(JSON.stringify(payload));
  unsubscribe();
  return response;
}

export interface WinRmTls {
  readonly serverName: string;
  readonly trustAnchors: readonly X509Certificate[];
  readonly skipCaCheck: boolean;
  readonly skipCnCheck: boolean;
  readonly clockMs: () => number;
}

interface WinRmChannelRequest {
  port?: number;
  tls?: WinRmTls;
  tcpStack: TcpStack;
  targetIp: string;
  credential?: { username: string; password: string };
  apReq?: Uint8Array;
  unreachable?: string;
  workstation?: string;
}

type WinRmChannel = { ok: true; socket: TcpStream; alive: () => boolean } | { ok: false; error: string };

type SecuredStream = { readonly stream: TcpStream } | { readonly error: string };

const OUTSIDE_VALIDITY: readonly (VerificationReason | null)[] = ['expired', 'not-yet-valid'];

function secured(socket: TcpSocket, target: string, port: number, tls: WinRmTls): SecuredStream {
  const verifier = new CertificateVerifier({ trustAnchors: tls.trustAnchors, clock: tls.clockMs });
  const session = new TlsClientSession({ verifier, serverName: tls.serverName, allowUntrustedPeer: true, verifyHostname: false });
  const stream = tlsClientStream(socket, session);
  const certificate = session.peerCertificate;
  if (stream === null || certificate === null) return { error: WINRM_UNREACHABLE };
  const wrongDate = OUTSIDE_VALIDITY.includes(session.peerVerificationReason);
  const refusals = [
    ...(tls.skipCaCheck || session.peerVerified || wrongDate ? [] : ['The SSL certificate is signed by an unknown certificate authority.']),
    ...(tls.skipCnCheck || certificateMatchesHostname(certificate, tls.serverName) ? []
      : ['The SSL certificate contains a common name (CN) that does not match the hostname.']),
    ...(wrongDate || validityProblem(certificate, tls.clockMs()) !== null ? ['The SSL certificate is expired.'] : []),
  ];
  if (refusals.length === 0) return { stream };
  stream.close();
  return { error: `The server certificate on the destination computer (${target}:${port}) has the following errors:\n${refusals.join('\n')}` };
}

function openWinRmChannel(opts: WinRmChannelRequest): WinRmChannel {
  const port = opts.port ?? WINRM_HTTP_PORT;
  const attempt = opts.tcpStack.open(opts.targetIp, port);
  const connection = attempt.socket;
  if (connection === null) {
    return { ok: false, error: opts.unreachable ?? (attempt.outcome === 'refused' ? WINRM_CANNOT_CONNECT : WINRM_UNREACHABLE) };
  }
  const wrapped = opts.tls === undefined ? { stream: connection as unknown as TcpStream } : secured(connection, opts.tls.serverName, port, opts.tls);
  if ('error' in wrapped) return { ok: false, error: wrapped.error };
  const socket = wrapped.stream;
  const negotiate = roundTrip(socket, { op: 'negotiate' });
  if (!negotiate?.ok) {
    socket.close();
    return { ok: false, error: SERVICE_NOT_RUNNING };
  }
  const auth = opts.apReq
    ? roundTrip(socket, { op: 'krbAuth', apReq: bytesToBase64(opts.apReq) })
    : roundTrip(socket, { op: 'auth', username: opts.credential?.username ?? '', password: opts.credential?.password ?? '', workstation: opts.workstation });
  if (!auth?.ok) {
    socket.close();
    return { ok: false, error: (auth as { message?: string } | null)?.message ?? WINRM_ACCESS_DENIED };
  }
  return { ok: true, socket, alive: () => connection.state === 'established' };
}

/**
 * Windows Event Forwarding push (PRD-Wecutil.md §2.1 P4) — dial + real
 * negotiate/auth (same wire path as a runspace), then a `wecPush` op
 * carrying the matching event. Authenticates as the SOURCE machine's own
 * computer account (`<hostname>$` + its domain secret) — a computer
 * account is a first-class Kerberos principal in this simulator's KDC
 * already (`KdcSession.handleAsReq`), so no new server-side credential
 * path is needed. One real dial per forwarded event (same one-shot
 * pattern as `Send-MailMessage`), not a persistent channel.
 */
export function pushForwardedEvent(opts: {
  tcpStack: TcpStack;
  targetIp: string;
  username: string;
  password: string;
  workstation?: string;
  subscriptionId: string;
  sourceMachine: string;
  event: { eventId: number; timeGenerated: string; message: string; sourceLogName: string };
}): WinRmDialResult {
  const channel = openWinRmChannel({
    tcpStack: opts.tcpStack,
    targetIp: opts.targetIp,
    credential: { username: opts.username, password: opts.password },
    workstation: opts.workstation,
    unreachable: 'WinRM cannot complete the operation: the collector is not reachable.',
  });
  if (channel.ok === false) return { ok: false, error: channel.error };

  const push = roundTrip(channel.socket, {
    op: 'wecPush', subscriptionId: opts.subscriptionId, sourceMachine: opts.sourceMachine, event: opts.event,
  });
  channel.socket.close();
  if (!push?.ok) {
    return { ok: false, error: (push as { message?: string } | null)?.message ?? 'The event could not be forwarded.' };
  }
  return { ok: true };
}

export interface WinRmRunResult {
  ok: boolean;
  output?: string;
  error?: string;
}

export function runWinRmRequest(opts: {
  tcpStack: TcpStack;
  targetIp: string;
  request: Record<string, unknown>;
  credential?: { username: string; password: string };
  apReq?: Uint8Array;
  workstation?: string;
}): WinRmRunResult {
  const channel = openWinRmChannel(opts);
  if (channel.ok === false) return { ok: false, error: channel.error };
  const run = roundTrip(channel.socket, opts.request);
  channel.socket.close();
  if (!run?.ok) return { ok: false, error: (run as { message?: string } | null)?.message ?? WINRM_ACCESS_DENIED };
  return { ok: true, output: String(run.output ?? '') };
}

export type WinRmRunspaceOpening =
  | { readonly ok: true; readonly runspace: WinRmRunspace }
  | { readonly ok: false; readonly error: string };

export class WinRmRunspace {
  private readonly assembler = new JsonMessageAssembler();
  private waiting: { resolve(reply: Record<string, unknown>): void; reject(error: Error): void } | null = null;
  private tail: Promise<unknown> = Promise.resolve();
  private closed = false;
  private currentPrompt = '';

  private constructor(
    private readonly socket: TcpStream,
    private readonly connected: () => boolean,
    private readonly pathAlive: () => boolean,
  ) {
    socket.onData((chunk) => {
      for (const reply of this.assembler.push(String(chunk))) {
        const pending = this.waiting;
        this.waiting = null;
        pending?.resolve(reply);
      }
    });
    socket.onClose?.(() => this.lose());
  }

  static open(opts: WinRmChannelRequest & { pathAlive: () => boolean }): WinRmRunspaceOpening {
    const channel = openWinRmChannel(opts);
    if (channel.ok === false) return channel;
    const runspace = new WinRmRunspace(channel.socket, channel.alive, opts.pathAlive);
    const started = runspace.start({ op: 'shell_open' });
    if (!('value' in started)) void started.pending.catch(() => undefined);
    const reply = 'value' in started ? started.value : { ok: false, message: WINRM_UNREACHABLE };
    if (!reply.ok) {
      runspace.close();
      return { ok: false, error: String(reply.message ?? WINRM_ACCESS_DENIED) };
    }
    runspace.currentPrompt = String(reply.prompt ?? '');
    return { ok: true, runspace };
  }

  get prompt(): string {
    return this.currentPrompt;
  }

  get isOpen(): boolean {
    return !this.closed && this.connected() && this.pathAlive();
  }

  async run(line: string): Promise<WinRmShellReply> {
    const reply = await this.request({ op: 'shell_run', line });
    if (!reply.ok) throw new Error(String(reply.message ?? WINRM_ACCESS_DENIED));
    this.currentPrompt = String(reply.prompt ?? this.currentPrompt);
    return { output: String(reply.output ?? ''), prompt: this.currentPrompt, ended: reply.ended === true };
  }

  invoke(invocation: Record<string, unknown>): StartedWork<Record<string, unknown>> {
    const started = this.start({ op: 'invoke', ...invocation });
    return 'value' in started ? started : { pending: started.pending.catch((error: unknown) => ({ ok: false, message: error instanceof Error ? error.message : String(error) })) };
  }

  async complete(line: string): Promise<WinRmShellCompletion> {
    const reply = await this.request({ op: 'shell_complete', line });
    if (!reply.ok) throw new Error(String(reply.message ?? WINRM_ACCESS_DENIED));
    const candidates = Array.isArray(reply.candidates) ? reply.candidates.map(String) : [];
    return { candidates, start: typeof reply.start === 'number' ? reply.start : null };
  }

  close(): void {
    if (this.closed) return;
    const wasOpen = this.isOpen;
    this.closed = true;
    if (wasOpen) this.socket.write(JSON.stringify({ op: 'shell_close' }));
    this.socket.close();
  }

  private lose(): void {
    this.closed = true;
    const pending = this.waiting;
    this.waiting = null;
    pending?.reject(new Error(WINRM_UNREACHABLE));
  }

  private request(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    const turn = this.tail.then(() => this.exchange(payload));
    this.tail = turn.catch(() => undefined);
    return turn;
  }

  private exchange(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    const started = this.start(payload);
    return 'value' in started ? Promise.resolve(started.value) : started.pending;
  }

  private start(payload: Record<string, unknown>): StartedWork<Record<string, unknown>> {
    if (!this.isOpen) return { value: { ok: false, message: WINRM_UNREACHABLE } };
    if (this.waiting !== null) return { value: { ok: false, message: 'The session availability is Busy.' } };
    let answered: Record<string, unknown> | null = null;
    const pending = new Promise<Record<string, unknown>>((resolve, reject) => {
      this.waiting = { resolve: (reply) => { answered = reply; resolve(reply); }, reject };
    });
    this.socket.write(JSON.stringify(payload));
    return answered === null ? { pending } : { value: answered };
  }
}
