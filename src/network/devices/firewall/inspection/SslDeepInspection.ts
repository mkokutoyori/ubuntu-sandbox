import type { TcpStack, TcpSocket } from '../../../tcp/TcpStack';
import { TlsServerSession } from '../../../tls/TlsServerSession';
import { CertificateAuthority } from '../../../pki/CertificateAuthority';
import {
  encodeRecords, decodeRecords, attachTlsRecordPump,
} from '../../../http/https/TlsRecordWire';
import {
  encryptApplicationData, decryptApplicationData,
} from '../../../http/https/ApplicationDataCipher';
import type { TlsRecord } from '../../../tls/recordLayer';
import { commonNameOf, type X509Certificate } from '../../../pki/X509Certificate';
import { certificateMatchesHostname } from '../../../pki/CertificateVerifier';
import type { LocalCertificate } from '../vpn/CertificateStore';
import type { UntrustedCertAction } from './UtmProfiles';
import { decodeHandshakeMessage } from '../../../tls/messages';
import { categoryOfDomain } from './UrlCategories';
import { TcpInterceptor, type UpstreamLeg } from './TcpInterceptor';
import type { UtmVerdict } from './ContentInspector';
import { replacementPageFor, renderReplacementPage } from './ReplacementMessages';
import { openTlsUpstream, isClientCertificateStop, type ClientCertificateStop, type TlsUpstream } from './TlsUpstream';
import { binaryStringToBytes, bytesToBinaryString } from '@/crypto/encoding';

export interface SslExemption {
  readonly type: string;
  readonly category?: number;
  readonly regex?: string;
  readonly addressName?: string;
}

export interface DeepInspectionProfile {
  readonly name: string;
  readonly ports: readonly number[];
  readonly upstream: UpstreamLeg;
  readonly onReleased?: () => void;
  readonly caName: string;
  readonly untrustedCaName: string;
  readonly serverCertMode: string;
  readonly untrustedCert: UntrustedCertAction;
  readonly minSslVersion?: string;
  readonly clientCertificate: 'bypass' | 'inspect' | 'block';
  readonly sniServerCertCheck: 'enable' | 'strict' | 'disable';
  readonly inspect?: (direction: 'request' | 'response', payload: string, hostOverride?: string) => UtmVerdict | undefined;
  readonly exemptions: readonly SslExemption[];
}

const TLS_ORDER = ['ssl-3.0', 'tls-1.0', 'tls-1.1', 'tls-1.2', 'tls-1.3'];

export function offersBelowMinimum(records: readonly TlsRecord[], minimum: string | undefined): boolean {
  const floor = TLS_ORDER.indexOf(minimum ?? '');
  if (floor < 0) return false;
  for (const record of records) {
    if (record.contentType !== 'handshake') continue;
    try {
      const message = decodeHandshakeMessage(record.fragment);
      if (message.kind !== 'client_hello') continue;
      const highest = message.extensions.supportedVersions.includes('1.3') ? 'tls-1.3' : `tls-${message.legacyVersion}`;
      return TLS_ORDER.indexOf(highest) < floor;
    } catch {
      continue;
    }
  }
  return false;
}

export function serverNameOf(records: readonly TlsRecord[]): string | null {
  for (const record of records) {
    if (record.contentType !== 'handshake') continue;
    try {
      const message = decodeHandshakeMessage(record.fragment);
      if (message.kind === 'client_hello') {
        return message.extensions.serverName ?? null;
      }
    } catch {
      continue;
    }
  }
  return null;
}

export function isExempt(
  profile: DeepInspectionProfile, serverName: string | null, destination: string,
  matchesAddress: (name: string, candidate: string) => boolean = () => false,
): boolean {
  for (const exemption of profile.exemptions) {
    switch (exemption.type) {
      case 'fortiguard-category':
        if (serverName !== null && exemption.category !== undefined
          && categoryOfDomain(serverName) === exemption.category) return true;
        break;
      case 'regex':
        if (serverName !== null && exemption.regex !== undefined) {
          try {
            if (new RegExp(exemption.regex).test(serverName)) return true;
          } catch { break; }
        }
        break;
      case 'address':
      case 'address6':
        if (exemption.addressName !== undefined
          && matchesAddress(exemption.addressName, destination)) return true;
        break;
      case 'wildcard-fqdn':
        if (serverName !== null && exemption.regex !== undefined
          && wildcardMatches(exemption.regex, serverName)) return true;
        break;
    }
  }
  return false;
}

