export type ProposalProtocol = 'IKE' | 'ESP';

interface EncryptionKeyword {
  readonly name: string;
  readonly keySize: number;
  readonly isakmp: string;
  readonly ikev2: string;
  readonly esp: string;
}

interface IntegrityKeyword {
  readonly name: string;
  readonly prf: string;
  readonly isakmp: string;
  readonly ikev2: string;
  readonly esp: string;
}

interface GroupKeyword {
  readonly name: string;
  readonly group: number;
}

export type { EncryptionKeyword, IntegrityKeyword, GroupKeyword };

const ENCRYPTION: Readonly<Record<string, EncryptionKeyword>> = Object.freeze({
  '3des': { name: '3DES_CBC', keySize: 0, isakmp: '3des', ikev2: '3des', esp: 'esp-3des' },
  aes128: { name: 'AES_CBC', keySize: 128, isakmp: 'aes', ikev2: 'aes-cbc-128', esp: 'esp-aes' },
  aes192: { name: 'AES_CBC', keySize: 192, isakmp: 'aes 192', ikev2: 'aes-cbc-192', esp: 'esp-aes-192' },
  aes256: { name: 'AES_CBC', keySize: 256, isakmp: 'aes 256', ikev2: 'aes-cbc-256', esp: 'esp-aes-256' },
});

const INTEGRITY: Readonly<Record<string, IntegrityKeyword>> = Object.freeze({
  sha: { name: 'HMAC_SHA1_96', prf: 'PRF_HMAC_SHA1', isakmp: 'sha1', ikev2: 'sha1', esp: 'esp-sha1-hmac' },
  sha1: { name: 'HMAC_SHA1_96', prf: 'PRF_HMAC_SHA1', isakmp: 'sha1', ikev2: 'sha1', esp: 'esp-sha1-hmac' },
  sha256: { name: 'HMAC_SHA2_256_128', prf: 'PRF_HMAC_SHA2_256', isakmp: 'sha256', ikev2: 'sha256', esp: 'esp-sha256-hmac' },
  sha2_256: { name: 'HMAC_SHA2_256_128', prf: 'PRF_HMAC_SHA2_256', isakmp: 'sha256', ikev2: 'sha256', esp: 'esp-sha256-hmac' },
  sha384: { name: 'HMAC_SHA2_384_192', prf: 'PRF_HMAC_SHA2_384', isakmp: 'sha384', ikev2: 'sha384', esp: 'esp-sha384-hmac' },
  sha512: { name: 'HMAC_SHA2_512_256', prf: 'PRF_HMAC_SHA2_512', isakmp: 'sha512', ikev2: 'sha512', esp: 'esp-sha512-hmac' },
  md5: { name: 'HMAC_MD5_96', prf: 'PRF_HMAC_MD5', isakmp: 'md5', ikev2: 'md5', esp: 'esp-md5-hmac' },
});

const GROUPS: Readonly<Record<string, GroupKeyword>> = Object.freeze({
  modp1024: { name: 'MODP_1024', group: 2 },
  modp1536: { name: 'MODP_1536', group: 5 },
  modp2048: { name: 'MODP_2048', group: 14 },
  modp3072: { name: 'MODP_3072', group: 15 },
  modp4096: { name: 'MODP_4096', group: 16 },
  ecp256: { name: 'ECP_256', group: 19 },
  ecp384: { name: 'ECP_384', group: 20 },
});

export function groupName(group: number): string {
  return Object.values(GROUPS).find(keyword => keyword.group === group)?.name ?? `(${group})`;
}

export interface StrongswanProposal {
  readonly protocol: ProposalProtocol;
  readonly encryption: readonly EncryptionKeyword[];
  readonly integrity: readonly IntegrityKeyword[];
  readonly groups: readonly GroupKeyword[];
}

export interface SelectedProposal {
  readonly protocol: ProposalProtocol;
  readonly encryption: EncryptionKeyword;
  readonly integrity: IntegrityKeyword;
  readonly group: GroupKeyword | null;
}

export function parseStrongswanProposal(
  protocol: ProposalProtocol, text: string,
): StrongswanProposal | null {
  const words = text.replace(/!$/, '').split('-').map((word) => word.trim().toLowerCase()).filter((word) => word !== '');
  const encryption: EncryptionKeyword[] = [];
  const integrity: IntegrityKeyword[] = [];
  const groups: GroupKeyword[] = [];
  for (const word of words) {
    if (ENCRYPTION[word] !== undefined) encryption.push(ENCRYPTION[word]);
    else if (INTEGRITY[word] !== undefined) integrity.push(INTEGRITY[word]);
    else if (GROUPS[word] !== undefined) groups.push(GROUPS[word]);
    else return null;
  }
  if (encryption.length === 0 || integrity.length === 0) return null;
  if (protocol === 'IKE' && groups.length === 0) return null;
  return { protocol, encryption, integrity, groups };
}

export function parseStrongswanProposals(
  protocol: ProposalProtocol, text: string,
): StrongswanProposal[] | null {
  const proposals: StrongswanProposal[] = [];
  for (const part of text.split(',')) {
    const parsed = parseStrongswanProposal(protocol, part);
    if (parsed === null) return null;
    proposals.push(parsed);
  }
  return proposals;
}

export function defaultStrongswanProposal(protocol: ProposalProtocol): StrongswanProposal {
  const encryption = [ENCRYPTION.aes128, ENCRYPTION.aes192, ENCRYPTION.aes256];
  const integrity = [INTEGRITY.sha256, INTEGRITY.sha384, INTEGRITY.sha512, INTEGRITY.sha1];
  const groups = protocol === 'IKE'
    ? [GROUPS.ecp256, GROUPS.ecp384, GROUPS.modp3072, GROUPS.modp4096, GROUPS.modp2048]
    : [];
  return { protocol, encryption, integrity, groups };
}

export function combinationsOf(proposal: StrongswanProposal): SelectedProposal[] {
  const out: SelectedProposal[] = [];
  const groups: (GroupKeyword | null)[] = proposal.groups.length > 0 ? [...proposal.groups] : [null];
  for (const encryption of proposal.encryption) {
    for (const integrity of proposal.integrity) {
      for (const group of groups) out.push({ protocol: proposal.protocol, encryption, integrity, group });
    }
  }
  return out;
}

function encryptionText(keyword: EncryptionKeyword): string {
  return keyword.keySize === 0 ? keyword.name : `${keyword.name}_${keyword.keySize}`;
}

export function formatStrongswanProposal(proposal: SelectedProposal): string {
  const parts = [encryptionText(proposal.encryption), proposal.integrity.name];
  if (proposal.protocol === 'IKE') parts.push(proposal.integrity.prf);
  if (proposal.group !== null) parts.push(proposal.group.name);
  if (proposal.protocol === 'ESP') parts.push('NO_EXT_SEQ');
  return `${proposal.protocol}:${parts.join('/')}`;
}

export function childAlgorithmsText(proposal: SelectedProposal): string {
  const parts = [encryptionText(proposal.encryption), proposal.integrity.name];
  if (proposal.group !== null) parts.push(proposal.group.name);
  return parts.join('/');
}
