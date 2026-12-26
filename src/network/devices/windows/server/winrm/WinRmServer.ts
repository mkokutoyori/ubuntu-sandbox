/**
 * WinRmServerHandler — server-side endpoint registered on TCP port 5985
 * (PRD-Windows-Server.md §5 P4). Mirrors `SshServerHandler`/`SmbServerHandler`:
 * a fresh handler per accepted connection, JSON ops over the real
 * `TcpConnection`.
 */

import type { TcpStream as TcpConnection } from '@/network/tcp/types';
import type { WindowsUserManager } from '../../WindowsUserManager';
import { verifyApReq, type KerberosServiceIdentity } from '@/network/kerberos/ApReqVerifier';
import { base64ToBytes } from '@/crypto/encoding';
import { JsonMessageAssembler } from '../JsonMessageAssembler';
import type { WinRmShellHost } from './WinRmShell';
import { ERROR_ACCESS_DENIED, POWERSHELL_RESOURCE_URI, type WinRmJournal } from './WinRmEvents';
import { stripLocalQualifier } from '../../LocalAccountName';
import { WINRM_ACCESS_DENIED, WINRM_BAD_CREDENTIALS } from './WinRmClient';
import { WinRmHttpFront, opensHttpRequest } from './WinRmHttpFront';
import { KERBEROS_NETWORK_LOGON, NTLM_NETWORK_LOGON } from '../../events';

export interface WinRmIdentity {
  readonly sam: string;
  readonly viaDomain: boolean;
}

export interface WinRmCommandResult {
  readonly ok: boolean;
  readonly output?: string;
  readonly message?: string;
}

export type WinRmMechanism = 'Negotiate' | 'Kerberos' | 'Basic';

export const WINRM_SHELL_REFUSED = 'The WS-Management service cannot process the request. The service is configured to not accept any remote shell requests.';

function mechanismRefusal(offered: readonly WinRmMechanism[]): string {
  return 'The WinRM client cannot process the request. The authentication mechanism requested by the client is not supported by the server or '
    + 'unencrypted traffic is disabled in the service configuration. Verify the unencrypted traffic setting in the service configuration or specify '
    + `one of the authentication mechanisms supported by the server. Possible authentication mechanisms reported by server: ${offered.join(' ')}`;
}

export interface WinRmServerContext {
  hostname: string;
  journal?: WinRmJournal;
  mechanisms?: () => readonly WinRmMechanism[];
  allowsRemoteShell?: () => boolean;
  accountLabel?: (sam: string, viaDomain: boolean) => string;
  userMgr: WindowsUserManager;
  kerberos?: KerberosServiceIdentity;
  runCommand?: (line: string, identity: WinRmIdentity) => WinRmCommandResult;
  openShell?: (identity: WinRmIdentity) => WinRmShellHost | null;
  refreshPolicy?: (scope: 'both' | 'computer' | 'user', delayMinutes: number, identity: WinRmIdentity) => WinRmCommandResult;
  heldByDirectory?: (username: string) => boolean;
  /** Domain-account fallback (PRD-Windows-Server.md §5 P6) — see `SmbServerContext.domainAuth`. */
  domainAuth?: (username: string, password: string) => { ok: boolean; sam: string; groups: string[]; authoritative?: boolean; cause?: 'unknown-user' | 'bad-password' | 'disabled' | 'locked' } | null;
  /** Windows Event Collector (PRD-Wecutil.md §2.1 P4) — absent on a
   *  machine that isn't acting as a collector, so `wecPush` answers an
   *  honest error rather than a silent fake success. */
  wec?: {
    receiveForwardedEvent(subscriptionId: string, sourceMachine: string, event: {
      eventId: number; timeGenerated: string; message: string; sourceLogName: string;
    }): { ok: boolean; message: string };
  };
}

export class WinRmServerHandler {
  constructor(private readonly ctx: WinRmServerContext) {}

