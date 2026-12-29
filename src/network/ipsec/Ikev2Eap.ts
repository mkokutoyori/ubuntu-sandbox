import { secretField, type SharedSecret } from '../core/secrets/SharedSecret';
import type { EapPasswordType } from '../radius/EapPasswordMethod';
import type { InnerAuthPeer } from '../radius/eaptls/InnerAuth';
import type { Ikev2Identity } from './Ikev2Identity';
import type { EapRequestSeen } from './IPSecTypes';
import type { PeerAuthorization } from './IkeCertAuthConfig';

export const EAP_METHOD = 'eap';
export const EAP_CREDENTIALS_TIMEOUT_S = { least: 45, usual: 90, most: 180 } as const;

const METHOD_KEYWORD: Readonly<Record<EapPasswordType, string>> = { gtc: 'gtc', 'md5-challenge': 'md5', mschapv2: 'mschapv2' };

export interface Ikev2LocalEap {
  method?: EapPasswordType;
  username?: string;
  password?: SharedSecret;
}

export interface Ikev2RemoteEap {
  queryIdentity?: boolean;
  timeoutSeconds?: number;
}

export interface EapAnswer {
  readonly next: Uint8Array | null;
  readonly result: 'accept' | 'reject' | null;
}

export interface EapResponder {
  start(): Uint8Array | null | Promise<Uint8Array | null>;
  handle(incoming: Uint8Array): EapAnswer | Promise<EapAnswer>;
  authenticatedUser(): string | null;
  claimedUser?(): string | null;
  hasRefused?(): boolean;
}

export interface EapResponderRequest {
  readonly list: string | undefined;
  readonly identity: Ikev2Identity;
  readonly queryIdentity: boolean;
}

export interface EapInitiator {
  readonly verifyServer?: (certificate: unknown, authorization?: PeerAuthorization) => string | null;
  readonly onRequest?: (request: EapRequestSeen) => boolean;
  openPeer(identityRequested: boolean): InnerAuthPeer | null;
}

export interface EapCredentialsRequest {
  readonly asksUsername: boolean;
  readonly identity: string;
}

const secretWords = (secret: SharedSecret | undefined): string => (secret === undefined ? '' : ` password ${secretField(secret)}`);

export function localEapLine({ method, username, password }: Ikev2LocalEap): string {
  return `${EAP_METHOD}${method === undefined ? '' : ` ${METHOD_KEYWORD[method]}`}${username === undefined ? '' : ` username ${username}`}${secretWords(password)}`;
}

export function remoteEapLines({ queryIdentity, timeoutSeconds }: Ikev2RemoteEap): string[] {
  const lines = [...(queryIdentity ? [`${EAP_METHOD} query-identity`] : []), ...(timeoutSeconds === undefined ? [] : [`${EAP_METHOD} timeout ${timeoutSeconds}`])];
  return lines.length === 0 ? [EAP_METHOD] : lines;
}
