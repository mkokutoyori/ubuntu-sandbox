import type { X509Certificate } from '@/network/pki/X509Certificate';
import { isSelfSigned } from '@/network/pki/X509Certificate';
import type { PkiPrivateKey } from '@/network/pki/PkiKeyPair';
import { rejectForEveryUse } from '@/network/pki/CertificateTrust';
import { certificateThumbprint } from '@/network/pki/thumbprint';
import { privateKeyPairsWith } from '@/network/pki/keyPairing';

export interface StoredCertEntry {
  readonly cert: X509Certificate;
  readonly privateKey: PkiPrivateKey;
  readonly exportable?: boolean;
}

export interface PendingRequest {
  readonly request: string;
  readonly privateKey: PkiPrivateKey;
  readonly exportable: boolean;
}

export class WindowsCertStore {
  private readonly entries = new Map<string, StoredCertEntry>();
  private readonly intermediates = new Map<string, X509Certificate>();
  private readonly disallowed = new Map<string, X509Certificate>();
  private pending: PendingRequest[] = [];

  add(cert: X509Certificate, privateKey: PkiPrivateKey, exportable = true): string {
    const thumbprint = certificateThumbprint(cert);
    this.entries.set(thumbprint, { cert, privateKey, exportable });
    return thumbprint;
  }

  get(thumbprint: string): StoredCertEntry | null {
    return this.entries.get(thumbprint.toUpperCase()) ?? null;
  }

  remove(thumbprint: string): boolean {
    return this.entries.delete(thumbprint.toUpperCase());
  }

  entriesSnapshot(): StoredCertEntry[] {
    return [...this.entries.values()];
  }

  list(): X509Certificate[] {
    return [...this.entries.values()].map(e => e.cert);
  }

  addIntermediate(cert: X509Certificate): void {
    this.intermediates.set(certificateThumbprint(cert), cert);
  }

  removeIntermediate(thumbprint: string): boolean {
    return this.intermediates.delete(thumbprint.toUpperCase());
  }

  listIntermediates(): X509Certificate[] {
    return [...this.intermediates.values()];
  }

  disallow(cert: X509Certificate): void {
    this.disallowed.set(certificateThumbprint(cert), rejectForEveryUse(cert));
  }

  allowAgain(thumbprint: string): boolean {
    return this.disallowed.delete(thumbprint.toUpperCase());
  }

  listDisallowed(): X509Certificate[] {
    return [...this.disallowed.values()];
  }

  chainOf(cert: X509Certificate): X509Certificate[] {
    const chain: X509Certificate[] = [];
    for (let issuer = this.issuerOf(cert); issuer !== undefined && !chain.includes(issuer); issuer = this.issuerOf(issuer)) chain.push(issuer);
    return chain;
  }

  private issuerOf(cert: X509Certificate): X509Certificate | undefined {
    return isSelfSigned(cert) ? undefined : this.listIntermediates().find((candidate) => candidate.subject === cert.issuer && !isSelfSigned(candidate));
  }

  addPending(request: PendingRequest): void {
    this.pending.push(request);
  }

  pendingRequests(): readonly PendingRequest[] {
    return this.pending;
  }

  takePendingFor(cert: X509Certificate): PendingRequest | null {
    const found = this.pending.find(({ privateKey }) => privateKeyPairsWith(cert.publicKey, privateKey)) ?? null;
    this.pending = this.pending.filter((request) => request !== found);
    return found;
  }
}
