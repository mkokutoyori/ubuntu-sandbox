import type { AsaTrustpoolHost } from '@/cli/vendors/asa/asaRevocationFamily';
import { certificateFingerprints } from '@/network/devices/router/pki/CertificateDisplay';
import { parseDocumentUrl, PkiEnrollmentClient } from '@/network/devices/router/pki/PkiEnrollmentClient';
import { mergeIntoTrustpool, parseBundle } from '@/network/devices/router/pki/TrustpoolBundle';
import { parseTftpUrl, tftpGet } from '@/network/devices/shells/cisco/CiscoTftpCopy';
import { certToPem } from '@/network/pki/pem';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INVALID_INPUT } from '../AsaMessages';
import { WordCursor } from '../acl/WordCursor';

const DISK = /^(?:disk0|flash):/i;

const unread = (url: string, why: string): string => `%Error opening ${url} (${why})`;

export class AsaTrustpoolCommands implements AsaTrustpoolHost {
  constructor(private readonly fw: AsaFirewall, private readonly later: (run: Promise<string>) => string, private readonly described: (certificate: X509Certificate) => string) {}

  private get pool() { return this.fw.pki().trustpool; }

  private async read(url: string): Promise<{ readonly text: string } | { readonly error: string }> {
    const tftp = parseTftpUrl(url);
    if (tftp !== null) {
      const got = await tftpGet(this.fw.getUdpEndpoint(), tftp);
      return 'erreur' in got ? { error: got.erreur } : { text: got.texte };
    }
    const document = parseDocumentUrl(url);
    if (document === null) {
      const text = this.fw.flash().files.read(this.fw.flash().resolve(url, '') ?? '');
      return text === undefined || text === null ? { error: unread(url, 'No such file or directory') } : { text };
    }
    const reply = await new PkiEnrollmentClient({ tcp: () => this.fw.getTcpStack(), resolve: (name) => this.fw.addressBehind(name) }).getDocument(document);
    return reply.ok ? { text: reply.body } : { error: unread(url, reply.error ?? 'no answer') };
  }

  importPool(text: string): string {
    const words = WordCursor.of(text);
    const clean = words.accept('clean');
    words.expect('url');
    const url = words.require((word) => (DISK.test(word) || parseTftpUrl(word) !== null || parseDocumentUrl(word) !== null ? word : undefined));
    const signed = words.accept('noconfirm') && words.accept('signature-required');
    words.finish();
    return this.later(this.read(url).then((got) => {
      if ('error' in got) return got.error;
      const bundle = parseBundle(got.text);
      if ('error' in bundle || signed) return ASA_INVALID_INPUT;
      mergeIntoTrustpool(this.pool, bundle.certificates, clean);
      return '';
    }));
  }

  exportPool(target: string): string {
    const path = this.fw.flash().resolve(target, '');
    if (path === undefined || !this.fw.storeFile(path, this.pool.certificates.map(certToPem).join(''))) return ASA_INVALID_INPUT;
    return `Trustpool certificates exported to disk0:/${path}`;
  }

  removeFromPool(text: string): string {
    const words = WordCursor.of(text);
    const wanted = words.require((word) => (/^[\da-f]+$/i.test(word) ? word.toLowerCase() : undefined));
    words.accept('noconfirm');
    words.finish();
    const kept = this.pool.certificates.filter((each) => !Object.values(certificateFingerprints(each)).some((print) => print.replace(/\s/g, '').toLowerCase() === wanted));
    if (kept.length === this.pool.certificates.length) return ASA_INVALID_INPUT;
    this.pool.certificates = kept;
    return '';
  }

  clearPool(): string { this.pool.certificates = []; return ''; }

  showPool(): string {
    return this.pool.certificates.map((each) => `${this.described(each)}\n  Fingerprint: ${certificateFingerprints(each).md5.toLowerCase()}`).join('\n\n');
  }
}
