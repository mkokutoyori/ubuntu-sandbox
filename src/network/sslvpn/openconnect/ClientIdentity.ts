import { fileTextToBytes } from '@/crypto/encoding';
import { decodePkcs12 } from '@/network/pki/der/Pkcs12Der';
import { privateKeyPairsWith } from '@/network/pki/keyPairing';
import { isDerText, isEncryptedPrivateKeyPem, pemToCertChain, pemToPrivateKeyWithPassphrase } from '@/network/pki/pem';
import type { PkiPrivateKey } from '@/network/pki/PkiKeyPair';
import { commonNameOf, type X509Certificate } from '@/network/pki/X509Certificate';
import { PROGRESS } from './OpenConnectOptions';

export interface ClientIdentity { readonly certificate: X509Certificate; readonly chain: readonly X509Certificate[]; readonly key: PkiPrivateKey }

export interface ClientIdentityFiles { readonly certificate: string; readonly key: string | null; readonly passphrase: string | null; readonly warningDays: number }

export interface ClientIdentityHost {
  readonly readFile: (path: string) => string | null;
  readonly askPassphrase: (prompt: string) => Promise<string | null>;
  readonly progress: (level: number, line: string) => void;
  readonly nowMs: () => number;
}

const DAY_MS = 86_400_000;
const PKCS12_PROMPT = 'Enter PKCS#12 pass phrase:';
const PEM_PROMPT = 'Enter PEM pass phrase:';
const WRONG_PASSPHRASE = 'bad-password';

export class ClientIdentityLoader {
  private passphrase: string | null;

  constructor(private readonly host: ClientIdentityHost, private readonly files: ClientIdentityFiles) { this.passphrase = files.passphrase; }

  private error(line: string): null { this.host.progress(PROGRESS.error, line); return null; }

  async load(): Promise<ClientIdentity | null> {
    const { certificate } = this.files;
    this.host.progress(PROGRESS.debug, `Using certificate file ${certificate}`);
    const text = this.read(certificate);
    if (text === null) return null;
    const found = isDerText(text) ? await this.fromPkcs12(fileTextToBytes(text)) : await this.fromPem(text);
    if (found === null) return null;
    this.warnOfExpiry(found.certificate);
    this.host.progress(PROGRESS.info, `Using client certificate '${commonNameOf(found.certificate.subject) ?? found.certificate.subject}'`);
    return found;
  }

  private read(path: string): string | null { return this.host.readFile(path) ?? this.error(`Failed to open key/certificate file ${path}: No such file or directory`); }

  private async fromPkcs12(bytes: Uint8Array): Promise<ClientIdentity | null> {
    for (let attempt = this.passphrase; ; attempt = await this.host.askPassphrase(PKCS12_PROMPT)) {
      if (attempt === null && this.passphrase !== null) return null;
      const decoded = decodePkcs12(bytes, attempt ?? '');
      if (!('error' in decoded)) return decoded.contents.key === undefined ? this.error('No SSL certificate found to match private key') : this.matched(decoded.contents.certificates, decoded.contents.key);
      if (decoded.error !== WRONG_PASSPHRASE) return this.error('Loading certificate failed: No certificate found in file');
      if (attempt !== null) this.error('Failed to decrypt PKCS#12 certificate file');
      this.passphrase = attempt ?? '';
    }
  }

  private async fromPem(text: string): Promise<ClientIdentity | null> {
    const certificates = pemToCertChain(text);
    if (certificates.length === 0) return this.error('Loading certificate failed: No certificate found in file');
    const { key: path, certificate } = this.files;
    if (path !== null && path !== certificate) this.host.progress(PROGRESS.debug, `Using private key file ${path}`);
    const keyText = path === null || path === certificate ? text : this.read(path);
    if (keyText === null) return null;
    const key = await this.unlocked(keyText);
    return key === null ? null : this.matched(certificates, key);
  }

  private async unlocked(text: string): Promise<PkiPrivateKey | null> {
    if (!isEncryptedPrivateKeyPem(text)) return pemToPrivateKeyWithPassphrase(text, null) ?? this.error(`Failed to determine type of private key ${this.files.key ?? this.files.certificate}`);
    const refusal = text.includes('Proc-Type: 4,ENCRYPTED') ? 'Decrypting PEM key failed' : 'Failed to decrypt PKCS#8 certificate file';
    for (let attempt = this.passphrase; ; ) {
      const key = attempt === null ? null : pemToPrivateKeyWithPassphrase(text, attempt);
      if (key !== null) return key;
      if (attempt !== null) this.error(refusal);
      attempt = await this.host.askPassphrase(PEM_PROMPT);
      if (attempt === null) return null;
    }
  }

  private matched(certificates: readonly X509Certificate[], key: PkiPrivateKey): ClientIdentity | null {
    const certificate = certificates.find(({ publicKey }) => privateKeyPairsWith(publicKey, key));
    return certificate === undefined ? this.error('No SSL certificate found to match private key') : { certificate, key, chain: certificates.filter((each) => each !== certificate) };
  }

  private warnOfExpiry({ notAfter }: X509Certificate): void {
    const now = this.host.nowMs();
    const reason = notAfter < now ? 'Client certificate has expired at' : notAfter < now + this.files.warningDays * DAY_MS ? 'Client certificate expires soon at' : null;
    if (reason !== null) this.error(`${reason}: ${new Date(notAfter).toUTCString()}`);
  }
}
