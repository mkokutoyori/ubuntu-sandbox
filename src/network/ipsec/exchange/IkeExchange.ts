import type {
  IkeAcceptMessage, IkeOfferMessage, IsakmpDeleteMessage, IsakmpDpdMessage, X509CertPayload,
} from '../IPSecTypes';

export type IkeExchangeKind =
  | 'main' | 'aggressive' | 'quick' | 'transaction' | 'informational'
  | 'sa-init' | 'auth' | 'create-child-sa';

export interface IkeHeader {
  readonly version: 1 | 2;
  readonly initiatorSpi: string;
  readonly responderSpi: string;
  readonly messageId: number;
  readonly fromInitiator: boolean;
}

export type IkeOfferPart = Partial<Omit<IkeOfferMessage, 'type' | 'step'>>;
export type IkeAcceptPart = Partial<Omit<IkeAcceptMessage, 'type' | 'step'>>;

export interface IkeExchangeMessage {
  readonly type: 'ike';
  readonly step: 'exchange';
  readonly header: IkeHeader;
  readonly kind: IkeExchangeKind;
  readonly number: number;
  readonly offer?: IkeOfferPart;
  readonly accept?: IkeAcceptPart;
  readonly eap?: string;
  readonly certPayload?: X509CertPayload;
  readonly reject?: string;
  readonly invalidKeGroup?: number;
  readonly rekeyIke?: boolean;
  readonly vendorIds?: readonly string[];
  readonly natTraversalPort?: boolean;
}

export type IkeDatagram = IkeExchangeMessage | IsakmpDpdMessage | IsakmpDeleteMessage;

export const UNSET_SPI = '0x0000000000000000';

export function isIkeExchange(payload: unknown): payload is IkeExchangeMessage {
  const candidate = payload as { type?: unknown; step?: unknown } | null | undefined;
  return candidate?.type === 'ike' && candidate.step === 'exchange';
}

export function isIkeDatagram(payload: unknown): payload is IkeDatagram {
  const type = (payload as { type?: unknown } | null | undefined)?.type;
  return isIkeExchange(payload) || type === 'isakmp-dpd' || type === 'isakmp-delete';
}
