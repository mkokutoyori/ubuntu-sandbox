/**
 * SmbClient — outbound SMB dialer used by `net use` and by UNC-path
 * access from cmd (`dir \\srv\share`, `copy`, `type`) and PowerShell
 * (PRD-Windows-Server.md §5 P3).
 *
 * Unlike the outbound SSH client (which resolves the remote device
 * object directly and calls its methods), this dials the REAL per-device
 * `TcpStack` — real TCP handshake, real routing/cables/ACLs, real RST on
 * a stopped LanmanServer, real "no route" when a cable is unplugged.
 * `TcpStack.connect()` and cable delivery are synchronous in this
 * simulator (see TcpStack.ts), so the whole negotiate → session-setup →
 * tree-connect handshake below completes inline, one request at a time.
 */

import { commonSystemError } from '../../commonNetMessages';
import type { TcpStack, TcpSocket } from '@/network/tcp/TcpStack';
import { synchronousDialFailure } from '@/network/tcp/dial';
import type { TcpDialFailure } from '@/network/tcp/types';
import { FILE_OPEN_FOR_BACKUP_INTENT, type SmbEnumeratedShare, type SmbListEntry, type SmbVolumeInfo } from './SmbTypes';
import { isSmbProtocol, SMB2_AND_LATER, supportsEncryption, type SmbProtocol } from './SmbDialect';

export interface SmbConnection {
  readonly shareName: string;
  readonly dialect: SmbProtocol;
  readonly encrypted: boolean;
  readonly signed: boolean;
  /** Whether the session is still live — false once the peer closed it or the link that carried it went down. */
  isConnected(): boolean;
  read(path: string): { ok: boolean; content?: string; error?: string };
  write(path: string, content: string, declaredSize?: number): { ok: boolean; error?: string };
  list(path: string): { ok: boolean; entries?: SmbListEntry[]; error?: string };
  stat(path: string): { ok: boolean; node?: SmbListEntry; canonical?: string; error?: string };
  mkdir(path: string): { ok: boolean; error?: string };
  remove(path: string): { ok: boolean; error?: string };
  removeDirectory(path: string): { ok: boolean; error?: string };
  rename(path: string, target: string, replace?: boolean): { ok: boolean; error?: string };
  setAttributes(path: string, attributes: string[]): { ok: boolean; error?: string };
  setModified(path: string, modified: number): { ok: boolean; error?: string };
  volumeInfo(): { ok: boolean; volume?: SmbVolumeInfo; error?: string };
  withBackupIntent<T>(work: () => T): T;
  disconnect(): void;
}

export type SmbConnectFailureReason = TcpDialFailure['dialFailed'] | 'host-unreachable';

interface SmbConnectFailure {
  readonly ok: false;
  readonly error: string;
  readonly systemErrorCode: number;
  readonly connectFailure: SmbConnectFailureReason;
}

export interface SmbDialResult {
  ok: boolean;
  /** net.exe-style multi-line error message (e.g. "System error 53 has occurred…"). */
  error?: string;
  systemErrorCode?: number;
  connection?: SmbConnection;
  connectFailure?: SmbConnectFailureReason;
  negotiationFailed?: boolean;
  encryptionUnsupported?: boolean;
}

export interface SmbTransportOptions {
  dialects?: readonly SmbProtocol[];
  encrypt?: boolean;
  sign?: boolean;
  ntlmV1?: boolean;
  port?: number;
}

const SMB_PORT = 445;

export type SmbMappingRequirements = Pick<SmbTransportOptions, 'encrypt' | 'sign'>;

interface Negotiated { dialect: SmbProtocol; serverRequiresSigning: boolean }

function negotiate(socket: TcpSocket, options: SmbTransportOptions): Negotiated | null {
  const answer = roundTrip(socket, { op: 'negotiate', dialects: [...(options.dialects ?? SMB2_AND_LATER)], signingRequired: options.sign === true });
  if (!answer?.ok || !isSmbProtocol(answer.dialect)) return null;
  return { dialect: answer.dialect, serverRequiresSigning: answer.signingRequired === true };
}

