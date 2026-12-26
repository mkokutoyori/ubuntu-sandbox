/**
 * docs/PRD-OpenSSL.md — le moteur, une porte par plateforme.
 *
 * Ce que ce fichier tient de plus important n'est pas le dispatch mais
 * le §5 P1 : ce qui peut être RÉEL l'est. `dgst -sha256` appelle le
 * `sha256Hex` de `src/crypto/`, celui-là même que `sha256sum` utilise,
 * si bien que les deux commandes ne peuvent pas diverger sur la même
 * machine. Un simulateur où elles différeraient enseignerait qu'une
 * empreinte dépend de l'outil qui la calcule.
 */

import { connectErrno } from '@/network/tcp/types';
import { hexToBytes, bytesToFileText, fileTextToBytes } from '@/crypto/encoding';
import { materialToPublicKey, bitLength } from '@/crypto/rsa';
import type { PkiPrivateKey } from '@/network/pki/PkiKeyPair';
import { parseGroupList } from '@/network/tls/legacy/sslConf';
import { type X509Certificate } from '@/network/pki/X509Certificate';
import { opensslDistinguishedName } from '@/network/pki/der/DistinguishedName';
import { certToPem, pemToCertChain, pemToCrl } from '@/network/pki/pem';

import type { VerificationReason } from '@/network/pki/CertificateVerifier';
import { x509VerifyError } from '@/network/pki/x509VerifyErrors';
import { CertificateRevocationList } from '@/network/pki/CertificateRevocationList';
import {
  createCipherList } from '@/network/tls/legacy/cipherString';
import {
  isImplementedCipher, legacySuiteByName, type TlsProtocolVersion } from '@/network/tls/legacy/legacyCipherSuites';
import { opensslDate, peerChainLines, opensslHexDump } from './OpenSslText';
import { parseArgs } from './OpenSslArgs';
import { strerror } from '@/network/core/Errno';
import { inputPem, pemToPrivateKey } from './OpenSslKeys';
import {
  briefReport, connectionRefused, failedHandshakeReport, isDnsName, lookupFailed, peerVerification, type PeerVerification } from './OpenSslSClientReport';
import { ocspResponseText } from './OcspText';
import type { TlsHandshakeDetails } from '@/network/tls/tlsPeerProbe';
import { sslSessionFromPem, sslSessionToPem } from '@/network/tls/sslSession';
import { sslSessionToResumable, ticketToSslSession, legacyToSslSession } from '@/network/tls/sslSessionBridge';
import type { SessionTicket } from '@/network/tls/sessionTickets';
import type { ResumableLegacySession } from '@/network/tls/legacy/legacySessions';
import type { TlsPeerChannelPort, TlsPeerProbe, TlsPeerProbeOptions } from './OpenSslHost';
import { ok, fail, type OpenSslHost, type OpenSslResult } from './OpenSslHost';



export interface TlsToolOptions { readonly interactive?: boolean; readonly print?: (line: string) => void }

function unreadable(host: OpenSslHost, path: string): string {
  return strerror(host.readErrno(path) ?? 'ENOENT');
}

/**
 * `ciphers` n'énumère PAS la liste d'un vrai openssl : il rend ce que
 * les transports TLS de CE dépôt offrent réellement
 * (`MANDATORY_CIPHER_SUITES`). Réciter la liste d'une autre machine
 * décrirait une autre machine — c'est la règle du §P4.
 */
const IPV4_RE = /^\d{1,3}(\.\d{1,3}){3}$/;

function verifyCodeFor(chain: readonly X509Certificate[], reason: string | null): readonly [number, string] {
  if (reason === null) return [0, 'ok'];
  const { n, texte } = x509VerifyError(reason as VerificationReason, chain[0], [], chain);
  return [n, texte];
}

