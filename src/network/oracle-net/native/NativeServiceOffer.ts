import { netParameter } from '../NetParameterFile';

export type ServiceLevel = 'REJECTED' | 'ACCEPTED' | 'REQUESTED' | 'REQUIRED';

export type NativeService = 'encryption' | 'integrity';

export type NetSide = 'SERVER' | 'CLIENT';

export interface NativeAlgorithm {
  readonly name: string;
  readonly id: number;
}

export interface ServiceOffer {
  readonly level: ServiceLevel;
  readonly algorithms: readonly NativeAlgorithm[];
}

export type NativeServicesOffer = Readonly<Record<NativeService, ServiceOffer>>;

export type OfferFault = 'LEVEL' | 'ALGORITHM';

export type OfferReading = { readonly offer: NativeServicesOffer } | { readonly fault: OfferFault };

export type Agreement = { readonly algorithm: NativeAlgorithm | null } | { readonly conflict: 'INCOMPATIBLE' | 'NO_COMMON_ALGORITHM' };

const LEVELS: readonly ServiceLevel[] = ['REJECTED', 'ACCEPTED', 'REQUESTED', 'REQUIRED'];

const listed = (algorithms: Readonly<Record<string, number>>): readonly NativeAlgorithm[] => Object.entries(algorithms).map(([name, id]) => ({ name, id }));

export const NATIVE_ALGORITHMS: Readonly<Record<NativeService, readonly NativeAlgorithm[]>> = {
  encryption: listed({ AES256: 17, RC4_256: 6, AES192: 16, '3DES168': 12, AES128: 15, RC4_128: 10, '3DES112': 11, RC4_56: 8, DES: 2, RC4_40: 1, DES40: 3 }),
  integrity: listed({ SHA1: 3, MD5: 1, SHA512: 4, SHA256: 5, SHA384: 6 }),
};

const PARAMETER: Readonly<Record<NativeService, string>> = { encryption: 'ENCRYPTION', integrity: 'CRYPTO_CHECKSUM' };

function readService(sqlnet: string, service: NativeService, side: NetSide): ServiceOffer | { readonly fault: OfferFault } {
  const level = netParameter(sqlnet, `SQLNET.${PARAMETER[service]}_${side}`)?.value.toUpperCase() ?? 'ACCEPTED';
  if (!LEVELS.includes(level as ServiceLevel)) return { fault: 'LEVEL' };
  const names = netParameter(sqlnet, `SQLNET.${PARAMETER[service]}_TYPES_${side}`)?.value.toUpperCase().replace(/[()]/g, '').split(/[\s,]+/).filter((name) => name !== '') ?? [];
  const known = NATIVE_ALGORITHMS[service];
  const chosen = names.map((name) => known.find((algorithm) => algorithm.name === name));
  if (chosen.includes(undefined)) return { fault: 'ALGORITHM' };
  return { level: level as ServiceLevel, algorithms: chosen.length === 0 ? known : chosen as NativeAlgorithm[] };
}

export function readNativeServicesOffer(sqlnet: string | null, side: NetSide): OfferReading {
  const encryption = readService(sqlnet ?? '', 'encryption', side);
  if ('fault' in encryption) return encryption;
  const integrity = readService(sqlnet ?? '', 'integrity', side);
  return 'fault' in integrity ? integrity : { offer: { encryption, integrity } };
}

export function wantsNegotiation(reading: OfferReading): boolean {
  return 'fault' in reading || reading.offer.encryption.level !== 'ACCEPTED' || reading.offer.integrity.level !== 'ACCEPTED';
}

export function agreeOn(client: ServiceOffer, server: ServiceOffer): Agreement {
  const levels = [client.level, server.level];
  const required = levels.includes('REQUIRED');
  if (levels.includes('REJECTED')) return required ? { conflict: 'INCOMPATIBLE' } : { algorithm: null };
  if (levels.every((level) => level === 'ACCEPTED')) return { algorithm: null };
  const common = server.algorithms.find(({ id }) => client.algorithms.some((algorithm) => algorithm.id === id));
  if (common !== undefined) return { algorithm: common };
  return required ? { conflict: 'NO_COMMON_ALGORITHM' } : { algorithm: null };
}