function wildcardMatches(pattern: string, name: string): boolean {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  try {
    return new RegExp(`^${escaped}$`, 'i').test(name);
  } catch {
    return false;
  }
}

export interface DeepInspectionDeps {
  readonly tcp: () => TcpStack;
  readonly localCertificate: (name: string) => LocalCertificate | undefined;
  readonly trustAnchors: () => readonly X509Certificate[];
  readonly matchesAddress: (name: string, candidate: string) => boolean;
  readonly now: () => number;
  readonly onIntercepted?: (server: string, subject: string, issuer: string) => void;
  readonly onUtmBlocked?: (verdict: UtmVerdict) => void;
  readonly onUntrustedCertBlocked?: (server: string, subject: string, profile: string) => void;
  readonly claimPort?: (port: number) => void;
  readonly releasePort?: (port: number) => void;
  readonly onUnclaimed?: (socket: TcpSocket) => void;
}

function latin1(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');
}

const LEAF_VALIDITY_MS = 365 * 24 * 3600 * 1000;



export class SslDeepInspection extends TcpInterceptor<DeepInspectionProfile> {
  constructor(private readonly deps: DeepInspectionDeps) {
    super(deps, 'sslvpnd');
  }

  protected accept(socket: TcpSocket, profile: DeepInspectionProfile): void {
    this.intercept(socket, profile);
  }

  private intercept(clientSocket: TcpSocket, profile: DeepInspectionProfile): void {
    let started = false;
    let relay: ((records: readonly TlsRecord[], raw: string) => void) | null = null;

    attachTlsRecordPump(clientSocket, (records, raw) => {
      if (!started) {
        started = true;
        const serverName = serverNameOf(records);
        if (offersBelowMinimum(records, profile.minSslVersion)) {
          clientSocket.close();
          relay = () => undefined;
          return;
        }
        relay = isExempt(profile, serverName, clientSocket.localIp,
          (name, candidate) => this.deps.matchesAddress(name, candidate))
          ? this.passThrough(clientSocket, profile.upstream)
          : this.terminate(clientSocket, profile, serverName);
      }
      relay?.(records, raw);
    });
  }

  private passThrough(
    clientSocket: TcpSocket, leg: UpstreamLeg,
  ): (records: readonly TlsRecord[], raw: string) => void {
    const upstream = this.deps.tcp().connect(leg.address, leg.port, { localIp: leg.source });
    if (!upstream || upstream.state !== 'established') {
      clientSocket.close();
      return () => undefined;
    }
    clientSocket.onClose(() => { upstream.close(); });

    return (_records, raw) => {
      let answer: string | null = null;
      const stop = upstream.onData((reply) => { answer = String(reply); });
      upstream.write(raw);
      stop();
      if (answer !== null) clientSocket.write(answer);
    };
  }

