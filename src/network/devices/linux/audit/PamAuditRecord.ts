import { IPAddress, IPv6Address } from '@/network/core/types';
import type { PamAuditEvent, PamChoice } from '../pam/PamHandle';
import { PamFlag, PamReturn } from '../pam/PamReturnCode';
import type { AcctMessage } from './AuditUserMessage';

const RECORD_OF: Readonly<Record<Exclude<PamChoice, 'setcred'>, readonly [string, string]>> = {
  authenticate: ['USER_AUTH', 'authentication'],
  open_session: ['USER_START', 'session_open'],
  close_session: ['USER_END', 'session_close'],
  acct_mgmt: ['USER_ACCT', 'accounting'],
  chauthtok: ['USER_CHAUTHTOK', 'chauthtok'],
};

function credentialRecord(flags: number): string {
  if ((flags & PamFlag.ESTABLISH_CRED) !== 0) return 'CRED_ACQ';
  if ((flags & (PamFlag.REINITIALIZE_CRED | PamFlag.REFRESH_CRED)) !== 0) return 'CRED_REFR';
  return (flags & PamFlag.DELETE_CRED) !== 0 ? 'CRED_DISP' : 'USER_ERR';
}

function moduleName(path: string): string {
  return path.replace(/^.*\//, '').replace(/\.so$/, '');
}

export function pamAuditRecord(
  event: PamAuditEvent,
  place: { readonly exe: string; readonly ownTty: string | null; readonly ownHostname: string; resolve(host: string): string | null },
): { readonly type: string; readonly message: AcctMessage } {
  const [type, stage] = event.choice === 'setcred' ? [credentialRecord(event.flags), 'setcred'] : RECORD_OF[event.choice];
  const grantors = event.grantors.length === 0 ? '?' : event.grantors.map(moduleName).join(',');
  const tty = event.tty === null ? place.ownTty : event.tty === '' ? null : event.tty;
  const remote = event.rhost === '' ? null : event.rhost;
  const localTerminal = tty !== null && /^(pts|tty|\/dev\/tty)/.test(tty);
  return {
    type,
    message: {
      op: `PAM:${stage} grantors=${grantors}`,
      name: event.code !== PamReturn.USER_UNKNOWN && event.user !== null ? event.user : '?',
      id: null, exe: place.exe, tty, success: event.code === PamReturn.SUCCESS,
      hostname: remote ?? (localTerminal ? place.ownHostname : null),
      addr: remote === null ? null : IPAddress.tryParse(remote) !== null || IPv6Address.tryParse(remote) !== null ? remote : place.resolve(remote),
    },
  };
}
