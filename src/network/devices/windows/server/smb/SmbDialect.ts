export type SmbProtocol =
  | 'CORE' | 'COREPLUS' | 'LANMAN1' | 'LANMAN2' | 'NT1'
  | 'SMB2_02' | 'SMB2_10' | 'SMB3_00' | 'SMB3_02' | 'SMB3_11';

const PROTOCOL_ORDER: readonly SmbProtocol[] = [
  'CORE', 'COREPLUS', 'LANMAN1', 'LANMAN2', 'NT1', 'SMB2_02', 'SMB2_10', 'SMB3_00', 'SMB3_02', 'SMB3_11',
];

const SAMBA_PROTOCOL_NAMES: ReadonlyArray<readonly [string, SmbProtocol]> = [
  ['SMB2', 'SMB2_10'], ['SMB3', 'SMB3_11'], ['SMB3_11', 'SMB3_11'], ['SMB3_02', 'SMB3_02'],
  ['SMB3_00', 'SMB3_00'], ['SMB2_10', 'SMB2_10'], ['SMB2_02', 'SMB2_02'], ['NT1', 'NT1'],
  ['LANMAN2', 'LANMAN2'], ['LANMAN1', 'LANMAN1'], ['CORE', 'CORE'], ['COREPLUS', 'COREPLUS'], ['CORE+', 'COREPLUS'],
];

const WINDOWS_DIALECT_REVISION: Partial<Record<SmbProtocol, string>> = {
  NT1: '1.5', SMB2_02: '2.02', SMB2_10: '2.10', SMB3_00: '3.00', SMB3_02: '3.02', SMB3_11: '3.1.1',
};

export const SMB2_AND_LATER: readonly SmbProtocol[] = ['SMB2_02', 'SMB2_10', 'SMB3_00', 'SMB3_02', 'SMB3_11'];

export const SAMBA_CLIENT_MIN_PROTOCOL: SmbProtocol = 'SMB2_02';

export const SAMBA_CLIENT_MAX_PROTOCOL: SmbProtocol = 'SMB3_11';

export function parseSmbProtocol(name: string): SmbProtocol | null {
  const found = SAMBA_PROTOCOL_NAMES.find(([alias]) => alias.toLowerCase() === name.trim().toLowerCase());
  return found === undefined ? null : found[1];
}

export function sambaProtocolName(protocol: SmbProtocol): string {
  return SAMBA_PROTOCOL_NAMES.find(([, value]) => value === protocol)?.[0] ?? protocol;
}

export function protocolRank(protocol: SmbProtocol): number {
  return PROTOCOL_ORDER.indexOf(protocol);
}

export function isSmbProtocol(value: unknown): value is SmbProtocol {
  return typeof value === 'string' && (PROTOCOL_ORDER as readonly string[]).includes(value);
}

export function protocolsBetween(min: SmbProtocol, max: SmbProtocol): SmbProtocol[] {
  return PROTOCOL_ORDER.filter((protocol) => protocolRank(protocol) >= protocolRank(min) && protocolRank(protocol) <= protocolRank(max));
}

export function supportsEncryption(protocol: SmbProtocol): boolean {
  return protocolRank(protocol) >= protocolRank('SMB3_00');
}

export function windowsDialectRevision(protocol: SmbProtocol): string {
  return WINDOWS_DIALECT_REVISION[protocol] ?? '';
}

export function highestCommonProtocol(offered: readonly SmbProtocol[], accepted: readonly SmbProtocol[]): SmbProtocol | null {
  const common = offered.filter((protocol) => accepted.includes(protocol));
  if (common.length === 0) return null;
  return common.reduce((best, protocol) => (protocolRank(protocol) > protocolRank(best) ? protocol : best));
}

export function offeredProtocolsOf(raw: unknown): SmbProtocol[] {
  if (!Array.isArray(raw)) return [...SMB2_AND_LATER];
  return raw.filter(isSmbProtocol);
}