const sessionSetupRequest = (opts: { username: string; password: string; workstation?: string; apReq?: Uint8Array } & SmbTransportOptions): Record<string, unknown> => ({
  op: 'session_setup', username: opts.username, ...(opts.apReq === undefined ? { password: opts.password } : { apReq: [...opts.apReq] }), workstation: opts.workstation,
  encrypt: opts.encrypt === true, signingRequired: opts.sign === true,
  ...(opts.ntlmV1 === true ? { ntlmV1: true } : {}),
});

const encryptionUnmet = (options: SmbTransportOptions, negotiated: Negotiated): boolean =>
  options.encrypt === true && !supportsEncryption(negotiated.dialect);

/** Send one request and synchronously capture the (single) reply. */
function roundTrip(socket: TcpSocket, payload: Record<string, unknown>): Record<string, unknown> | null {
  let response: Record<string, unknown> | null = null;
  const unsubscribe = socket.onData((data) => {
    try { response = JSON.parse(String(data)) as Record<string, unknown>; } catch { /* ignore */ }
  });
  socket.write(JSON.stringify(payload));
  unsubscribe();
  return response;
}

const ERR_NETWORK_PATH_NOT_FOUND = { error: commonSystemError(53), code: 53 };
const ERR_CONNECTION_REFUSED = { error: commonSystemError(1225), code: 1225 };

function connectFailure(stack: TcpStack, targetIp: string, socket: TcpSocket | null): SmbConnectFailure {
  const reason = socket?.connectRefused === true ? 'refused'
    : stack.awaitsUnresolvedNeighbour(targetIp) ? 'host-unreachable'
      : synchronousDialFailure(stack, targetIp, socket);
  const e = reason === 'refused' ? ERR_CONNECTION_REFUSED : ERR_NETWORK_PATH_NOT_FOUND;
  return { ok: false, error: e.error, systemErrorCode: e.code, connectFailure: reason };
}

const ERR_BAD_CREDENTIALS = { error: commonSystemError(1326), code: 1326 };
const ERR_ACCOUNT_LOCKED_OUT = { error: commonSystemError(1909), code: 1909 };
const ERR_LOGON_TYPE_NOT_GRANTED = { error: commonSystemError(1385), code: 1385 };
const ERR_ACCOUNT_DISABLED = { error: commonSystemError(1331), code: 1331 };

const SESSION_SETUP_FAILURES: Readonly<Record<string, { error: string; code: number }>> = {
  STATUS_ACCOUNT_LOCKED_OUT: ERR_ACCOUNT_LOCKED_OUT,
  STATUS_ACCOUNT_DISABLED: ERR_ACCOUNT_DISABLED,
  STATUS_LOGON_TYPE_NOT_GRANTED: ERR_LOGON_TYPE_NOT_GRANTED,
};

const sessionSetupFailure = (reply: Record<string, unknown> | null): { error: string; code: number } =>
  SESSION_SETUP_FAILURES[String(reply?.status ?? '')] ?? ERR_BAD_CREDENTIALS;
const ERR_ACCESS_DENIED = { error: commonSystemError(5), code: 5 };
const ERR_NAME_NOT_FOUND = { error: commonSystemError(67), code: 67 };

/**
 * FSCTL_DFS_GET_REFERRALS: ask a namespace server which share a
 * `\\domain\namespace[\folder]` path actually lives on. Returns the
 * targets it offers, most-preferred first, or an empty list when this
 * server hosts no such namespace.
 */
