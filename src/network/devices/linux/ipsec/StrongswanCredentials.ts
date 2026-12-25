import { IPAddress } from '../../../core/types';
import { armourDer, isDerText, pemToCert, pemToCertChain, pemToPrivateKeyWithPassphrase } from '../../../pki/pem';
import { publicKeyOf, type PkiPrivateKey } from '../../../pki/PkiKeyPair';
import { canonicalAttributeType, splitDistinguishedName, type NameAttribute } from '../../../pki/der/DistinguishedName';
import type { X509Certificate } from '../../../pki/X509Certificate';
import type { VirtualFileSystem } from '../VirtualFileSystem';
import type { IpsecSecret } from './IpsecConf';

export const CACERTS_DIRECTORY = '/etc/ipsec.d/cacerts';
const CERTS_DIRECTORY = '/etc/ipsec.d/certs';
const PRIVATE_DIRECTORY = '/etc/ipsec.d/private';

function rdnsOf(dn: string): NameAttribute[] | null {
  if (!dn.includes('=')) return null;
  try {
    const attributes = splitDistinguishedName(dn).map(({ type, value }) => ({ type: canonicalAttributeType(type), value }));
    return attributes.length === 0 ? null : attributes;
  } catch {
    return null;
  }
}

export function identityFromString(typed: string): string {
  if (typed.startsWith('@#')) return typed;
  return typed.startsWith('@@') ? typed.slice(2) : typed.replace(/^@/, '');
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

function certificatesOf(text: string): X509Certificate[] {
  return pemToCertChain(isDerText(text) ? armourDer(text, 'CERTIFICATE') : text);
}

export function loadCaCertificates(vfs: VirtualFileSystem): X509Certificate[] {
  const certificates: X509Certificate[] = [];
  for (const entry of vfs.listDirectory(CACERTS_DIRECTORY) ?? []) {
    const text = vfs.readFile(`${CACERTS_DIRECTORY}/${entry.name}`);
    if (text == null) continue;
    certificates.push(...certificatesOf(text).filter(certificate => certificate.extensions?.basicConstraints?.cA !== false));
  }
  return certificates;
}

const inDirectory = (directory: string, name: string): string => (name.startsWith('/') ? name : `${directory}/${name}`);

export function loadEndEntityCertificate(vfs: VirtualFileSystem, name: string): X509Certificate | null {
  const text = vfs.readFile(inDirectory(CERTS_DIRECTORY, name));
  if (text == null) return null;
  return isDerText(text) ? pemToCert(armourDer(text, 'CERTIFICATE')) : certificatesOf(text)[0] ?? null;
}

const PRIVATE_KEY_KINDS: ReadonlySet<string> = new Set(['RSA', 'ECDSA', 'PKCS8', 'PRIV']);

export function loadPrivateKeys(vfs: VirtualFileSystem, secrets: readonly IpsecSecret[]): PkiPrivateKey[] {
  return secrets.filter(secret => PRIVATE_KEY_KINDS.has(secret.kind)).flatMap(secret => {
    const [, file, passphrase] = /^(\S+)(?:\s+"?(.*?)"?)?$/.exec(secret.secret.replace(/^"([^"]*)"(.*)$/, '$1$2')) ?? [];
    if (file === undefined) return [];
    const text = vfs.readFile(inDirectory(PRIVATE_DIRECTORY, file));
    const key = text == null ? null : pemToPrivateKeyWithPassphrase(text, passphrase ?? null);
    return key === null ? [] : [key];
  });
}

export function keyOfCertificate(keys: readonly PkiPrivateKey[], certificate: X509Certificate): PkiPrivateKey | null {
  return keys.find(key => {
    const own = publicKeyOf(key);
    return own.algorithm === certificate.publicKey.algorithm && own.material === certificate.publicKey.material;
  }) ?? null;
}

export function certificateIdentities(certificate: X509Certificate): string[] {
  const alternatives = (certificate.extensions?.subjectAltName ?? []).map(name => name.replace(/^(DNS|IP|email|URI):/, ''));
  return [strongswanDn(certificate.subject), ...alternatives];
}

export function confirmedIdentity(certificate: X509Certificate, configured: string | null): string | null {
  return certificateIdentities(certificate).find(identity => identityMatches(identity, configured)) ?? null;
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
