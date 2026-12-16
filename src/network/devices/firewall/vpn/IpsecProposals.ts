import {
  implementedIkeGroups, isImplementedIkeGroup,
} from '../../../ipsec/IkeKeyExchange';
import type { IpsecProposal } from './IpsecTunnelTable';

export type ProposalPhase = 'phase1' | 'phase2';

const PHASE1_PROPOSALS: readonly string[] = Object.freeze([
  'des-md5 des-sha1 des-sha256 des-sha384 des-sha512',
  '3des-md5 3des-sha1 3des-sha256 3des-sha384 3des-sha512',
  'aes128-md5 aes128-sha1 aes128-sha256 aes128-sha384 aes128-sha512 aes128gcm-prfsha1 aes128gcm-prfsha256 aes128gcm-prfsha384 aes128gcm-prfsha512 aes192-md5 aes192-sha1 aes192-sha256 aes192-sha384 aes192-sha512',
  'aes256-md5 aes256-sha1 aes256-sha256 aes256-sha384 aes256-sha512 aes256gcm-prfsha1 aes256gcm-prfsha256 aes256gcm-prfsha384 aes256gcm-prfsha512',
  'chacha20poly1305-prfsha1 chacha20poly1305-prfsha256 chacha20poly1305-prfsha384 chacha20poly1305-prfsha512',
  'aria128-md5 aria128-sha1 aria128-sha256 aria128-sha384 aria128-sha512 aria192-md5 aria192-sha1 aria192-sha256 aria192-sha384 aria192-sha512 aria256-md5 aria256-sha1 aria256-sha256 aria256-sha384 aria256-sha512',
  'seed-md5 seed-sha1 seed-sha256 seed-sha384 seed-sha512',
].join(' ').split(' '));

const PHASE2_PROPOSALS: readonly string[] = Object.freeze([
  'null-md5 null-sha1 null-sha256 null-sha384 null-sha512',
  'des-null des-md5 des-sha1 des-sha256 des-sha384 des-sha512',
  '3des-null 3des-md5 3des-sha1 3des-sha256 3des-sha384 3des-sha512',
  'aes128-null aes128-md5 aes128-sha1 aes128-sha256 aes128-sha384 aes128-sha512 aes128gcm aes192-null aes192-md5 aes192-sha1 aes192-sha256 aes192-sha384 aes192-sha512',
  'aes256-null aes256-md5 aes256-sha1 aes256-sha256 aes256-sha384 aes256-sha512 aes256gcm',
  'chacha20poly1305',
  'aria128-null aria128-md5 aria128-sha1 aria128-sha256 aria128-sha384 aria128-sha512 aria192-null aria192-md5 aria192-sha1 aria192-sha256 aria192-sha384 aria192-sha512 aria256-null aria256-md5 aria256-sha1 aria256-sha256 aria256-sha384 aria256-sha512',
  'seed-null seed-md5 seed-sha1 seed-sha256 seed-sha384 seed-sha512',
].join(' ').split(' '));

export function proposalsOfPhase(phase: ProposalPhase): readonly string[] {
  return phase === 'phase1' ? PHASE1_PROPOSALS : PHASE2_PROPOSALS;
}

export const DH_GROUPS: readonly number[] = implementedIkeGroups();

export function dhGroupRefusal(group: number): string | null {
  if (isImplementedIkeGroup(group)) return null;

  return `Diffie-Hellman group ${group} has no implementation in this build, `
    + 'so it could produce no shared secret. The key exchange computes groups '
    + `${implementedIkeGroups().join(', ')} for real — the modular ones on the `
    + 'primes of RFC 2409 and RFC 3526, the elliptic ones on X25519 and P-256. '
    + 'Accepting another group would negotiate a secret nothing derives.';
}

export type ProposalVerdict =
  | { readonly ok: true; readonly proposal: IpsecProposal }
  | { readonly ok: false; readonly reason: string; readonly term: string };

export function parseProposal(word: string, phase: ProposalPhase): ProposalVerdict {
  if (!proposalsOfPhase(phase).includes(word)) {
    return { ok: false, term: word, reason: `\`${word}\` is not a ${phase === 'phase1' ? 'phase 1' : 'phase 2'} proposal.` };
  }
  const at = word.indexOf('-');
  if (at < 0) return { ok: true, proposal: { cipher: word, integrity: '' } };
  return { ok: true, proposal: { cipher: word.slice(0, at), integrity: word.slice(at + 1) } };
}

export function isKnownDhGroup(group: number): boolean {
  return isImplementedIkeGroup(group);
}

export function renderProposal(proposal: IpsecProposal): string {
  return proposal.integrity === '' ? proposal.cipher : `${proposal.cipher}-${proposal.integrity}`;
}

export function proposalsAgree(
  local: readonly IpsecProposal[], remote: readonly IpsecProposal[],
): IpsecProposal | undefined {
  return local.find(mine => remote.some(theirs =>
    theirs.cipher === mine.cipher && theirs.integrity === mine.integrity));
}

export function dhGroupsAgree(
  local: readonly number[], remote: readonly number[],
): number | undefined {
  return local.find(group => remote.includes(group));
}
