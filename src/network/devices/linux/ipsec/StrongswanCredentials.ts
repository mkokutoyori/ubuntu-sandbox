import { IPAddress } from '../../../core/types';
import { pemToCertChain } from '../../../pki/pem';
import { canonicalAttributeType, splitDistinguishedName, type NameAttribute } from '../../../pki/der/DistinguishedName';
import type { X509Certificate } from '../../../pki/X509Certificate';
import type { VirtualFileSystem } from '../VirtualFileSystem';

export const CACERTS_DIRECTORY = '/etc/ipsec.d/cacerts';

function rdnsOf(dn: string): NameAttribute[] | null {
  if (!dn.includes('=')) return null;
  try {
    const attributes = splitDistinguishedName(dn).map(({ type, value }) => ({ type: canonicalAttributeType(type), value }));
    return attributes.length === 0 ? null : attributes;
  } catch {
    return null;
  }
}

export function strongswanDn(subject: string): string {
  const rdns = rdnsOf(subject);
  return rdns === null ? subject : rdns.map(rdn => `${rdn.type}=${rdn.value}`).join(', ');
}

export function isDistinguishedName(identity: string): boolean {
  return rdnsOf(identity) !== null;
}

export function dnMatches(subject: string, configured: string): boolean {
  const presented = rdnsOf(subject);
  const wanted = rdnsOf(configured);
  if (presented === null || wanted === null || presented.length !== wanted.length) return false;
  return wanted.every((rdn, index) => rdn.type.toLowerCase() === presented[index].type.toLowerCase()
    && (rdn.value === '*' || rdn.value === presented[index].value));
}

export function identityMatches(received: string, configured: string | null): boolean {
  if (configured === null || configured === '%any') return true;
  if (isDistinguishedName(configured)) return isDistinguishedName(received) && dnMatches(received, configured);
  const address = IPAddress.tryParse(configured);
  if (address !== null) return IPAddress.tryParse(received)?.equals(address) ?? false;
  return received.toLowerCase() === configured.toLowerCase();
}

export function loadCaCertificates(vfs: VirtualFileSystem): X509Certificate[] {
  const certificates: X509Certificate[] = [];
  for (const entry of vfs.listDirectory(CACERTS_DIRECTORY) ?? []) {
    const text = vfs.readFile(`${CACERTS_DIRECTORY}/${entry.name}`);
    if (text == null) continue;
    certificates.push(...pemToCertChain(text));
  }
  return certificates;
}

export interface SignatureNames {
  readonly keyType: string;
  readonly authMethod: string;
}

export function signatureNamesOf(certificate: X509Certificate): SignatureNames {
  return certificate.publicKey.algorithm === 'ecdsa'
    ? { keyType: 'ECDSA', authMethod: 'ECDSA-256 signature' }
    : { keyType: 'RSA', authMethod: 'RSA signature' };
}
