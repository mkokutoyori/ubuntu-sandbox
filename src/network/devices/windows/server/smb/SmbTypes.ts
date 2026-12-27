/**
 * SmbTypes — shared data model for the SMB file-server layer
 * (PRD-Windows-Server.md §5 P3). PDUs ride TCP/445 as plain JSON
 * objects (the same "typed object over a real TcpConnection"
 * convention `SshServerHandler` already uses for SSH — no binary SMB2
 * wire encoding, an explicit non-goal per PRD §3.4).
 */

import type { SmbProtocol } from './SmbDialect';

export const FILE_OPEN_FOR_BACKUP_INTENT = 0x00004000;

export interface SmbOpenOptions { createOptions?: number }

export type SharePermission = 'Full' | 'Change' | 'Read';

export interface SmbShare {
  readonly name: string;
  readonly path: string;
  readonly description: string;
  readonly special: boolean;
  /** principal ("Everyone", a user name, a group name) → granted access. */
  readonly permissions: Map<string, SharePermission>;
  encryptData?: boolean;
}

export interface SmbShareView {
  name: string;
  path: string;
  description: string;
  special: boolean;
  encryptData: boolean;
  permissions: Array<{ principal: string; access: SharePermission }>;
}

export interface SmbSessionEntry {
  readonly id: number;
  readonly clientComputerName: string;
  readonly clientIp: string;
  readonly user: string;
  readonly shares: Set<string>;
  readonly connectedAtMs: number;
  numOpens: number;
  readonly dialect: SmbProtocol;
  readonly encrypted: boolean;
  readonly terminate: () => void;
}

export interface SmbSessionView {
  id: number;
  clientComputerName: string;
  clientIp: string;
  user: string;
  shares: string[];
  numOpens: number;
  dialect: string;
  encrypted: boolean;
  secondsExists: number;
}

// ── Wire PDUs (client → server) ─────────────────────────────────────────────

export interface SmbNegotiateRequest { op: 'negotiate'; dialects?: SmbProtocol[]; signingRequired?: boolean }
export interface SmbSessionSetupRequest { op: 'session_setup'; username: string; password: string; workstation?: string; encrypt?: boolean; signingRequired?: boolean }
export interface SmbTreeConnectRequest { op: 'tree_connect'; share: string }
export interface SmbTreeDisconnectRequest { op: 'tree_disconnect'; treeId: number }
export interface SmbReadRequest extends SmbOpenOptions { op: 'read'; treeId: number; path: string }
export interface SmbWriteRequest extends SmbOpenOptions { op: 'write'; treeId: number; path: string; content: string; declaredSize?: number }
export interface SmbListRequest extends SmbOpenOptions { op: 'list'; treeId: number; path: string }
export interface SmbStatRequest extends SmbOpenOptions { op: 'stat'; treeId: number; path: string }
export interface SmbMkdirRequest extends SmbOpenOptions { op: 'mkdir'; treeId: number; path: string }
export interface SmbDeleteRequest extends SmbOpenOptions { op: 'delete'; treeId: number; path: string }
export interface SmbRmdirRequest extends SmbOpenOptions { op: 'rmdir'; treeId: number; path: string }
export interface SmbRenameRequest extends SmbOpenOptions { op: 'rename'; treeId: number; path: string; target: string; replace?: boolean }
export interface SmbSetAttributesRequest extends SmbOpenOptions { op: 'set_attributes'; treeId: number; path: string; attributes: string[] }
export interface SmbSetTimesRequest extends SmbOpenOptions { op: 'set_times'; treeId: number; path: string; modified: number }
export interface SmbVolumeInfoRequest { op: 'volume_info'; treeId: number }
export interface SmbLogoffRequest { op: 'logoff' }
/** What a real client sends as FSCTL_DFS_GET_REFERRALS: asks this server which share a namespace path actually lives on. */
export interface SmbDfsReferralRequest { op: 'dfs_referral'; path: string }
/** What `net view \\server` asks: the shares this server offers, as NetShareEnum does over the SRVSVC pipe. */
export interface SmbShareEnumRequest { op: 'share_enum' }

export type SmbRequest =
  | SmbNegotiateRequest | SmbSessionSetupRequest | SmbTreeConnectRequest
  | SmbTreeDisconnectRequest | SmbReadRequest | SmbWriteRequest | SmbListRequest
  | SmbStatRequest | SmbMkdirRequest | SmbDeleteRequest | SmbRmdirRequest | SmbRenameRequest
  | SmbSetAttributesRequest | SmbSetTimesRequest | SmbVolumeInfoRequest
  | SmbLogoffRequest | SmbDfsReferralRequest | SmbShareEnumRequest;

// ── Wire PDUs (server → client) ──────────────────────────────────────────────

export interface SmbListEntry {
  name: string;
  isDirectory: boolean;
  size: number;
  modified: number;
  created: number;
  attributes: string[];
}

export interface SmbVolumeInfo { label: string; serial: string; capacity: number; free: number }

/** One row of a share enumeration: what `net view` prints per share. */
export interface SmbEnumeratedShare { name: string; type: 'Disk' | 'IPC'; comment: string; special: boolean }

export interface SmbErrorResponse {
  ok: false;
  status: 'STATUS_LOGON_FAILURE' | 'STATUS_ACCOUNT_LOCKED_OUT' | 'STATUS_ACCOUNT_DISABLED' | 'STATUS_LOGON_TYPE_NOT_GRANTED' | 'STATUS_ACCESS_DENIED' | 'STATUS_BAD_NETWORK_NAME'
    | 'STATUS_OBJECT_NAME_NOT_FOUND' | 'STATUS_NETWORK_NAME_DELETED' | 'STATUS_OBJECT_PATH_NOT_FOUND'
    | 'STATUS_NOT_FOUND' | 'STATUS_OBJECT_NAME_COLLISION' | 'STATUS_DIRECTORY_NOT_EMPTY'
    | 'STATUS_NOT_A_DIRECTORY' | 'STATUS_FILE_IS_A_DIRECTORY' | 'STATUS_VIRUS_INFECTED' | 'STATUS_OBJECT_NAME_INVALID'
    | 'STATUS_INVALID_PARAMETER' | 'STATUS_SHARING_VIOLATION' | 'STATUS_CANNOT_DELETE';
  message: string;
}

export type SmbResponse =
  | { ok: true; dialect: string; signingRequired?: boolean }
  | { ok: true; sessionId: number }
  | { ok: true; treeId: number }
  | { ok: true }
  | { ok: true; content: string }
  | { ok: true; entries: SmbListEntry[] }
  | { ok: true; node: SmbListEntry; canonical: string }
  | { ok: true; volume: SmbVolumeInfo }
  | { ok: true; targets: string[] }
  | { ok: true; shares: SmbEnumeratedShare[] }
  | SmbErrorResponse;
