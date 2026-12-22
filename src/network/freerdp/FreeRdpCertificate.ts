import type { X509Certificate } from '@/network/pki/X509Certificate';
import { CertificateVerifier, certificateMatchesHostname } from '@/network/pki/CertificateVerifier';
import { x509VerifyError } from '@/network/pki/x509VerifyErrors';
import { colonSeparatedHex, encodeCertificate } from '@/network/pki/der/X509Der';
import { opensslDistinguishedName, splitDistinguishedName } from '@/network/pki/der/DistinguishedName';
import { sha256 } from '@/crypto/hash';
import { bytesToBase64 } from '@/crypto/encoding';
import type { FreeRdpSettings } from './FreeRdpCommandLine';
import type { FreeRdpLog, FreeRdpTerminal } from './FreeRdpLog';

const CRYPTO = 'freerdp.crypto';
const BANNER = '@'.repeat(59);

export interface FreeRdpTrustStore {
  readonly path: string;
  read(): string | null;
  write(content: string): void;
}

interface StoredCertificate {
  readonly host: string;
  readonly port: number;
  readonly fingerprint: string;
  readonly subject: string;
  readonly issuer: string;
}

const base64Text = (text: string): string => bytesToBase64(new TextEncoder().encode(text));

function decodedText(text: string): string {
  return new TextDecoder().decode(Uint8Array.from(atob(text), (character) => character.charCodeAt(0)));
}

function storedCertificates(content: string | null): StoredCertificate[] {
  return (content ?? '').split('\n').flatMap((line) => {
    const [host, port, fingerprint, subject, issuer] = line.split(' ');
    if (line.startsWith('#') || issuer === undefined) return [];
    return [{ host, port: Number(port), fingerprint, subject: decodedText(subject), issuer: decodedText(issuer) }];
  });
}

const storedLine = (entry: StoredCertificate): string =>
  `${entry.host} ${entry.port} ${entry.fingerprint} ${base64Text(entry.subject)} ${base64Text(entry.issuer)}\n`;

type Trust = 'stored' | 'once' | 'refused';

export class FreeRdpCertificateCheck {
  constructor(
    private readonly settings: FreeRdpSettings,
    private readonly terminal: FreeRdpTerminal,
    private readonly log: FreeRdpLog,
    private readonly store: FreeRdpTrustStore,
    private readonly trustAnchors: readonly X509Certificate[],
  ) {}

  async accepts(certificate: X509Certificate): Promise<boolean> {
    const { settings } = this;
    const der = encodeCertificate(certificate);
    const fingerprint = colonSeparatedHex(sha256(der)).toLowerCase();
    if (settings.acceptedFingerprints.some((accepted) => accepted.toLowerCase() === `sha256:${fingerprint}`)) return true;
    if (settings.ignoreCertificate) return true;
    const host = settings.certificateName ?? settings.host ?? '';
    const verdict = new CertificateVerifier({ trustAnchors: [...this.trustAnchors] }).verify(certificate);
    const presented: StoredCertificate = {
      host, port: settings.port, fingerprint,
      subject: opensslDistinguishedName(certificate.subject), issuer: opensslDistinguishedName(certificate.issuer),
    };
    if (!verdict.ok) {
      const { n, texte } = x509VerifyError(verdict.reason!, certificate, []);
      this.log.warn(CRYPTO, `Certificate verification failure '${texte} (${n})' at stack position 0`);
      this.log.warn(CRYPTO, presented.subject);
    }
    const nameMatches = certificateMatchesHostname(certificate, host);
    if (verdict.ok && nameMatches) return true;
    return this.judge(certificate, presented, nameMatches);
  }

