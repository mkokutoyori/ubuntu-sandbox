/**
 * SSH server event types + Observer-style event bus.
 *
 * Reference: DESIGN-SSH-SFTP.md section 8.
 *
 * The bus is the single integration point between the SSH transport layer
 * (SshServerHandler) and reactive subscribers: SshSyslogger writes auth.log
 * lines, Fail2banAgent counts failures and bans through iptables,
 * SshSessionTracker can count concurrent sessions, etc. Adding a new
 * reactor never requires touching the handler — just subscribe.
 */

import type { ChannelType } from '../channels/ISshChannel';

/**
 * Reason an SSH connection was terminated. Maps to OpenSSH disconnect codes
 * where applicable (SSH2_DISCONNECT_*).
 */
export type DisconnectReason =
  | 'client_disconnect'
  | 'auth_failed'
  | 'auth_grace_timeout'
  | 'too_many_failures'
  | 'host_key_rejected'
  | 'protocol_error'
  | 'admin_disconnect'
  /** La ligne a expiré faute d'activité — l'`exec-timeout` d'une VTY. */
  | 'exec_timeout'
  | 'throttled'
  | 'client-alive-timeout'
  | 'reset'
  | 'closed';

/**
 * Specific reason an auth attempt failed. Used by both the syslogger
 * (to produce OpenSSH-compatible messages) and the throttler.
 */
export type AuthFailureReason =
  | 'wrong_password'
  | 'wrong_key'
  | 'publickey_query'
  | 'method_disabled'
  | 'root_login_disabled'
  | 'user_not_allowed'
  | 'empty_password_disabled'
  | 'invalid_user'
  | 'throttled'
  | 'account_expired'
  | 'password_expired'
  | 'pam_account_denied'
  | 'unknown';

export interface SshEventPeer {
  readonly ip: string;
  readonly port?: number;
}

export interface SshAuthKeyEvidence {
  readonly keyType?: string;
  readonly keyFingerprint?: string;
  readonly certificate?: { keyId: string; serial: string; caType: string; caFingerprint: string };
}

export type SshServerEvent =
  | { kind: 'client_connected'; ip: string; port?: number; timestamp: number }
  | (SshAuthKeyEvidence & {
      kind: 'auth_success';
      user: string;
      method: string;
      ip: string;
      port?: number;
      fromHost?: string;
      timestamp?: number;
    })
  | (SshAuthKeyEvidence & {
      kind: 'auth_failure';
      user: string;
      reason: string;
      ip: string;
      method?: string;
      port?: number;
      fromHost?: string;
      validUser?: boolean;
      detail?: string;
      level?: 'info' | 'verbose';
      timestamp?: number;
    })
  | {
      kind: 'auth_invalid_user';
      user: string;
      ip: string;
      port?: number;
      timestamp?: number;
    }
  | {
      // Emitted when StrictModes refuses ~/.ssh or ~/.ssh/authorized_keys
      // before even looking at the offered key. Real sshd writes this as
      // `Authentication refused: bad ownership or modes for file <path>`.
      kind: 'auth_strict_modes_refused';
      user: string;
      ip: string;
      path: string;
      subject: 'file' | 'directory';
      port?: number;
      timestamp?: number;
    }
  | {
      // Emitted when sshdAcceptsLogin rejects on policy grounds before
      // any auth method runs. `reason` carries the human-readable
      // motive: `PermitRootLogin no`, `not in AllowUsers`, `DenyUsers
      // match`, etc.
      kind: 'auth_policy_refused';
      user: string;
      ip: string;
      reason: string;
      port?: number;
      timestamp?: number;
    }
  | {
      // Supplementary PAM account-phase line emitted alongside an
      // `auth_failure` (reason: 'password_expired') — real `pam_unix`
      // writes a distinct `expired password for user <u>` line in
      // addition to the generic authentication-failure line.
      kind: 'auth_account_phase';
      user: string;
      ip: string;
      port?: number;
      timestamp?: number;
    }
  | { kind: 'auth_log'; level: 'error' | 'info' | 'verbose'; text: string; peer?: SshEventPeer }
  | { kind: 'channel_opened'; user: string; channelType: ChannelType; peer?: SshEventPeer }
  | { kind: 'session_fatal'; user: string; text: string; peer?: SshEventPeer }
  | { kind: 'sftp_log'; user: string; program: 'sftp-server' | 'internal-sftp'; pid: number; text: string }
  | {
      kind: 'channel_closed';
      user: string;
      channelType: ChannelType;
      durationMs: number;
    }
  | {
      kind: 'client_disconnected';
      user: string;
      ip: string;
      port?: number;
      reason?: DisconnectReason;
      receivedDisconnect?: { readonly code: number; readonly description: string };
      authenticated?: boolean;
      validUser?: boolean;
      beforeIdentification?: boolean;
      timestamp?: number;
    };

export interface ISshServerEventBus {
  emit(event: SshServerEvent): void;
  on(
    type: SshServerEvent['kind'] | '*',
    handler: (event: SshServerEvent) => void,
  ): () => void;
}

export class SshServerEventBus implements ISshServerEventBus {
  private handlers = new Map<string, Array<(e: SshServerEvent) => void>>();

  emit(event: SshServerEvent): void {
    for (const key of [event.kind, '*']) {
      const list = this.handlers.get(key);
      if (!list) continue;
      // Iterate over a snapshot so handlers can dispose themselves safely.
      for (const h of [...list]) h(event);
    }
  }

  on(
    type: SshServerEvent['kind'] | '*',
    handler: (event: SshServerEvent) => void,
  ): () => void {
    const list = this.handlers.get(type) ?? [];
    list.push(handler);
    this.handlers.set(type, list);
    return () => {
      const cur = this.handlers.get(type) ?? [];
      this.handlers.set(
        type,
        cur.filter((h) => h !== handler),
      );
    };
  }
}
