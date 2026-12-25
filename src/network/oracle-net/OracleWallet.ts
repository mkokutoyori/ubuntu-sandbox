import type { X509Certificate } from '../pki/X509Certificate';
import type { PkiPrivateKey, PkiPublicKey } from '../pki/PkiKeyPair';
import { PkiKeyPair } from '../pki/PkiKeyPair';
import { generateSelfSignedCertificate } from '../pki/SelfSignedCertificate';
import { certToPem, pemToCert, privateKeyToPem, pemToPrivateKey, publicKeyToPem, pemToPublicKey } from '../pki/pem';
import { isSealedWallet, openWalletText, sealWalletText } from './WalletSeal';
import { sha256Hex } from '@/crypto/hash/sha256';

export const WALLET_FILE = 'ewallet.p12';
export const AUTO_LOGIN_FILE = 'cwallet.sso';

export interface WalletSecret {
  readonly alias: string;
  readonly value: string;
}

interface WalletRecord {
  readonly secrets?: readonly WalletSecret[];
  readonly format: 'oracle-wallet-pkcs12';
  readonly passwordDigest: string | null;
  readonly userCertificates: ReadonlyArray<{ readonly certificate: string; readonly privateKey: string }>;
  readonly trustedCertificates: readonly string[];
  readonly requests: ReadonlyArray<{ readonly dn: string; readonly publicKey: string; readonly privateKey: string }>;
}

export interface Wallet {
  readonly secrets: readonly WalletSecret[];
  readonly passwordDigest: string | null;
  readonly userCertificates: ReadonlyArray<{ readonly certificate: X509Certificate; readonly privateKey: PkiPrivateKey }>;
  readonly trustedCertificates: readonly X509Certificate[];
  readonly requests: ReadonlyArray<{ readonly dn: string; readonly publicKey: PkiPublicKey; readonly privateKey: PkiPrivateKey }>;
}

export interface WalletFiles {
  readonly directory: string;
  read(path: string): string | null;
}

function digest(password: string): string { return sha256Hex(password); }

export function emptyWallet(password: string | null): Wallet {
  return { passwordDigest: password === null ? null : digest(password), userCertificates: [], trustedCertificates: [], requests: [], secrets: [] };
}

export function passwordMatches(wallet: Wallet, password: string | null): boolean {
  if (wallet.passwordDigest === null) return true;
  return password !== null && wallet.passwordDigest === digest(password);
}

export function addSelfSigned(wallet: Wallet, dn: string, keySize: number, validityDays: number, nowMs: number): Wallet {
  const keyPair = PkiKeyPair.generate('rsa', keySize);
  const issued = generateSelfSignedCertificate(dn, {
    now: nowMs - 1000, validityMs: validityDays * 24 * 3600 * 1000, keyPair, extKeyUsage: ['serverAuth', 'clientAuth'],
  });
  return {
    ...wallet,
    userCertificates: [...wallet.userCertificates, { certificate: issued.cert, privateKey: issued.privateKey }],
    trustedCertificates: [...wallet.trustedCertificates, issued.cert],
  };
}

export function addCertificateRequest(wallet: Wallet, dn: string, keySize: number): Wallet {
  const keyPair = PkiKeyPair.generate('rsa', keySize);
  return { ...wallet, requests: [...wallet.requests, { dn, publicKey: keyPair.publicKey, privateKey: keyPair.privateKey }] };
}

export function importUserCertificate(wallet: Wallet, certificate: X509Certificate): Wallet | string {
  const index = wallet.requests.findIndex((entry) => entry.publicKey.material === certificate.publicKey.material);
  if (index < 0) return 'PKI-04006: No matching private key in the wallet. ';
  const request = wallet.requests[index];
  return {
    ...wallet,
    requests: wallet.requests.filter((_, position) => position !== index),
    userCertificates: [...wallet.userCertificates, { certificate, privateKey: request.privateKey }],
  };
}

export function addTrusted(wallet: Wallet, certificate: X509Certificate): Wallet {
  return { ...wallet, trustedCertificates: [...wallet.trustedCertificates, certificate] };
}