function finishSClientReport(
  lignes: string[], probe: Extract<TlsPeerProbe, { ok: true }>, details: TlsHandshakeDetails,
  leaf: X509Certificate, { code, text }: PeerVerification, full = true,
): OpenSslResult {
  const version = probe.protocolVersion ?? '1.3';
  const suite = probe.cipherSuite ?? '';
  const suiteName = legacySuiteByName(suite)?.opensslName ?? suite;
  if (full) {
    if (details.requestedClientCertificateAuthorities !== null && details.requestedClientCertificateAuthorities.length > 0) {
      lignes.push('Acceptable client certificate CA names', ...details.requestedClientCertificateAuthorities.map(opensslDistinguishedName));
    } else lignes.push('No client certificate CA names sent');
    if (details.peerSignature) {
      lignes.push(...(details.peerSignature.digest === null ? [] : [`Peer signing digest: ${details.peerSignature.digest}`]), `Peer signature type: ${details.peerSignature.type}`);
    }
    if (details.serverTempKey) lignes.push(`Server Temp Key: ${details.serverTempKey}`);
    lignes.push('---', `SSL handshake has read ${details.bytesRead} bytes and written ${details.bytesWritten} bytes`);
  }
  lignes.push(code === 0 ? 'Verification: OK' : `Verification error: ${text}`, '---');
  lignes.push(`${details.resumed ? 'Reused' : 'New'}, TLSv${version}, Cipher is ${suiteName}`);
  const rsa = materialToPublicKey(leaf.publicKey.material);
  lignes.push(`Server public key is ${rsa ? bitLength(rsa.n) : 256} bit`);
  lignes.push(`Secure Renegotiation IS ${version === '1.3' ? 'NOT ' : ''}supported`, 'Compression: NONE', 'Expansion: NONE');
  lignes.push(details.alpn ? `ALPN protocol: ${details.alpn}` : 'No ALPN negotiated');
  if (version === '1.3') {
    lignes.push(`Early data was ${details.earlyData === 'not-sent' ? 'not sent' : details.earlyData}`, `Verify return code: ${code} (${text})`, '---');
  } else {
    const kept = details.legacySession;
    lignes.push('SSL-Session:', `    Protocol  : TLSv${version}`, `    Cipher    : ${suiteName}`);
    if (kept) {
      lignes.push(`    Session-ID: ${kept.state.id.toUpperCase()}`, '    Session-ID-ctx: ', `    Master-Key: ${kept.state.master.toUpperCase()}`,
        '    PSK identity: None', '    PSK identity hint: None', '    SRP username: None');
      if (kept.ticket !== null) {
        lignes.push(`    TLS session ticket lifetime hint: ${kept.state.lifetimeSeconds} (seconds)`, '    TLS session ticket:',
          ...opensslHexDump(hexToBytes(kept.ticket), '    '), '');
      }
      lignes.push(`    Start Time: ${Math.floor(kept.state.createdAt / 1000)}`, '    Timeout   : 7200 (sec)');
    } else {
      lignes.push('    Timeout   : 7200 (sec)');
    }
    lignes.push(`    Verify return code: ${code} (${text})`, `    Extended master secret: ${kept ? (kept.state.extendedMasterSecret ? 'yes' : 'no') : 'yes'}`, '---');
  }
  if (probe.received !== undefined) {
    if (probe.received.length > 0) lignes.push(bytesToFileText(probe.received));
    return { output: lignes.join('\n'), stderr: 'DONE', exitCode: 0 };
  }
  if (probe.channel) return { ...ok(lignes.join('\n')), channel: probe.channel, channelVersion: version };
  return ok(lignes.join('\n'));
}

