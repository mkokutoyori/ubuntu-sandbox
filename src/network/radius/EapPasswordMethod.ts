import { EAP_TYPE, type EapPacket, type EapType, computeEapMd5Response, decodeEapPacket, encodeEapPacket, verifyEapMd5Response } from './eap';
import { randomOpaqueToken } from './authenticators';
import { PeapMsChapV2InnerAuthPeer, PeapMsChapV2InnerAuthServer } from './eaptls/PeapMsChapV2InnerAuth';
import type { InnerAuthPeer } from './eaptls/InnerAuth';
import type { RadiusUser } from './types';

export type EapPasswordType = Extract<EapType, 'md5-challenge' | 'mschapv2' | 'gtc'>;

export interface EapPasswordMethods {
  readonly preferred: EapPasswordType;
  readonly offered: readonly EapPasswordType[];
  readonly gtcChallenge?: string;
}

export const EVERY_PASSWORD_METHOD: EapPasswordMethods = { preferred: 'md5-challenge', offered: ['md5-challenge', 'mschapv2', 'gtc'] };

export interface EapPasswordAnswer {
  readonly next: EapPacket | null;
  readonly result: 'accept' | 'reject' | null;
}

export interface EapPasswordConversation {
  readonly type: EapPasswordType;
  start(identifier: number): EapPacket;
  answer(response: EapPacket, user: RadiusUser | undefined): EapPasswordAnswer;
}

const GTC_CHALLENGE = 'Password: ';

const verdict = (accepted: boolean): EapPasswordAnswer => ({ next: null, result: accepted ? 'accept' : 'reject' });

function md5Conversation(): EapPasswordConversation {
  const challenge = randomOpaqueToken(16);
  return {
    type: 'md5-challenge',
    start: (identifier) => ({ type: 'eap', code: 'request', identifier, eapType: 'md5-challenge', md5Challenge: challenge }),
    answer: (response, user) => verdict(user !== undefined && !!response.md5Response
      && verifyEapMd5Response(response.identifier, response.md5Response, user.password, challenge)),
  };
}

function gtcConversation(challenge = GTC_CHALLENGE): EapPasswordConversation {
  return {
    type: 'gtc',
    start: (identifier) => ({ type: 'eap', code: 'request', identifier, eapType: 'gtc', gtcText: challenge }),
    answer: (response, user) => verdict(user !== undefined && !!response.gtcText && response.gtcText === user.password),
  };
}

function mschapv2Conversation(username: string): EapPasswordConversation {
  let known: RadiusUser | undefined;
  let server: PeapMsChapV2InnerAuthServer | null = null;
  return {
    type: 'mschapv2',
    start: (identifier) => {
      server = new PeapMsChapV2InnerAuthServer(() => known, undefined, username, identifier);
      return decodeEapPacket(server.start()) as EapPacket;
    },
    answer: (response, user) => {
      known = user;
      const { next, result } = server?.handle(encodeEapPacket(response)) ?? { next: null, result: 'reject' as const };
      return { next: next === null ? null : decodeEapPacket(next), result };
    },
  };
}

export function openPasswordConversation(type: EapPasswordType, username: string, gtcChallenge?: string): EapPasswordConversation {
  if (type === 'mschapv2') return mschapv2Conversation(username);
  return type === 'gtc' ? gtcConversation(gtcChallenge) : md5Conversation();
}

export interface EapCredentials {
  readonly identity: string;
  readonly password: string;
}

const NAK_PREFERENCE: readonly EapPasswordType[] = ['mschapv2', 'md5-challenge', 'gtc'];

export class EapPasswordPeer implements InnerAuthPeer {
  private readonly mschapv2: PeapMsChapV2InnerAuthPeer;

  constructor(private readonly credentials: EapCredentials, private readonly only?: EapPasswordType) {
    this.mschapv2 = new PeapMsChapV2InnerAuthPeer(credentials.identity, credentials.password);
  }

  handle(incoming: Uint8Array): { next: Uint8Array; result: 'success' | 'failure' | null } {
    const request = decodeEapPacket(incoming);
    const identifier = request?.identifier ?? 0;
    const answer = (packet: Partial<EapPacket>, result: 'success' | null) =>
      ({ next: encodeEapPacket({ type: 'eap', code: 'response', identifier, ...packet }), result });
    if (request?.eapType === 'identity') return answer({ eapType: 'identity', payload: this.credentials.identity }, null);
    const accepted = NAK_PREFERENCE.filter((type) => this.only === undefined || type === this.only);
    if (!accepted.some((type) => type === request?.eapType)) {
      return answer({ eapType: 'nak', nakTypes: accepted.map((type) => EAP_TYPE[type]) }, null);
    }
    if (request?.eapType === 'mschapv2') return this.mschapv2.handle(incoming);
    if (request?.eapType === 'gtc') return answer({ eapType: 'gtc', gtcText: this.credentials.password }, 'success');
    return answer({ eapType: 'md5-challenge', md5Response: computeEapMd5Response(identifier, this.credentials.password, request?.md5Challenge ?? '') }, 'success');
  }
}