  register(conn: TcpConnection, clientIp?: string, clientName?: string, clientPort?: number): void {
    const reply = (msg: Record<string, unknown>) => conn.write(JSON.stringify(msg));
    const assembler = new JsonMessageAssembler();
    let identity: WinRmIdentity | null = null;
    let shell: WinRmShellHost | null = null;

    const connection = (package_: 'NTLM' | 'Kerberos', validatedElsewhere = false, workstation?: string) => (clientIp === undefined ? undefined : {
      ...(validatedElsewhere ? { validatedElsewhere } : {}),
      workstation: workstation ?? clientName ?? clientIp, ipAddress: clientIp,
      ...(clientPort === undefined ? {} : { ipPort: String(clientPort) }), processId: '0x0', processName: '-',
      ...(package_ === 'NTLM'
        ? NTLM_NETWORK_LOGON
        : KERBEROS_NETWORK_LOGON),
    });

    conn.onClose?.(() => {
      if (identity !== null) this.ctx.userMgr.recordNetworkLogoff?.(identity.sam);
      shell?.close();
      shell = null;
    });

    const mechanisms = (): readonly WinRmMechanism[] => this.ctx.mechanisms?.() ?? ['Negotiate', 'Kerberos'];
    const authenticated = (who: WinRmIdentity, mechanism: string): void => {
      this.ctx.journal?.(169, this.ctx.accountLabel?.(who.sam, who.viaDomain) ?? who.sam, mechanism);
    };

    const handle = (parsed: Record<string, unknown>): void => {
      const op = parsed.op as string | undefined;
      const wanted: WinRmMechanism | null = op === 'auth' ? 'Negotiate' : op === 'krbAuth' ? 'Kerberos' : null;
      if (wanted !== null && !mechanisms().includes(wanted)) {
        reply({ ok: false, message: mechanismRefusal(mechanisms()) });
        return;
      }

      if (op === 'negotiate') {
        reply({ ok: true, protocol: 'WS-Management' });
        return;
      }

      if (op === 'auth') {
        const typed = String(parsed.username ?? '');
        const username = stripLocalQualifier(typed, this.ctx.hostname);
        const password = String(parsed.password ?? '');
        const claimed = parsed.workstation === undefined ? undefined : String(parsed.workstation);
        const account = this.ctx.heldByDirectory?.(typed) ? undefined : this.ctx.userMgr.getUser(username);
        const localOk = account?.enabled && this.ctx.userMgr.checkPassword(username, password, 3, false, false);
        const domain = localOk ? null : this.ctx.domainAuth?.(typed, password) ?? null;
        const domainOk = domain?.ok === true;
        const sam = username.includes('\\') ? username.slice(username.indexOf('\\') + 1) : username.split('@')[0];
        if (localOk || domainOk) this.ctx.userMgr.recordNetworkLogon?.(localOk ? username : sam, true, connection('NTLM', !localOk && domain?.authoritative !== true, claimed));
        else {
          const cause = account === undefined ? (domain?.cause ?? 'unknown-user') : !account.enabled ? 'disabled' : 'bad-password';
          this.ctx.userMgr.recordNetworkLogon?.(username, false, connection('NTLM', false, claimed), cause);
        }
        if (!localOk && !domainOk) {
          reply({ ok: false, message: WINRM_BAD_CREDENTIALS });
          return;
        }
        identity = { sam: username.includes('\\') ? username.slice(username.indexOf('\\') + 1) : username.split('@')[0], viaDomain: !localOk };
        authenticated(identity, 'NTLM');
        reply({ ok: true });
        return;
      }

      if (op === 'krbAuth') {
        const bytes = base64ToBytes(String(parsed.apReq ?? ''));
        const sam = this.ctx.kerberos ? verifyApReq(bytes, this.ctx.kerberos) : null;
        if (sam === null) {
          reply({ ok: false, message: 'The Kerberos authentication failed.' });
          return;
        }
        identity = { sam, viaDomain: true };
        authenticated(identity, 'Kerberos');
        this.ctx.userMgr.recordNetworkLogon?.(sam, true, connection('Kerberos'));
        reply({ ok: true });
        return;
      }

      if (op === 'gpupdate') {
        if (identity === null) {
          reply({ ok: false, message: WINRM_ACCESS_DENIED });
          return;
        }
        const scope = String(parsed.scope ?? 'both');
        if (!this.ctx.refreshPolicy || !['both', 'computer', 'user'].includes(scope)) {
          reply({ ok: false, message: 'The Group Policy client service is not available on this computer.' });
          return;
        }
        reply({ ...this.ctx.refreshPolicy(scope as 'both' | 'computer' | 'user', Number(parsed.delayMinutes ?? 0), identity) });
        return;
      }

      if (op === 'run') {
        if (identity === null) {
          reply({ ok: false, message: WINRM_ACCESS_DENIED });
          return;
        }
        if (!this.ctx.runCommand) {
          reply({ ok: false, message: 'The WinRM shell service is not available on this computer.' });
          return;
        }
        reply({ ...this.ctx.runCommand(String(parsed.line ?? ''), identity) });
        return;
      }

      if (op === 'shell_open') {
        if (identity === null) {
          reply({ ok: false, message: WINRM_ACCESS_DENIED });
          return;
        }
        if (!this.ctx.openShell) {
          reply({ ok: false, message: 'The WinRM shell service is not available on this computer.' });
          return;
        }
        if (this.ctx.allowsRemoteShell?.() === false) {
          reply({ ok: false, message: WINRM_SHELL_REFUSED });
          return;
        }
        shell?.close();
        shell = this.ctx.openShell(identity);
        if (shell === null) this.ctx.journal?.(192, ERROR_ACCESS_DENIED);
        else this.ctx.journal?.(91, POWERSHELL_RESOURCE_URI);
        reply(shell === null ? { ok: false, message: WINRM_ACCESS_DENIED } : { ok: true, prompt: shell.prompt() });
        return;
      }

      if (op === 'shell_run') {
        if (shell === null) {
          reply({ ok: false, message: 'The WinRM shell is not open.' });
          return;
        }
        shell.run(String(parsed.line ?? '')).then(
          (outcome) => reply({ ok: true, ...outcome }),
          (error: unknown) => reply({ ok: false, message: error instanceof Error ? error.message : String(error) }),
        );
        return;
      }

      if (op === 'invoke') {
        if (shell === null) {
          reply({ ok: false, message: 'The WinRM shell is not open.' });
          return;
        }
        const answer = shell.invoke(parsed);
        if (answer instanceof Promise) {
          answer.then(reply, (error: unknown) => reply({ ok: false, message: error instanceof Error ? error.message : String(error) }));
        } else {
          reply(answer);
        }
        return;
      }

      if (op === 'shell_complete') {
        if (shell === null) {
          reply({ ok: false, message: 'The WinRM shell is not open.' });
          return;
        }
        reply({ ok: true, ...shell.complete(String(parsed.line ?? '')) });
        return;
      }

      if (op === 'shell_close') {
        shell?.close();
        shell = null;
        return;
      }

      if (op === 'wecPush') {
        if (identity === null) {
          reply({ ok: false, message: WINRM_ACCESS_DENIED });
          return;
        }
        if (!this.ctx.wec) {
          reply({ ok: false, message: 'The Windows Event Collector service is not available on this computer.' });
          return;
        }
        const subscriptionId = String(parsed.subscriptionId ?? '');
        const sourceMachine = String(parsed.sourceMachine ?? '');
        const event = parsed.event as { eventId: number; timeGenerated: string; message: string; sourceLogName: string };
        const res = this.ctx.wec.receiveForwardedEvent(subscriptionId, sourceMachine, event);
        reply(res);
      }
    };

    let front: WinRmHttpFront | null = null;
    conn.onData((data) => {
      const chunk = String(data);
      if (front === null && identity === null && opensHttpRequest(chunk)) front = new WinRmHttpFront(conn, mechanisms);
      if (front !== null) {
        front.push(chunk);
        return;
      }
      for (const parsed of assembler.push(chunk)) handle(parsed);
    });
  }
}