function reconnectingReport(
  host: OpenSslHost, ip: string, port: number, serverName: unknown, probeOptions: TlsPeerProbeOptions,
  lignes: string[], first: Extract<TlsPeerProbe, { ok: true }>, firstDetails: TlsHandshakeDetails, leaf: X509Certificate, verification: PeerVerification,
): OpenSslResult {
  const report = finishSClientReport(lignes, first, firstDetails, leaf, verification);
  const more: string[] = [];
  let previous = firstDetails;
  let version = first.protocolVersion ?? '1.3';
  for (let attempt = 0; attempt < RECONNECTIONS; attempt++) {
    more.push('drop connection and then reconnect', 'CONNECTED(00000003)');
    const again = host.tlsPeerCertificate?.(ip, port, typeof serverName === 'string' ? serverName : undefined, {
      ...probeOptions,
      versions: [version as TlsProtocolVersion],
      ...(previous.ticket !== null ? { resumptionTicket: previous.ticket } : {}),
      ...(previous.legacySession !== null ? { legacySession: previous.legacySession } : {}),
    });
    if (!again || again.ok === false || !again.details || !again.certificate) {
      more.push(`TLS handshake yielded no peer certificate: ${again && again.ok === false ? again.reason ?? 'handshake failed' : 'no answer'}`);
      break;
    }
    finishSClientReport(more, again, again.details, again.certificate, verification, false);
    previous = again.details;
    version = again.protocolVersion ?? version;
  }
  return { ...report, output: `${report.output}\n${more.join('\n')}` };
}

const RECONNECTIONS = 5;

/**
 * `s_client -connect hôte:port` — une VRAIE connexion par la pile TCP du
 * simulateur, comme `curl` et `nc` en ouvrent déjà. Il n'y a rien à
 * inventer ici : le transport existe, et le verdict rendu est celui du
 * fil.
 */
export function runSClient(host: OpenSslHost, argv: readonly string[], interactive = false): OpenSslResult {
  const { opts } = parseArgs('s_client', argv);
  const stdinText = host.stdin();
  const commandsEnabled = !opts.has('-quiet') && !opts.has('-ign_eof') && !opts.has('-nocommands');
  if (interactive || stdinText === null || !commandsEnabled || !/^[QRKk]/m.test(stdinText)) return runSClientCore(host, argv, interactive);
  const connected = runSClientCore(host, argv, true);
  const channel = connected.channel;
  if (channel === undefined) return connected;
  return replayStdinCommands(connected, channel, stdinText, connected.channelVersion ?? '1.3');
}

function replayStdinCommands(
  connected: OpenSslResult, channel: TlsPeerChannelPort, stdinText: string, version: string,
): OpenSslResult {
  const output = [connected.output];
  const stderr: string[] = [];
  const lines = stdinText.split('\n');
  if (stdinText.endsWith('\n')) lines.pop();
  let pending = '';
  const flush = (): void => {
    if (pending === '') return;
    const answer = bytesToFileText(channel.exchange(fileTextToBytes(pending)));
    pending = '';
    if (answer !== '') output.push(answer.replace(/\r?\n$/, ''));
  };
  for (const line of lines) {
    if (line.startsWith('Q')) { flush(); break; }
    if (line.startsWith('R')) {
      flush();
      stderr.push('RENEGOTIATING');
      if (version !== '1.3') channel.renegotiate();
    } else if (line.startsWith('K') || line.startsWith('k')) {
      flush();
      stderr.push('KEYUPDATE');
      if (version === '1.3') channel.keyUpdate(line.startsWith('K'));
    } else {
      pending += `${line}\n`;
    }
  }
  flush();
  channel.close();
  stderr.push('DONE');
  return { output: output.join('\n'), stderr: stderr.join('\n'), exitCode: 0 };
}

