import { refusalReason, type PolkitDecision } from '../polkit/Polkit';

export interface BusError {
  readonly name: string;
  readonly message: string;
}

export const INVALID_ARGS = 'org.freedesktop.DBus.Error.InvalidArgs';
export const FAILED = 'org.freedesktop.DBus.Error.Failed';
export const INTERACTIVE_AUTHORIZATION_REQUIRED = 'org.freedesktop.DBus.Error.InteractiveAuthorizationRequired';
export const ACCESS_DENIED_ERROR = 'org.freedesktop.DBus.Error.AccessDenied';

export const busError = (name: string, message: string): BusError => ({ name, message });

export const invalidArgument = (message: string): BusError => busError(INVALID_ARGS, message);

export function polkitRefusal(decision: PolkitDecision): BusError | null {
  if (decision === 'granted') return null;
  return busError(decision === 'denied' ? ACCESS_DENIED_ERROR : INTERACTIVE_AUTHORIZATION_REQUIRED, refusalReason(decision));
}

export type Authorizer = (action: string, interactive: boolean) => PolkitDecision;