export function requestDfsReferral(opts: {
  tcpStack: TcpStack;
  targetIp: string;
  username: string;
  password: string;
  workstation?: string;
  path: string;
}): string[] {
  const socket = opts.tcpStack.connect(opts.targetIp, SMB_PORT);
  if (!socket || socket.state !== 'established') return [];
  try {
    if (negotiate(socket, {}) === null) return [];
    if (!roundTrip(socket, sessionSetupRequest(opts))?.ok) return [];
    const referral = roundTrip(socket, { op: 'dfs_referral', path: opts.path });
    if (!referral?.ok) return [];
    const targets = referral.targets;
    return Array.isArray(targets) ? targets.map(String) : [];
  } finally {
    roundTrip(socket, { op: 'logoff' });
    socket.close();
  }
}

/**
 * NetShareEnum: ask a server which shares it offers. `net view` reads
 * this — an enumeration is a question put to the machine opposite, never
 * a look inside it.
 */
export function requestShareEnum(opts: {
  tcpStack: TcpStack;
  targetIp: string;
  username: string;
  password: string;
  workstation?: string;
} & SmbTransportOptions): { ok: boolean; shares?: SmbEnumeratedShare[]; error?: string; systemErrorCode?: number; connectFailure?: SmbConnectFailureReason; negotiationFailed?: boolean; encryptionUnsupported?: boolean } {
  const socket = opts.tcpStack.connect(opts.targetIp, opts.port ?? SMB_PORT);
  if (!socket || socket.state !== 'established') return connectFailure(opts.tcpStack, opts.targetIp, socket);
  try {
    const negotiated = negotiate(socket, opts);
    if (negotiated === null) {
      return { ok: false, error: ERR_NETWORK_PATH_NOT_FOUND.error, systemErrorCode: ERR_NETWORK_PATH_NOT_FOUND.code, negotiationFailed: true };
    }
    const probe = roundTrip(socket, sessionSetupRequest(opts));
    if (!probe?.ok) {
      const failure = sessionSetupFailure(probe);
      return { ok: false, error: failure.error, systemErrorCode: failure.code };
    }
    if (encryptionUnmet(opts, negotiated)) {
      return { ok: false, error: ERR_ACCESS_DENIED.error, systemErrorCode: ERR_ACCESS_DENIED.code, encryptionUnsupported: true };
    }
    const answer = roundTrip(socket, { op: 'share_enum' });
    if (!answer?.ok) {
      return { ok: false, error: ERR_ACCESS_DENIED.error, systemErrorCode: ERR_ACCESS_DENIED.code };
    }
    const shares = answer.shares;
    return { ok: true, shares: Array.isArray(shares) ? shares as SmbEnumeratedShare[] : [] };
  } finally {
    roundTrip(socket, { op: 'logoff' });
    socket.close();
  }
}