  private async judge(certificate: X509Certificate, presented: StoredCertificate, nameMatches: boolean): Promise<boolean> {
    const known = storedCertificates(this.store.read()).find((entry) => entry.host === presented.host && entry.port === presented.port);
    if (known?.fingerprint === presented.fingerprint) return true;
    const commonName = splitDistinguishedName(certificate.subject).find(({ type }) => type === 'CN')?.value ?? '';
    const details = [`\tCommon Name: ${commonName}`, ...this.describe(presented)];
    let trust: Trust;
    if (known === undefined) {
      if (!nameMatches) this.warnNameMismatch(certificate, presented, commonName);
      if (this.settings.acceptOnFirstUse) {
        this.log.info(CRYPTO, 'No certificate stored, automatically accepting.');
        trust = 'stored';
      } else if (this.settings.denyCertificate) {
        this.log.info(CRYPTO, 'No certificate stored, automatically denying.');
        trust = 'refused';
      } else {
        this.print([
          `Certificate details for ${presented.host}:${presented.port} (RDP-Server):`, ...details,
          'The above X.509 certificate could not be verified, possibly because you do not have',
          'the CA certificate in your certificate store, or the certificate has expired.',
          'Please look at the OpenSSL documentation on how to add a private CA to the store.',
        ]);
        trust = await this.askTrust();
      }
    } else {
      this.warnChanged(presented);
      if (this.settings.denyCertificate) {
        this.log.info(CRYPTO, 'No certificate stored, automatically denying.');
        trust = 'refused';
      } else {
        this.print([
          `!!!Certificate for ${presented.host}:${presented.port} (RDP-Server) has changed!!!`, '',
          'New Certificate details:', ...details, '',
          'Old Certificate details:', ...this.describe(known), '',
          'The above X.509 certificate does not match the certificate used for previous connections.',
          'This may indicate that the certificate has been tampered with.',
          'Please contact the administrator of the RDP server and clarify.',
        ]);
        trust = await this.askTrust();
      }
    }
    if (trust === 'stored') this.remember(presented);
    if (trust === 'refused') this.log.error(CRYPTO, 'certificate not trusted, aborting.');
    return trust !== 'refused';
  }

  private describe(entry: StoredCertificate): string[] {
    return [`\tSubject:     ${entry.subject}`, `\tIssuer:      ${entry.issuer}`, `\tThumbprint:  ${entry.fingerprint}`];
  }

  private print(lines: readonly string[]): void {
    this.terminal.write(1, `${lines.join('\n')}\n`);
  }

  private remember(presented: StoredCertificate): void {
    const content = this.store.read() ?? '';
    const others = content.split('\n')
      .filter((line) => line !== '' && !line.startsWith(`${presented.host} ${presented.port} `))
      .map((line) => `${line}\n`).join('');
    this.store.write(others + storedLine(presented));
  }

  private async askTrust(): Promise<Trust> {
    if (this.settings.credentialsFromStdin) return 'refused';
    for (;;) {
      const answer = await this.terminal.readLine('Do you trust the above certificate? (Y/T/N) ');
      if (answer === null) {
        this.print(['', 'Error: Could not read answer from stdin.']);
        return 'refused';
      }
      switch (answer.charAt(0).toLowerCase()) {
        case 'y': return 'stored';
        case 't': return 'once';
        case 'n': return 'refused';
        default: this.print(['']);
      }
    }
  }

  private warnNameMismatch(certificate: X509Certificate, { host, port }: StoredCertificate, commonName: string): void {
    const alternatives = (certificate.extensions?.subjectAltName ?? []).filter((name) => name.startsWith('DNS:')).map((name) => name.slice('DNS:'.length));
    for (const line of [
      BANNER, '@           WARNING: CERTIFICATE NAME MISMATCH!           @', BANNER,
      `The hostname used for this connection (${host}:${port}) `,
      `does not match ${alternatives.length < 1 ? 'the name' : 'any of the names'} given in the certificate:`,
      'Common Name (CN):', `\t${commonName === '' ? 'no CN found in certificate' : commonName}`,
      ...(alternatives.length > 0 ? ['Alternative names:', ...alternatives.map((name) => `\t ${name}`)] : []),
      'A valid certificate for the wrong name should NOT be trusted!',
    ]) this.log.error(CRYPTO, line);
  }

  private warnChanged({ host, port, fingerprint }: StoredCertificate): void {
    for (const line of [
      `The host key for ${host}:${port} has changed`,
      BANNER, '@    WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED!     @', BANNER,
      'IT IS POSSIBLE THAT SOMEONE IS DOING SOMETHING NASTY!',
      'Someone could be eavesdropping on you right now (man-in-the-middle attack)!',
      'It is also possible that a host key has just been changed.',
      `The fingerprint for the host key sent by the remote host is ${fingerprint}`,
      'Please contact your system administrator.',
      `Add correct host key in ${this.store.path} to get rid of this message.`,
      `Host key for ${host} has changed and you have requested strict checking.`,
      'Host key verification failed.',
    ]) this.log.error(CRYPTO, line);
  }
}
