import type { X509Certificate } from '../pki/X509Certificate';
import type { PkiPrivateKey } from '../pki/PkiKeyPair';
import { PkiKeyPair } from '../pki/PkiKeyPair';
import { generateSelfSignedCertificate } from '../pki/SelfSignedCertificate';
import { certToPem, pemToCert, privateKeyToPem, pemToPrivateKey } from '../pki/pem';
import { sha256Hex } from '@/crypto/hash/sha256';

export const WALLET_FILE = 'ewallet.p12';
export const AUTO_LOGIN_FILE = 'cwallet.sso';

interface WalletRecord {
  readonly format: 'oracle-wallet-pkcs12';
  readonly passwordDigest: string | null;
  readonly userCertificates: ReadonlyArray<{ readonly certificate: string; readonly privateKey: string }>;
  readonly trustedCertificates: readonly string[];
}

export interface Wallet {
  readonly passwordDigest: string | null;
  readonly userCertificates: ReadonlyArray<{ readonly certificate: X509Certificate; readonly privateKey: PkiPrivateKey }>;
  readonly trustedCertificates: readonly X509Certificate[];
}

export interface WalletFiles {
  readonly directory: string;
  read(path: string): string | null;
}

function digest(password: string): string { return sha256Hex(password); }

export function emptyWallet(password: string | null): Wallet {
  return { passwordDigest: password === null ? null : digest(password), userCertificates: [], trustedCertificates: [] };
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

export function addTrusted(wallet: Wallet, certificate: X509Certificate): Wallet {
  return { ...wallet, trustedCertificates: [...wallet.trustedCertificates, certificate] };
}

export function certificateByDn(wallet: Wallet, dn: string): X509Certificate | undefined {
  const wanted = dn.replace(/\s+/g, '').toLowerCase();
  return [...wallet.userCertificates.map((entry) => entry.certificate), ...wallet.trustedCertificates]
    .find((certificate) => certificate.subject.replace(/\s+/g, '').toLowerCase() === wanted);
}

export function serializeWallet(wallet: Wallet): string {
  const record: WalletRecord = {
    format: 'oracle-wallet-pkcs12',
    passwordDigest: wallet.passwordDigest,
    userCertificates: wallet.userCertificates.map((entry) => ({ certificate: certToPem(entry.certificate), privateKey: privateKeyToPem(entry.privateKey) })),
    trustedCertificates: wallet.trustedCertificates.map(certToPem),
  };
  return JSON.stringify(record);
}

export function parseWallet(text: string | null): Wallet | null {
  if (text === null) return null;
  try {
    const record = JSON.parse(text) as WalletRecord;
    if (record.format !== 'oracle-wallet-pkcs12') return null;
    const users = record.userCertificates.map((entry) => ({ certificate: pemToCert(entry.certificate), privateKey: pemToPrivateKey(entry.privateKey) }));
    if (users.some((entry) => entry.certificate === null || entry.privateKey === null)) return null;
    const trusted = record.trustedCertificates.map(pemToCert);
    if (trusted.some((certificate) => certificate === null)) return null;
    return {
      passwordDigest: record.passwordDigest,
      userCertificates: users as Wallet['userCertificates'],
      trustedCertificates: trusted as X509Certificate[],
    };
  } catch { return null; }
}

export function openWallet(files: WalletFiles): Wallet | null {
  const auto = files.read(`${files.directory}/${AUTO_LOGIN_FILE}`);
  return parseWallet(auto) ?? null;
}

export function displayWallet(wallet: Wallet): string[] {
  const lines = ['Requested Certificates: '];
  lines.push('User Certificates:');
  for (const entry of wallet.userCertificates) lines.push(`Subject:        ${entry.certificate.subject}`);
  lines.push('Trusted Certificates: ');
  for (const certificate of wallet.trustedCertificates) lines.push(`Subject:        ${certificate.subject}`);
  return lines;
}