function runSClientCore(host: OpenSslHost, argv: readonly string[], interactive: boolean): OpenSslResult {
  const { opts, operands } = parseArgs('s_client', argv);
  if (opts.has('-ssl3')) return fail('s_client: Unknown option: -ssl3\ns_client: Use -help for summary.', 1);
  const requested = opts.get('-connect') ?? operands[0];
  const cible = typeof requested === 'string' ? requested : 'localhost:4433';
  const sep = cible.lastIndexOf(':');
  const nom = sep < 0 ? cible : cible.slice(0, sep) || 'localhost';
  const port = sep < 0 ? NaN : Number(cible.slice(sep + 1));
  const ip = IPV4_RE.test(nom) ? nom : host.resolveHost(nom);
  if (ip === null) return lookupFailed(host, 'Name or service not known');
  if (!Number.isInteger(port) || port <= 0 || port > 65535) return lookupFailed(host, 'Servname not supported for ai_socktype');

  if (host.tlsPeerCertificate === undefined) {
    const verdict = host.tcpConnect(ip, port);
    if (verdict !== 'open') return connectionRefused(host, connectErrno(verdict));
  }

  const cheminCa = opts.get('-CAfile');
  let fileAnchors: X509Certificate[] = [];
  if (typeof cheminCa === 'string') {
    const t = host.readFile(cheminCa);
    if (t === null) return fail(`Can't open "${cheminCa}" for reading, ${unreadable(host, cheminCa)}`);
    fileAnchors = pemToCertChain(t);
  }

  const crlPath = opts.get('-CRLfile');
  const crls: CertificateRevocationList[] = [];
  if (typeof crlPath === 'string') {
    const crlText = host.readFile(crlPath);
    if (crlText === null) return fail(`Can't open "${crlPath}" for reading, ${unreadable(host, crlPath)}`, 1);
    const crl = pemToCrl(inputPem(crlText, 'X509 CRL'));
    if (crl) crls.push(crl);
  }
  const nomServeur = opts.has('-noservername') ? undefined : opts.get('-servername') ?? (isDnsName(nom) ? nom : undefined);
  const notices = typeof nomServeur === 'string' ? [] : ["Can't use SSL_get_servername"];
  const cipherSpec = opts.get('-cipher');
  const groupsFlag = opts.has('-groups') ? '-groups' : '-curves';
  const groupsSpec = opts.get(groupsFlag);
  let offeredGroups: string[] = [];
  if (typeof groupsSpec === 'string') {
    const parsed = parseGroupList(groupsSpec);
    if (parsed.ok === false) return fail(`Call to SSL_CONF_cmd(${groupsFlag}, ${groupsSpec}) failed\n${parsed.error}`, 1);
    offeredGroups = parsed.groups;
  }
  const forced = (['-tls1_3', '-tls1_2', '-tls1_1', '-tls1'] as const).find((flag) => opts.has(flag));
  const versionOf: Record<string, TlsProtocolVersion> = {
    '-tls1_3': '1.3', '-tls1_2': '1.2', '-tls1_1': '1.1', '-tls1': '1.0',
  };
  const versions: readonly TlsProtocolVersion[] = forced
    ? [versionOf[forced]]
    : opts.has('-no_tls1_3') ? ['1.2'] : ['1.3', '1.2'];
  if (typeof cipherSpec === 'string') {
    const list = createCipherList(cipherSpec, { isAvailable: isImplementedCipher });
    if (list.ok === false) return fail(`Error setting cipher list\n${list.error}`, 1);
  }
  let clientCredential: { chain: X509Certificate[]; privateKey: PkiPrivateKey } | undefined;
  const clientCertPath = opts.get('-cert');
  if (typeof clientCertPath === 'string') {
    const certText = host.readFile(clientCertPath);
    if (certText === null) return fail(`Can't open "${clientCertPath}" for reading, ${unreadable(host, clientCertPath)}`, 1);
    const keyPath = typeof opts.get('-key') === 'string' ? opts.get('-key') as string : clientCertPath;
    const keyText = host.readFile(keyPath);
    if (keyText === null) return fail(`Can't open "${keyPath}" for reading, ${unreadable(host, keyPath)}`, 1);
    const key = pemToPrivateKey(keyText);
    const chain = pemToCertChain(certText);
    if (key === null || chain.length === 0) return fail('Error getting private key or certificate', 1);
    clientCredential = { chain, privateKey: key };
  }
  let resumeTicket: SessionTicket | undefined;
  let resumeLegacy: ResumableLegacySession | undefined;
  const sessionInPath = opts.get('-sess_in');
  if (typeof sessionInPath === 'string') {
    const sessionText = host.readFile(sessionInPath);
    const loaded = sessionText === null ? null : sslSessionFromPem(sessionText);
    if (loaded === null) return fail(`Can't open session file ${sessionInPath}`, 1);
    const resumable = sslSessionToResumable(loaded);
    if (resumable.kind === 'unsupported') return fail(`Can't use session file ${sessionInPath}: ${resumable.reason}`, 1);
    if (resumable.kind === 'tls13') resumeTicket = resumable.ticket;
    else resumeLegacy = resumable.session;
  }
  let earlyData: Uint8Array | undefined;
  const earlyPath = opts.get('-early_data');
  if (typeof earlyPath === 'string') {
    const earlyText = host.readFile(earlyPath);
    if (earlyText === null) return fail(`Can't open "${earlyPath}" for reading, ${unreadable(host, earlyPath)}`, 1);
    earlyData = fileTextToBytes(earlyText);
  }
  const startTlsValue = opts.get('-starttls');
  if (typeof startTlsValue === 'string' && startTlsValue !== 'smtp' && startTlsValue !== 'lmtp') {
    return fail(`s_client: Invalid -starttls protocol "${startTlsValue}"\ns_client: Use -help for summary.`, 1);
  }
  const startTlsHostname = opts.get('-name');
  const probeOptions = {
    ...(startTlsValue === 'smtp' || startTlsValue === 'lmtp'
      ? { startTls: { protocol: startTlsValue as 'smtp' | 'lmtp', hostname: typeof startTlsHostname === 'string' ? startTlsHostname : 'mail.example.com' } }
      : {}),
    versions: resumeTicket ? ['1.3' as const] : resumeLegacy ? [resumeLegacy.state.version] : versions,
    ...(typeof cipherSpec === 'string' ? { cipherList: cipherSpec } : {}),
    ...(resumeTicket ? { resumptionTicket: resumeTicket, ...(earlyData && (resumeTicket.maxEarlyDataSize ?? 0) > 0 ? { earlyData } : {}) } : {}),
    ...(resumeLegacy ? { legacySession: resumeLegacy } : {}),
    ...(fileAnchors.length > 0 ? { trustAnchors: fileAnchors } : {}),
    ...(offeredGroups.length > 0 ? { supportedGroups: offeredGroups } : {}),
    ...(crls.length > 0 ? { crls } : {}),
    ...(opts.has('-crl_check') ? { revocationCheck: 'crl-strict' as const } : {}),
    ...(opts.has('-status') ? { requestStatus: true } : {}),
    ...(clientCredential ? { clientCredential } : {}),
    ...(typeof opts.get('-alpn') === 'string' ? { alpn: (opts.get('-alpn') as string).split(',') } : {}),
    ...(host.stdin() !== null && !interactive ? { send: fileTextToBytes(host.stdin()!) } : {}),
    ...(interactive ? { keepOpen: true } : {}),
  };
  const sonde = host.tlsPeerCertificate?.(
    ip, port, typeof nomServeur === 'string' ? nomServeur : undefined, probeOptions);

  if (sonde && sonde.ok === false && sonde.reason === 'connection refused') {
    const verdict = host.tcpConnect(ip, port);
    if (verdict !== 'open') return connectionRefused(host, connectErrno(verdict));
  }

  const echecPoignee = sonde && sonde.ok === false
    ? (sonde.reason ?? 'handshake failed') : null;
  if (echecPoignee !== null && sonde && sonde.ok === false) {
    return failedHandshakeReport(host, {
      reason: echecPoignee, alert: sonde.alert ?? null, bytesRead: sonde.bytesRead ?? 0, bytesWritten: sonde.bytesWritten ?? 0,
      latestVersion: probeOptions.versions[0] ?? '1.3',
    }, opts.has('-brief'), []);
  }

  if (!sonde || sonde.ok === false || !sonde.certificate || !sonde.details) return connectionRefused(host, 'ECONNREFUSED');
  if (opts.has('-quiet')) {
    return ok(sonde.received !== undefined && sonde.received.length > 0 ? bytesToFileText(sonde.received) : '');
  }
  const { certificate: leaf, details } = sonde;
  const chain = sonde.chain && sonde.chain.length > 0 ? sonde.chain : [leaf];
  const reported = verifyCodeFor(chain, sonde.verified ? null : details.verificationReason ?? 'unknown');
  const quiet = opts.has('-brief') || opts.has('-verify_quiet');
  const verification: PeerVerification = details.resumed
    ? { code: reported[0], text: reported[1], transcript: [] }
    : peerVerification(chain, reported, quiet, { anchors: fileAnchors.length > 0 ? fileAnchors : host.trustAnchors?.() ?? [], now: host.now(), crls });
  notices.push(...verification.transcript);
  const sessionOutPath = opts.get('-sess_out');
  if (typeof sessionOutPath === 'string') {
    const context = {
      peer: leaf, verifyResult: resumeTicket?.verifyResult ?? verification.code,
      ...(typeof nomServeur === 'string' ? { serverName: nomServeur } : {}),
      ...(details.alpn ? { alpn: details.alpn } : {}),
    };
    const stored = details.ticket ? ticketToSslSession(details.ticket, context)
      : details.legacySession ? legacyToSslSession(details.legacySession, context) : null;
    if (stored !== null && !host.writeFile(sessionOutPath, sslSessionToPem(stored))) {
      return fail(`Can't open "${sessionOutPath}" for writing`, 1);
    }
  }
  const received = sonde.received !== undefined && sonde.received.length > 0 ? bytesToFileText(sonde.received) : '';
  if (opts.has('-brief')) {
    const suite = legacySuiteByName(sonde.cipherSuite ?? '')?.opensslName ?? sonde.cipherSuite ?? '';
    const summary = [...notices, ...briefReport(sonde.protocolVersion ?? '1.3', suite, leaf, details, verification)];
    return { output: received, stderr: [...summary, ...(host.stdin() === null || interactive ? [] : ['DONE'])].join('\n'), exitCode: 0, ...(sonde.channel ? { channel: sonde.channel, channelVersion: sonde.protocolVersion ?? '1.3' } : {}) };
  }
  const lignes: string[] = [
    '---', 'Certificate chain', ...peerChainLines(chain, opensslDate, opts.has('-showcerts')), '---', 'Server certificate',
    ...(opts.has('-showcerts') ? [] : [certToPem(leaf).trimEnd()]),
    `subject=${opensslDistinguishedName(leaf.subject)}`, `issuer=${opensslDistinguishedName(leaf.issuer)}`, '---',
  ];
  if (opts.has('-status')) {
    const staple = sonde.staple ?? null;
    if (staple === null) lignes.push('OCSP response: no response sent');
    else lignes.push('OCSP response: ', '======================================', ...ocspResponseText(staple), '======================================');
  }
  const report = opts.has('-reconnect')
    ? reconnectingReport(host, ip, port, nomServeur, probeOptions, lignes, sonde, details, leaf, verification)
    : finishSClientReport(lignes, sonde, details, leaf, verification);
  const closing = host.stdin() === null || interactive ? report.stderr : 'DONE';
  const stderr = [...notices, ...(closing === '' ? [] : [closing])].join('\n');
  return {
    ...report, output: `CONNECTED(00000003)\n${report.output}`, stderr,
    interleaved: ['CONNECTED(00000003)', ...notices, report.output, ...(closing === '' ? [] : [closing])].join('\n'),
  };
}

