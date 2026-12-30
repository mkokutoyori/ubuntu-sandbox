import { bytesToFileText, bytesToHex, fileTextToBytes, utf8ToBytes } from '@/crypto/encoding';
import { decodeCertificate } from '@/network/pki/der/X509Der';
import { armourDer } from '@/network/pki/pem';
import { verifyErrorText, type VerifyErrorCode } from '@/network/pki/validation/verificationErrors';
import { TLS13_CIPHERS } from '@/network/tls/legacy/cipherString';
import { legacySuiteByCode } from '@/network/tls/legacy/legacyCipherSuites';
import { decodeSslSession, encodeSslSession, SSL_SESSION_LABEL, sslSessionFromPem, sslSessionToPem, type SslSessionFields } from '@/network/tls/sslSession';
import { CommandSession, resultOf } from './CommandSession';
import { noStartLine, withErrors } from './OpenSslErrorQueue';
import type { OpenSslHost, OpenSslResult } from './OpenSslHost';
import { finishWith, outputRefusal, readInputText } from './OpenSslIo';
import { formatRefusal, parseCommandLine, type CommandLine } from './OpenSslOptions';
import { compatibleCertificateText } from './OpenSslPkcs7';
import { opensslHexDump } from './OpenSslText';
import { SESS_ID_OPTIONS } from './UtilityOptionTables';

const PROTOCOL_NAMES: Readonly<Record<number, string>> = { 0x0300: 'SSLv3', 0x0301: 'TLSv1', 0x0302: 'TLSv1.1', 0x0303: 'TLSv1.2', 0x0304: 'TLSv1.3' };
const TLS_1_3 = 0x0304;
const EXTENDED_MASTER_SECRET = 1;
const LONGEST_CONTEXT = 32;

type OutputForm = 'PEM' | 'DER' | 'NSS';

const upperHex = (bytes: Uint8Array): string => bytesToHex(bytes).toUpperCase();

function cipherName(id: number): string {
  return TLS13_CIPHERS.find((cipher) => (cipher.id & 0xffff) === id)?.name ?? legacySuiteByCode(id)?.opensslName ?? id.toString(16).toUpperCase().padStart(4, '0');
}

export function sessionText(session: SslSessionFields): string {
  const tls13 = session.protocolVersion === TLS_1_3;
  return [
    'SSL-Session:', `    Protocol  : ${PROTOCOL_NAMES[session.protocolVersion] ?? 'unknown'}`, `    Cipher    : ${cipherName(session.cipherId)}`,
    `    Session-ID: ${upperHex(session.sessionId)}`, `    Session-ID-ctx: ${upperHex(session.sessionIdContext ?? new Uint8Array(0))}`,
    `    ${tls13 ? 'Resumption PSK' : 'Master-Key'}: ${upperHex(session.masterKey)}`,
    `    PSK identity: ${session.pskIdentity ?? 'None'}`, `    PSK identity hint: ${session.pskIdentityHint ?? 'None'}`, '    SRP username: None',
    ...(session.ticketLifetimeHint === 0 ? [] : [`    TLS session ticket lifetime hint: ${session.ticketLifetimeHint} (seconds)`]),
    ...(session.ticket === undefined ? [] : ['    TLS session ticket:', ...opensslHexDump(session.ticket, '    '), '']),
    ...(session.time === 0 ? [] : [`    Start Time: ${session.time}`]), ...(session.timeout === 0 ? [] : [`    Timeout   : ${session.timeout} (sec)`]),
    `    Verify return code: ${session.verifyResult} (${verifyErrorText(session.verifyResult as VerifyErrorCode)})`,
    `    Extended master secret: ${((session.flags ?? 0) & EXTENDED_MASTER_SECRET) === 0 ? 'no' : 'yes'}`,
    ...(tls13 ? [`    Max Early Data: ${session.maxEarlyData}`] : []),
  ].map((row) => `${row}\n`).join('');
}

class SessionFileCommand extends CommandSession {
  constructor(private readonly host: OpenSslHost, private readonly line: CommandLine) { super(); }

  run(): OpenSslResult {
    const { line, host } = this;
    const form = this.outputForm();
    if (line.rest.length > 0) return line.usageError();
    const session = this.withContext(this.loadedSession());
    const target = { path: line.value('out'), mode: form === 'DER' ? 'binary' as const : 'text' as const };
    const refusal = line.has('noout') && !line.has('text') ? null : outputRefusal(host, target);
    if (refusal !== null) this.refuse(refusal);
    const peer = session.peerDer === undefined ? null : decodeCertificate(session.peerDer);
    let content = line.has('text') ? sessionText(session) : '';
    if (line.has('text') && line.has('cert')) content += peer === null ? 'No certificate present\n' : compatibleCertificateText(peer);
    if (!line.has('noout')) content += line.has('cert') ? this.writtenCertificate(session, form) : this.writtenSession(session, form);
    return finishWith(host, target, content);
  }

  private outputForm(): OutputForm {
    const given = this.line.value('outform') ?? 'PEM';
    const refusal = formatRefusal('sess_id', given, ['PEM/DER', 'nss']);
    if (refusal !== null) return this.refuse(refusal, 'sess_id: Use -help for summary.');
    return /^[dD]/.test(given) ? 'DER' : /^[nN]/.test(given) ? 'NSS' : 'PEM';
  }

  private loadedSession(): SslSessionFields {
    const { line, host } = this;
    const asDer = line.wantsDer('inform');
    const text = this.obtained(readInputText(host, line.value('in'), asDer ? 'binary' : 'text'));
    const session = asDer ? this.decoded(text) : sslSessionFromPem(text);
    return session ?? this.refuse(withErrors(host, 'unable to load SSL_SESSION', asDer ? [] : [noStartLine(SSL_SESSION_LABEL)]));
  }

  private decoded(text: string): SslSessionFields | null {
    try { return decodeSslSession(fileTextToBytes(text)); } catch { return null; }
  }

  private withContext(session: SslSessionFields): SslSessionFields {
    const context = this.line.value('context');
    if (context === undefined) return session;
    const sessionIdContext = utf8ToBytes(context);
    return sessionIdContext.length > LONGEST_CONTEXT ? this.refuse('Context too long') : { ...session, sessionIdContext };
  }

  private writtenSession(session: SslSessionFields, form: OutputForm): string {
    if (form === 'DER') return bytesToFileText(encodeSslSession(session));
    if (form === 'PEM') return sslSessionToPem(session);
    if (session.sessionId.length === 0 || session.masterKey.length === 0) return this.refuse('unable to write SSL_SESSION');
    return `RSA Session-ID:${upperHex(session.sessionId)} Master-Key:${upperHex(session.masterKey)}\n`;
  }

  private writtenCertificate({ peerDer }: SslSessionFields, form: OutputForm): string {
    if (peerDer === undefined) return '';
    if (form === 'NSS') return this.refuse('bad output format specified for outfile');
    return form === 'DER' ? bytesToFileText(peerDer) : armourDer(bytesToFileText(peerDer), 'CERTIFICATE');
  }
}

export function runSessId(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(SESS_ID_OPTIONS, argv);
  return parsed.ok === false ? parsed.result : resultOf(() => new SessionFileCommand(host, parsed.line).run());
}
