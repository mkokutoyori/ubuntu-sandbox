import type { SACryptoKeys } from './IPSecTypes';

const IPV4_HEADER = 20;
const UDP_HEADER = 8;
const ESP_HEADER = 8;
const ESP_TRAILER = 2;
const AH_FIXED_HEADER = 12;
const WORD = 4;
const AES_BLOCK = 16;
const DES_BLOCK = 8;
const COUNTER_MODE_IV = 8;
const COMBINED_MODE_ICV = 16;

const TRUNCATED_ICV: Readonly<Record<string, number>> = Object.freeze({
  'hmac-md5': 12, 'hmac-sha-1': 12, 'hmac-sha-256': 16, 'hmac-sha-384': 24, 'hmac-sha-512': 32,
});

export interface Encapsulation {
  readonly keys: SACryptoKeys;
  readonly hasESP: boolean;
  readonly hasAH: boolean;
  readonly natT: boolean;
  readonly transport: boolean;
}

function cipherShape(algorithm: string): { iv: number; block: number; combined: boolean } {
  if (algorithm.startsWith('aes-gcm') || algorithm.startsWith('chacha20')) return { iv: COUNTER_MODE_IV, block: WORD, combined: true };
  if (algorithm.startsWith('3des') || algorithm.startsWith('des')) return { iv: DES_BLOCK, block: DES_BLOCK, combined: false };
  if (algorithm === 'null' || algorithm === '') return { iv: 0, block: WORD, combined: false };
  return { iv: AES_BLOCK, block: AES_BLOCK, combined: false };
}

function espFixedBytes(keys: SACryptoKeys): number {
  const shape = cipherShape(keys.espEncAlgorithm);
  return ESP_HEADER + shape.iv + (shape.combined ? COMBINED_MODE_ICV : TRUNCATED_ICV[keys.espAuthAlgorithm] ?? 0);
}

function outerBytes(encapsulation: Encapsulation): number {
  const authentication = encapsulation.hasAH ? AH_FIXED_HEADER + (TRUNCATED_ICV[encapsulation.keys.ahAuthAlgorithm] ?? 0) : 0;
  return IPV4_HEADER + (encapsulation.natT && encapsulation.hasESP ? UDP_HEADER : 0) + authentication;
}

export function encapsulationOverhead(encapsulation: Encapsulation): { readonly headers: number; readonly largest: number } {
  const { iv, block } = cipherShape(encapsulation.keys.espEncAlgorithm);
  const outer = outerBytes(encapsulation);
  return { headers: outer + ESP_HEADER + iv, largest: outer + espFixedBytes(encapsulation.keys) + block + ESP_TRAILER };
}

export function encapsulatedLength(innerLength: number, encapsulation: Encapsulation): number {
  const carried = encapsulation.transport ? innerLength - IPV4_HEADER : innerLength;
  if (!encapsulation.hasESP) return outerBytes(encapsulation) + carried;
  const { block } = cipherShape(encapsulation.keys.espEncAlgorithm);
  const sealed = Math.ceil((carried + ESP_TRAILER) / block) * block;
  return outerBytes(encapsulation) + espFixedBytes(encapsulation.keys) + sealed;
}

export function largestInnerLength(pathMtu: number, encapsulation: Encapsulation): number {
  const own = encapsulation.transport ? IPV4_HEADER : 0;
  const room = pathMtu - outerBytes(encapsulation);
  if (!encapsulation.hasESP) return Math.max(0, room + own);
  const { block } = cipherShape(encapsulation.keys.espEncAlgorithm);
  const sealed = Math.floor((room - espFixedBytes(encapsulation.keys)) / block) * block;
  return Math.max(0, sealed - ESP_TRAILER + own);
}
