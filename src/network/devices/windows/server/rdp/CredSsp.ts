import type { WindowsLogonFailureCause } from '../../events';

export interface RdpCredentials {
  readonly username: string;
  readonly password: string;
}

export interface CredSspRequest extends RdpCredentials {
  readonly kind: 'credssp-request';
}

export interface CredSspResponse {
  readonly kind: 'credssp-response';
  readonly ok: boolean;
  readonly failure?: WindowsLogonFailureCause;
}

export interface RdpAuthContext {
  localName?(username: string): string;
  checkLocal(username: string, password: string, logonType: number): WindowsLogonFailureCause | null;
  checkDomain?(username: string, password: string): boolean;
}

export function verifyCredentials(
  context: RdpAuthContext, { username, password }: RdpCredentials, logonType: number,
): WindowsLogonFailureCause | null {
  const local = context.checkLocal(context.localName?.(username) ?? username, password, logonType);
  if (local === 'unknown-user' && context.checkDomain?.(username, password)) return null;
  return local;
}