  private terminate(
    clientSocket: TcpSocket, profile: DeepInspectionProfile, serverName: string | null,
  ): (records: readonly TlsRecord[], raw: string) => void {
    const upstream = this.openUpstream(profile.upstream, serverName ?? undefined);
    if (isClientCertificateStop(upstream)) {
      if (profile.clientCertificate === 'bypass') return this.passThrough(clientSocket, profile.upstream);
      clientSocket.close();
      return () => undefined;
    }
    if (!upstream) { clientSocket.close(); return () => undefined; }

    if (!upstream.verified && profile.untrustedCert === 'block') {
      this.deps.onUntrustedCertBlocked?.(
        clientSocket.localIp, upstream.certificate.subject, profile.name);
      upstream.socket.close();
      clientSocket.close();
      return () => undefined;
    }

    const sniMismatch = serverName !== null && profile.sniServerCertCheck !== 'disable'
      && !certificateMatchesHostname(upstream.certificate, serverName);
    if (sniMismatch && profile.sniServerCertCheck === 'strict') {
      upstream.socket.close();
      clientSocket.close();
      return () => undefined;
    }
    const filteredHost = sniMismatch ? commonNameOf(upstream.certificate.subject) : undefined;

    const trusted = upstream.verified || profile.untrustedCert === 'ignore';
    const authorityName = trusted ? profile.caName : profile.untrustedCaName;
    const leaf = this.reSign(upstream.certificate, authorityName);
    if (!leaf) { upstream.socket.close(); clientSocket.close(); return () => undefined; }

    this.deps.onIntercepted?.(
      clientSocket.localIp, upstream.certificate.subject, leaf.cert.issuer);
    clientSocket.onClose(() => { upstream.socket.close(); });

    const server = new TlsServerSession({
      serverCert: leaf.cert, serverPrivateKey: leaf.privateKey, alpnProtocols: ['http/1.1'],
    });

    let clientSeq = 0;
    let serverSeq = 0;
    let upstreamClientSeq = 0;
    let upstreamServerSeq = 0;
    let handshaking = true;

    return (records) => {
      if (handshaking) {
        const flight = server.handle(records);
        if (flight && flight.length > 0) {
          clientSocket.write(bytesToBinaryString(encodeRecords(flight)));
        }
        if (server.result !== null) handshaking = false;
        return;
      }
      if (server.result !== 'accept') return;

      const { plaintext, nextSeq } = decryptApplicationData(
        server.clientTraffic(), clientSeq, records);
      clientSeq = nextSeq;

      const requestVerdict = profile.inspect?.('request', latin1(plaintext), filteredHost);
      if (requestVerdict?.blocked) {
        serverSeq = this.sendReplacement(clientSocket, server, serverSeq, requestVerdict);
        upstream.socket.close();
        return;
      }

      const forwardedPlaintext = requestVerdict?.rewrittenRequest === undefined
        ? plaintext : binaryStringToBytes(requestVerdict.rewrittenRequest);
      const forwarded = encryptApplicationData(
        upstream.session.clientTraffic(), upstreamClientSeq, forwardedPlaintext);
      upstreamClientSeq = forwarded.nextSeq;

      let answer: TlsRecord[] | null = null;
      const stop = upstream.socket.onData((reply) => {
        answer = decodeRecords(binaryStringToBytes(String(reply)));
      });
      upstream.socket.write(bytesToBinaryString(encodeRecords(forwarded.records)));
      stop();
      if (!answer) return;

      const decoded = decryptApplicationData(
        upstream.session.serverTraffic(), upstreamServerSeq, answer);
      upstreamServerSeq = decoded.nextSeq;

      const responseVerdict = profile.inspect?.('response', latin1(decoded.plaintext));
      if (responseVerdict?.blocked) {
        serverSeq = this.sendReplacement(clientSocket, server, serverSeq, responseVerdict);
        upstream.socket.close();
        return;
      }

      const resealed = encryptApplicationData(
        server.serverTraffic(), serverSeq, decoded.plaintext);
      serverSeq = resealed.nextSeq;
      clientSocket.write(bytesToBinaryString(encodeRecords(resealed.records)));
    };
  }

  private sendReplacement(
    clientSocket: TcpSocket, server: TlsServerSession, serverSeq: number, verdict: UtmVerdict,
  ): number {
    if (verdict.kind === 'ips-blocked') {
      this.deps.onUtmBlocked?.(verdict);
      clientSocket.close();
      return serverSeq;
    }
    const text = renderReplacementPage(replacementPageFor(verdict));
    const sealed = encryptApplicationData(server.serverTraffic(), serverSeq, Uint8Array.from(text, (character) => character.charCodeAt(0) & 0xff));
    clientSocket.write(bytesToBinaryString(encodeRecords(sealed.records)));
    this.deps.onUtmBlocked?.(verdict);
    clientSocket.close();
    return sealed.nextSeq;
  }

  private openUpstream(leg: UpstreamLeg, serverName: string | undefined): TlsUpstream | ClientCertificateStop | null {
    return openTlsUpstream(this.deps.tcp(), this.deps.trustAnchors(), leg.address, leg.port, leg.source, serverName);
  }

  private reSign(server: X509Certificate, authorityName: string) {
    const entry = this.deps.localCertificate(authorityName);
    if (!entry) return null;
    const authority = CertificateAuthority.fromKeyPair(entry.certificate, entry.privateKey);
    const now = this.deps.now();
    return authority.issueCertificate({
      subject: server.subject,
      notBefore: now - 60_000,
      notAfter: now + LEAF_VALIDITY_MS,
      subjectAltNames: server.extensions?.subjectAltName
        ? [...server.extensions.subjectAltName] : undefined,
      extKeyUsage: ['serverAuth'],
    });
  }
}
