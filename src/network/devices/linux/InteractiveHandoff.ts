import type { AtTyping } from './at/AtCommand';
import type { TlsPeerChannelPort, TlsStreamServerPort } from '@/network/crypto/openssl/OpenSslHost';

export interface TlsClientHandoff {
  readonly kind: 'tls-client';
  readonly channel: TlsPeerChannelPort;
  readonly version: string;
}

export interface TlsServerHandoff {
  readonly kind: 'tls-server';
  readonly controller: TlsStreamServerPort;
}

export interface AtHandoff {
  readonly kind: 'at';
  readonly typing: AtTyping;
}

export type InteractiveHandoff = TlsClientHandoff | TlsServerHandoff | AtHandoff;

export interface InteractiveHandoffPort {
  interactiveTerminal: boolean;
  interactiveOutput: ((line: string) => void) | null;
  takeInteractiveHandoff(): InteractiveHandoff | null;
}