export function certificateByDn(wallet: Wallet, dn: string): X509Certificate | undefined {
  return [...wallet.userCertificates.map((entry) => entry.certificate), ...wallet.trustedCertificates]
    .find((certificate) => sameName(certificate.subject, dn));
}

export function withSecret(wallet: Wallet, alias: string, value: string): Wallet {
  return { ...wallet, secrets: [...wallet.secrets.filter((secret) => secret.alias !== alias), { alias, value }] };
}

export function withoutSecrets(wallet: Wallet, aliases: readonly string[]): Wallet {
  return { ...wallet, secrets: wallet.secrets.filter(({ alias }) => !aliases.includes(alias)) };
}

export function changeWalletPassword(wallet: Wallet, password: string): Wallet {
  return { ...wallet, passwordDigest: digest(password) };
}

export function sameName(one: string, other: string): boolean {
  const compact = (name: string): string => name.replace(/\s+/g, '').toLowerCase();
  return compact(one) === compact(other);
}

export function secretOf(wallet: Wallet, alias: string): string | undefined {
  return wallet.secrets.find((secret) => secret.alias === alias)?.value;
}

export function sealWallet(wallet: Wallet, password: string | null, bytes: number): string {
  return sealWalletText(serializeWallet(wallet), password, bytes);
}

export function serializeWallet(wallet: Wallet): string {
  const record: WalletRecord = {
    format: 'oracle-wallet-pkcs12',
    ...(wallet.secrets.length === 0 ? {} : { secrets: wallet.secrets }),
    passwordDigest: wallet.passwordDigest,
    userCertificates: wallet.userCertificates.map((entry) => ({ certificate: certToPem(entry.certificate), privateKey: privateKeyToPem(entry.privateKey) })),
    trustedCertificates: wallet.trustedCertificates.map(certToPem),
    requests: wallet.requests.map((entry) => ({ dn: entry.dn, publicKey: publicKeyToPem(entry.publicKey), privateKey: privateKeyToPem(entry.privateKey) })),
  };
  return JSON.stringify(record);
}

export function parseWallet(written: string | null, password: string | null = null): Wallet | null {
  const text = written !== null && isSealedWallet(written) ? openWalletText(written, password) : written;
  if (text === null) return null;
  try {
    const record = JSON.parse(text) as WalletRecord;
    if (record.format !== 'oracle-wallet-pkcs12') return null;
    const users = record.userCertificates.map((entry) => ({ certificate: pemToCert(entry.certificate), privateKey: pemToPrivateKey(entry.privateKey) }));
    if (users.some((entry) => entry.certificate === null || entry.privateKey === null)) return null;
    const trusted = record.trustedCertificates.map(pemToCert);
    if (trusted.some((certificate) => certificate === null)) return null;
    const requests = (record.requests ?? []).map((entry) => ({ dn: entry.dn, publicKey: pemToPublicKey(entry.publicKey), privateKey: pemToPrivateKey(entry.privateKey) }));
    if (requests.some((entry) => entry.publicKey === null || entry.privateKey === null)) return null;
    return {
      passwordDigest: record.passwordDigest,
      userCertificates: users as Wallet['userCertificates'],
      trustedCertificates: trusted as X509Certificate[],
      requests: requests as Wallet['requests'],
      secrets: record.secrets ?? [],
    };
  } catch { return null; }
}

export function openWallet(files: WalletFiles): Wallet | null {
  const auto = files.read(`${files.directory}/${AUTO_LOGIN_FILE}`);
  return parseWallet(auto) ?? null;
}

const subjectLine = (dn: string): string => `Subject:        ${dn.replace(/,\s+/g, ',')}`;

export function displayWallet(wallet: Wallet): string[] {
  const lines = ['Requested Certificates: '];
  for (const entry of wallet.requests) lines.push(subjectLine(entry.dn));
  lines.push('User Certificates:');
  for (const entry of wallet.userCertificates) lines.push(subjectLine(entry.certificate.subject));
  if (wallet.secrets.length > 0) lines.push('Oracle Secret Store entries: ', ...wallet.secrets.map(({ alias }) => alias).sort());
  lines.push('Trusted Certificates: ');
  for (const certificate of wallet.trustedCertificates) lines.push(subjectLine(certificate.subject));
  return lines;
}