export function runSServer(
  host: OpenSslHost, argv: readonly string[],
  options: { readonly interactive?: boolean; readonly print?: (line: string) => void } = {},
): OpenSslResult {
  const { opts } = parseArgs('s_server', argv);
  const accept = opts.get('-accept') ?? opts.get('-port') ?? '4433';
  const port = Number(typeof accept === 'string' ? accept.slice(accept.lastIndexOf(':') + 1) : NaN);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) return fail(`Error parsing -accept argument ${String(accept)}`, 1);
  const certPath = typeof opts.get('-cert') === 'string' ? opts.get('-cert') as string : 'server.pem';
  const keyPath = typeof opts.get('-key') === 'string' ? opts.get('-key') as string : certPath;
  const certText = host.readFile(certPath);
  if (certText === null) return fail(`Can't open "${certPath}" for reading, ${unreadable(host, certPath)}`, 1);
  const chain = pemToCertChain(certText);
  const keyText = host.readFile(keyPath);
  if (keyText === null) return fail(`Can't open "${keyPath}" for reading, ${unreadable(host, keyPath)}`, 1);
  const privateKey = pemToPrivateKey(keyText);
  if (chain.length === 0 || privateKey === null) return fail('Error getting private key or certificate', 1);
  const mode = opts.has('-www') ? 'www' : opts.has('-WWW') ? 'WWW' : opts.has('-HTTP') ? 'HTTP' : null;
  if (mode === null && options.interactive !== true) {
    return fail('openssl: s_server: interactive mode reads application data from a terminal; use -www, -WWW or -HTTP', 1);
  }
  const forced = (['-tls1_3', '-tls1_2', '-tls1_1', '-tls1'] as const).find((flag) => opts.has(flag));
  const versionOf: Record<string, TlsProtocolVersion> = { '-tls1_3': '1.3', '-tls1_2': '1.2', '-tls1_1': '1.1', '-tls1': '1.0' };
  const protocols: readonly TlsProtocolVersion[] | undefined = forced ? [versionOf[forced]] : opts.has('-no_tls1_3') ? ['1.2'] : undefined;
  const cipherSpec = opts.get('-cipher');
  if (typeof cipherSpec === 'string') {
    const list = createCipherList(cipherSpec, { isAvailable: isImplementedCipher });
    if (list.ok === false) return fail(`Error setting cipher list\n${list.error}`, 1);
  }
  const root = (host.workingDirectory?.() ?? '.').replace(/\/+$/, '');
  let clientAuth: { anchors: X509Certificate[]; required: boolean } | undefined;
  if (opts.has('-Verify') || opts.has('-verify')) {
    const caPath = opts.get('-CAfile');
    if (typeof caPath !== 'string') return fail('Error: -Verify/-verify needs -CAfile to locate the trusted certificates', 1);
    const caText = host.readFile(caPath);
    if (caText === null) return fail(`Can't open "${caPath}" for reading, ${unreadable(host, caPath)}`, 1);
    clientAuth = { anchors: pemToCertChain(caText), required: opts.has('-Verify') };
  }
  if (mode === null) {
    const print = options.print ?? (() => undefined);
    const controller = host.serveTlsStream?.(port, {
      chain, privateKey, ...(clientAuth ? { clientAuth } : {}),
      ...(protocols ? { protocols } : {}), ...(typeof cipherSpec === 'string' ? { cipherList: cipherSpec } : {}),
    }, {
      accepted: () => undefined,
      data: (text) => { for (const line of text.replace(/\r?\n$/, '').split(/\r?\n/)) print(line); },
      closed: () => { print('shutting down SSL'); print('CONNECTION CLOSED'); print('ACCEPT'); },
    });
    if (controller === undefined) return fail('openssl: s_server: cannot listen on this host', 1);
    if (controller === false) return fail('bind: Address already in use\nbind:errno=98', 1);
    return { ...ok('Using default temp DH parameters\nACCEPT'), streamServer: controller };
  }
  const served = host.serveTls?.(port, {
    chain, privateKey, ...(clientAuth ? { clientAuth } : {}), ...(protocols ? { protocols } : {}), ...(typeof cipherSpec === 'string' ? { cipherList: cipherSpec } : {}),
  }, (method, target) => {
    if (mode === 'www') {
      return { status: 200, contentType: 'text/html', body: `<HTML><BODY BGCOLOR="#ffffff">\n<pre>\n\ns_server -accept ${port} -www \n</pre></BODY></HTML>\n` };
    }
    const path = decodeURIComponent(target.split('?')[0]).replace(/^\/+/, '');
    const content = method === 'GET' && !path.includes('..') ? host.readFile(`${root}/${path === '' ? 'index.html' : path}`) : null;
    return content === null
      ? { status: 404, contentType: 'text/plain', body: `Error opening '${path}'\n` }
      : { status: 200, contentType: 'text/plain', body: content };
  });
  if (served === undefined) return fail('openssl: s_server: cannot listen on this host', 1);
  if (served === false) return fail(`bind: Address already in use\nbind:errno=98`, 1);
  return ok('Using default temp DH parameters\nACCEPT');
}
