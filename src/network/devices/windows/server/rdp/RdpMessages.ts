import type { WindowsLogonFailureCause } from '../../events';

export interface RdpDesktopScreen {
  readonly output: string;
  readonly prompt: string;
  readonly cleared: boolean;
  readonly pending: { readonly kind: 'password' | 'text'; readonly promptText: string } | null;
  readonly closed: boolean;
  readonly errorInfo?: number;
}

export interface RdpDesktop {
  open(): Promise<RdpDesktopScreen>;
  type(line: string): Promise<RdpDesktopScreen>;
  answer(value: string): Promise<RdpDesktopScreen>;
}

export type RdpDesktopRequest =
  | { readonly kind: 'desktop-open' }
  | { readonly kind: 'type'; readonly line: string }
  | { readonly kind: 'answer'; readonly value: string };

export interface RdpServerSecurityData {
  readonly kind: 'server-security-data';
  readonly serverRandom: string;
  readonly modulus: string;
  readonly exponent: string;
}

export interface RdpSecurityExchange {
  readonly kind: 'security-exchange';
  readonly encryptedClientRandom: string;
}

export interface RdpClientInfo {
  readonly kind: 'client-info';
  readonly username?: string;
  readonly password?: string;
  readonly clientName?: string;
}

export const ERRINFO_SERVER_INSUFFICIENT_PRIVILEGES = 0x00000009;
export const ERRINFO_RPC_INITIATED_DISCONNECT_BY_USER = 0x0000000b;
export const ERRINFO_LOGOFF_BY_USER = 0x0000000c;

export type RdpLogonAnswer =
  | { readonly kind: 'session'; readonly sessionId: number }
  | { readonly kind: 'error-info'; readonly code: number; readonly failure?: WindowsLogonFailureCause };

export async function answerRequest(desktop: RdpDesktop, request: RdpDesktopRequest): Promise<RdpDesktopScreen> {
  switch (request.kind) {
    case 'desktop-open': return desktop.open();
    case 'type': return desktop.type(request.line);
    case 'answer': return desktop.answer(request.value);
  }
}
