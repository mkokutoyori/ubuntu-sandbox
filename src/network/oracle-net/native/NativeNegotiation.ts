import { ORACLE_ERRORS, oracleErrorCode } from '@/database/oracle/OracleConfig';
import { bytesToHex, hexToBytes } from '@/crypto/encoding';
import { generateModpKeyPair, modpFromHex, modpGroup, modpSharedSecret, modpToHex, type ModpGroup, type ModpKeyPair } from '@/crypto/dh/modp';
import { NativeChannel, type NativeServicesInUse } from './NativeChannel';
import { agreeOn, type Agreement, type NativeService, type NativeServicesOffer } from './NativeServiceOffer';
import {
  SERVICE_NUMBER, chosenAlgorithm, decodeNativeServices, decodeOffer, encodeNativeServices, encodeOffer, type NativeServiceBlock,
} from './NativeServicesPacket';

const EXCHANGE_GROUP = 2;
const SERVICES: readonly NativeService[] = ['encryption', 'integrity'];
const CONFLICTS = { INCOMPATIBLE: ORACLE_ERRORS.ORA_12660, NO_COMMON_ALGORITHM: ORACLE_ERRORS.ORA_12650 } as const;

function exchangeGroup(): ModpGroup {
  const group = modpGroup(EXCHANGE_GROUP);
  if (group === undefined) throw new Error(`no group ${EXCHANGE_GROUP}`);
  return group;
}

const publicBytes = (pair: ModpKeyPair): Uint8Array => hexToBytes(modpToHex(pair.publicKey));

function channelFor(side: 'SERVER' | 'CLIENT', own: ModpKeyPair, peerKey: Uint8Array, services: NativeServicesInUse): NativeChannel | null {
  const secret = modpSharedSecret(own, modpFromHex(bytesToHex(peerKey)));
  return secret === null ? null : new NativeChannel(side, hexToBytes(modpToHex(secret)), services);
}

const protects = (services: NativeServicesInUse): boolean => services.encryption !== null || services.integrity !== null;

export class NativeServerNegotiation {
  private readonly keys = generateModpKeyPair(exchangeGroup());
  private services: NativeServicesInUse | null = null;

  constructor(private readonly offer: NativeServicesOffer) {}

  answer(request: Uint8Array): { readonly reply: Uint8Array; readonly settled: 'REFUSED' | 'PLAIN' | 'AWAITING_KEY' } | null {
    const blocks = decodeNativeServices(request);
    if (blocks === null) return null;
    const agreements = SERVICES.map((service): Agreement => {
      const wanted = decodeOffer(blocks, service);
      return wanted === null ? { conflict: 'INCOMPATIBLE' } : agreeOn(wanted, this.offer[service]);
    });
    const [encryption, integrity] = agreements.map((agreement) => ('algorithm' in agreement ? agreement.algorithm : null));
    const services = { encryption: encryption?.name ?? null, integrity: integrity?.name ?? null };
    const refused = agreements.some((agreement) => 'conflict' in agreement);
    const reply = encodeNativeServices(SERVICES.map((service, index): NativeServiceBlock => {
      const agreement = agreements[index];
      const key = service === 'integrity' && !refused && protects(services) ? [publicBytes(this.keys)] : [];
      return {
        service: SERVICE_NUMBER[service],
        error: 'conflict' in agreement ? oracleErrorCode(CONFLICTS[agreement.conflict]) : 0,
        fields: [Uint8Array.of('algorithm' in agreement ? agreement.algorithm?.id ?? 0 : 0), ...key],
      };
    }));
    if (refused) return { reply, settled: 'REFUSED' };
    this.services = services;
    return { reply, settled: protects(services) ? 'AWAITING_KEY' : 'PLAIN' };
  }

  complete(request: Uint8Array): NativeChannel | null {
    const key = decodeNativeServices(request)?.find(({ service }) => service === SERVICE_NUMBER.integrity)?.fields[0];
    return key === undefined || this.services === null ? null : channelFor('SERVER', this.keys, key, this.services);
  }
}

export type ClientOutcome =
  | { readonly error: string }
  | { readonly channel: NativeChannel | null; readonly key: Uint8Array | null };

export class NativeClientNegotiation {
  constructor(private readonly offer: NativeServicesOffer) {}

  request(): Uint8Array {
    return encodeOffer(this.offer);
  }

  settle(reply: Uint8Array): ClientOutcome {
    const blocks = decodeNativeServices(reply);
    if (blocks === null) return { error: ORACLE_ERRORS.ORA_12699 };
    const failure = Object.values(CONFLICTS).find((text) => blocks.some(({ error }) => error !== 0 && error === oracleErrorCode(text)));
    if (failure !== undefined) return { error: failure };
    const [encryption, integrity] = SERVICES.map((service) => blocks.find((block) => block.service === SERVICE_NUMBER[service]));
    const services = {
      encryption: chosenAlgorithm(encryption?.fields[0]?.[0], 'encryption'), integrity: chosenAlgorithm(integrity?.fields[0]?.[0], 'integrity'),
    };
    if (!protects(services)) return { channel: null, key: null };
    const peerKey = integrity?.fields[1];
    const keys = generateModpKeyPair(exchangeGroup());
    const channel = peerKey === undefined ? null : channelFor('CLIENT', keys, peerKey, services);
    if (channel === null) return { error: ORACLE_ERRORS.ORA_12699 };
    return { channel, key: encodeNativeServices([{ service: SERVICE_NUMBER.integrity, error: 0, fields: [publicBytes(keys)] }]) };
  }
}