export function dialSmbShare(opts: {
  tcpStack: TcpStack;
  targetIp: string;
  shareName: string;
  username: string;
  password: string;
  workstation?: string;
  apReq?: Uint8Array;
} & SmbTransportOptions): SmbDialResult {
  const socket = opts.tcpStack.connect(opts.targetIp, opts.port ?? SMB_PORT);
  if (!socket || socket.state !== 'established') return connectFailure(opts.tcpStack, opts.targetIp, socket);

  const negotiated = negotiate(socket, opts);
  if (negotiated === null) {
    socket.close();
    return { ok: false, error: ERR_NETWORK_PATH_NOT_FOUND.error, systemErrorCode: ERR_NETWORK_PATH_NOT_FOUND.code, negotiationFailed: true };
  }

  const setup = roundTrip(socket, sessionSetupRequest(opts));
  if (!setup?.ok) {
    socket.close();
    const failure = sessionSetupFailure(setup);
    return { ok: false, error: failure.error, systemErrorCode: failure.code };
  }

  const tree = roundTrip(socket, { op: 'tree_connect', share: opts.shareName });
  if (!tree?.ok) {
    socket.close();
    const status = (tree as { status?: string } | null)?.status;
    const e = status === 'STATUS_ACCESS_DENIED' ? ERR_ACCESS_DENIED : ERR_NAME_NOT_FOUND;
    return { ok: false, error: e.error, systemErrorCode: e.code };
  }

  if (encryptionUnmet(opts, negotiated)) {
    roundTrip(socket, { op: 'logoff' });
    socket.close();
    return { ok: false, error: ERR_ACCESS_DENIED.error, systemErrorCode: ERR_ACCESS_DENIED.code, encryptionUnsupported: true };
  }

  const treeId = tree.treeId as number;
  const encrypted = tree.encrypted === true;
  const signingRequired = opts.sign === true || negotiated.serverRequiresSigning;
  let disconnected = false;
  let createOptions = 0;
  socket.onClose?.(() => { disconnected = true; });

  /**
   * A request that draws no answer means the far end is gone — the link
   * dropped, or the server stopped. TCP itself stays `established` until
   * it times out, so the redirector learns it here, the way a real one
   * learns on the next use rather than the instant a cable is pulled.
   */
  const exchange = (payload: Record<string, unknown>): Record<string, unknown> | null => {
    const answer = roundTrip(socket, payload);
    if (answer === null) disconnected = true;
    return answer;
  };

  const call = (payload: Record<string, unknown>): { ok: boolean; reply: Record<string, unknown>; error?: string } => {
    if (disconnected) return { ok: false, reply: {}, error: 'The specified network name is no longer available.' };
    const r = exchange({ ...payload, treeId, ...(createOptions === 0 ? {} : { createOptions }) });
    return r?.ok
      ? { ok: true, reply: r }
      : { ok: false, reply: {}, error: (r as { message?: string } | null)?.message ?? 'The specified network name is no longer available.' };
  };
  const outcome = (payload: Record<string, unknown>): { ok: boolean; error?: string } => {
    const r = call(payload);
    return r.ok ? { ok: true } : { ok: false, error: r.error };
  };

  const connection: SmbConnection = {
    shareName: opts.shareName,
    dialect: negotiated.dialect,
    encrypted,
    signed: signingRequired && !encrypted,
    isConnected: () => !disconnected && socket.state === 'established',
    read(path: string) {
      const r = call({ op: 'read', path });
      return r.ok ? { ok: true, content: r.reply.content as string } : { ok: false, error: r.error };
    },
    write: (path: string, content: string, declaredSize?: number) => outcome({ op: 'write', path, content, ...(declaredSize === undefined ? {} : { declaredSize }) }),
    list(path: string) {
      const r = call({ op: 'list', path });
      return r.ok ? { ok: true, entries: r.reply.entries as SmbListEntry[] } : { ok: false, error: r.error };
    },
    stat(path: string) {
      const r = call({ op: 'stat', path });
      return r.ok
        ? { ok: true, node: r.reply.node as SmbListEntry, canonical: r.reply.canonical as string }
        : { ok: false, error: r.error };
    },
    mkdir: (path: string) => outcome({ op: 'mkdir', path }),
    remove: (path: string) => outcome({ op: 'delete', path }),
    removeDirectory: (path: string) => outcome({ op: 'rmdir', path }),
    rename: (path: string, target: string, replace = false) => outcome({ op: 'rename', path, target, replace }),
    setAttributes: (path: string, attributes: string[]) => outcome({ op: 'set_attributes', path, attributes }),
    setModified: (path: string, modified: number) => outcome({ op: 'set_times', path, modified }),
    volumeInfo() {
      const r = call({ op: 'volume_info' });
      return r.ok ? { ok: true, volume: r.reply.volume as SmbVolumeInfo } : { ok: false, error: r.error };
    },
    withBackupIntent(work) {
      const previous = createOptions;
      createOptions = previous | FILE_OPEN_FOR_BACKUP_INTENT;
      try { return work(); } finally { createOptions = previous; }
    },
    disconnect() {
      if (disconnected) return;
      roundTrip(socket, { op: 'tree_disconnect', treeId });
      roundTrip(socket, { op: 'logoff' });
      socket.close();
    },
  };
  return { ok: true, connection };
}
