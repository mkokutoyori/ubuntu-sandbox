import { simulatedDigest } from '@/network/dns/dnssec/Digest';

export function dashedUuid(hex: string): string {
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20, 32)].join('-');
}

export function randomUuidBits(hex: string): string {
  const variant = (parseInt(hex[16], 16) & 0x3 | 0x8).toString(16);
  return `${hex.slice(0, 12)}4${hex.slice(13, 16)}${variant}${hex.slice(17, 32)}`;
}

const HUNDRED_NS_TO_UNIX_EPOCH = 0x01b21dd213814000n;

export function timeUuidOf(ms: number, mac: string, clockSequence: number): string {
  const ticks = (BigInt(Math.floor(ms * 1000)) * 10n + HUNDRED_NS_TO_UNIX_EPOCH).toString(16).padStart(15, '0');
  const sequence = (0x8000 | (clockSequence & 0x3fff)).toString(16);
  return [ticks.slice(7), ticks.slice(3, 7), `1${ticks.slice(0, 3)}`, sequence, mac.replace(/[^0-9a-f]/gi, '').toLowerCase()].join('-');
}

export function uuidFromSeed(seed: string): string {
  return dashedUuid(simulatedDigest(seed));
}

export function smbiosUuidFor(seed: string): string {
  return uuidFromSeed(`smbios:${seed}`).toUpperCase();
}

export function machineIdFor(seed: string): string {
  return simulatedDigest(`machine-id:${seed}`);
}

export function bootIdFor(seed: string): string {
  return randomUuidBits(simulatedDigest(`boot-id:${seed}`));
}

export function filesystemUuidFor(seed: string, partitionName: string): string {
  return uuidFromSeed(`filesystem:${seed}:${partitionName}`);
}

export function interfaceGuidFor(seed: string, adapterName: string): string {
  return `{${uuidFromSeed(`netcfginstance:${seed}:${adapterName}`).toUpperCase()}}`;
}
