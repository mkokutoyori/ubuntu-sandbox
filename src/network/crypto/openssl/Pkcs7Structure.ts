import { bytesToFileText, fileTextToBytes } from '@/crypto/encoding';
import { CertificateRevocationList } from '@/network/pki/CertificateRevocationList';
import { children, contextTag, der, DerError, oidValue, parseDer, TAG, type DerNode } from '@/network/pki/der/Asn1';
import { encodeCrl } from '@/network/pki/der/CrlDer';
import { decodeCertificate, encodeCertificate } from '@/network/pki/der/X509Der';
import { armourDer, derFromPem, pemToCrl, splitPemChain } from '@/network/pki/pem';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { normalizedBer } from './Asn1Dump';

export const CONTENT_TYPE = {
  data: '1.2.840.113549.1.7.1',
  signed: '1.2.840.113549.1.7.2',
  enveloped: '1.2.840.113549.1.7.3',
  signedAndEnveloped: '1.2.840.113549.1.7.4',
  digested: '1.2.840.113549.1.7.5',
  encrypted: '1.2.840.113549.1.7.6',
} as const;

const PKCS7_LABELS: readonly string[] = ['PKCS7', 'CMS', 'PKCS #7 SIGNED DATA', 'CERTIFICATE'];

export function contentInfo(type: string, content: Uint8Array | null): Uint8Array {
  return der.sequence(der.oid(type), ...(content === null ? [] : [der.explicit(0, content)]));
}

export interface ContentInfo { readonly type: string; readonly content: DerNode | null; readonly node: DerNode }

export function readContentInfo(bytes: Uint8Array): ContentInfo {
  const node = parseDer(normalizedBer(bytes));
  const [type, wrapper] = children(node);
  if (type === undefined || type.tag !== TAG.OID) throw new DerError('not a ContentInfo');
  return { type: oidValue(type), content: wrapper === undefined ? null : children(wrapper)[0], node };
}

export function pemContentInfo(text: string, labels: readonly string[] = PKCS7_LABELS): Uint8Array | null {
  const block = splitPemChain(text).find((candidate) => labels.some((label) => candidate.startsWith(`-----BEGIN ${label}-----`)));
  const body = block === undefined ? null : derFromPem(block);
  return body === null ? null : fileTextToBytes(body);
}

export function armouredStructure(bytes: Uint8Array, label: 'PKCS7' | 'CMS'): string {
  return armourDer(bytesToFileText(bytes), label);
}

export interface EmbeddedCredentials {
  readonly certificates: readonly X509Certificate[];
  readonly crls: readonly CertificateRevocationList[];
}

export function certificateSet(certificates: readonly X509Certificate[]): Uint8Array {
  return der.implicit(0, childrenBytes(der.sequence(...certificates.map(encodeCertificate))), true);
}

export function crlSet(crls: readonly CertificateRevocationList[]): Uint8Array {
  return der.implicit(1, childrenBytes(der.setOf(...crls.map(encodeCrl))), true);
}

function childrenBytes(encoded: Uint8Array): Uint8Array {
  return parseDer(encoded).content;
}

export function embeddedCredentials(signedData: DerNode): EmbeddedCredentials {
  const fields = children(signedData);
  const inside = (number: number): readonly DerNode[] => {
    const set = fields.find((field) => field.tag === contextTag(number, true));
    return set === undefined ? [] : children(set).filter((member) => member.tag === TAG.SEQUENCE);
  };
  return {
    certificates: inside(0).map((member) => decodeCertificate(member.raw)),
    crls: inside(1).flatMap((member) => pemToCrl(armourDer(bytesToFileText(member.raw), 'X509 CRL')) ?? []),
  };
}
