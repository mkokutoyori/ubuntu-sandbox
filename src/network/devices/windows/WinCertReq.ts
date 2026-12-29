import type { FileRequestResult, WindowsAdcsRole } from '../windows/server/adcs/CaRole';
import type { WindowsCertStore } from './CertStore';
import { certificateThumbprint } from '@/network/pki/thumbprint';
import { buildCertificateRequest } from '@/network/pki/CertificateSigningRequest';
import { signatureAlgorithmOf } from '@/network/pki/signatureAlgorithms';
import { certToPem, csrToPem, fileTextToCert, pemToCsr } from '@/network/pki/pem';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import type { VerificationReason } from '@/network/pki/CertificateVerifier';
import { windowsDistinguishedName } from './WindowsDistinguishedName';
import { windowsKeyPair } from './pki/windowsKeyPair';
import { readRequestPolicy } from './pki/RequestPolicy';

export interface WindowsFilePort {
  read(path: string): string | null;
  write(path: string, content: string): boolean;
  normalize(path: string): string;
}

export interface CertReqContext {
  adcs: WindowsAdcsRole | null;
  certStore: WindowsCertStore;
  readonly files: WindowsFilePort;
  readonly hostname: string;
  judge(cert: X509Certificate): VerificationReason | null;
  displayDate(epochMs: number): string;
  setExitCode(code: number): void;
}

const USAGE = 'CertReq usage: CertReq [-submit] -template <template> -subject <subject>';
const UNAVAILABLE = 'The RPC server is unavailable. 0x800706ba (WIN32: 1722 RPC_S_SERVER_UNAVAILABLE)';
const FILE_NOT_FOUND = 'The system cannot find the file specified. 0x80070002 (WIN32: 2 ERROR_FILE_NOT_FOUND)';
const INVALID_DATA = 'The data is invalid. 0x8007000d (WIN32: 13 ERROR_INVALID_DATA)';
const NOT_FOUND = 'Cannot find object or property. 0x80092004 (-2146885628 CRYPT_E_NOT_FOUND)';
const UNTRUSTED_ROOT = 'A certificate chain processed, but terminated in a root certificate which is not trusted by the trust provider. 0x800b0109 (-2146762487 CERT_E_UNTRUSTEDROOT)';

const VALUED = new Set(['-config', '-attrib', '-subject', '-template', '-eku']);
const FLAGS = new Set(['-f', '-q', '-machine']);

interface ParsedArguments {
  readonly options: ReadonlyMap<string, string>;
  readonly files: readonly string[];
  readonly unknown: string | null;
}

function parseArguments(args: readonly string[]): ParsedArguments {
  const options = new Map<string, string>();
  const files: string[] = [];
  let unknown: string | null = null;
  for (let i = 0; i < args.length; i++) {
    const name = args[i].toLowerCase();
    if (VALUED.has(name) && args[i + 1] !== undefined) options.set(name, args[++i]);
    else if (FLAGS.has(name)) options.set(name, '');
    else if (name.startsWith('-')) unknown ??= args[i];
    else files.push(args[i]);
  }
  return { options, files, unknown };
}

function refused(ctx: CertReqContext, message: string): string {
  ctx.setExitCode(1);
  return `Certificate Request Processor: ${message}`;
}

function newRequest(ctx: CertReqContext, args: readonly string[]): string {
  const { options, files: [policyFile, requestFile], unknown } = parseArguments(args);
  if (unknown !== null || policyFile === undefined || requestFile === undefined) return refused(ctx, INVALID_DATA);
  const text = ctx.files.read(ctx.files.normalize(policyFile));
  if (text === null) return refused(ctx, FILE_NOT_FOUND);
  const target = ctx.files.normalize(requestFile);
  if (ctx.files.read(target) !== null && !options.has('-f')) return refused(ctx, 'The file exists. 0x80070050 (WIN32: 80 ERROR_FILE_EXISTS)');
  const reading = readRequestPolicy(text);
  if ('refused' in reading) return refused(ctx, `${INVALID_DATA}\n${policyFile}(${reading.refused})`);
  const { policy } = reading;
  const keys = windowsKeyPair(policy);
  const request = csrToPem(buildCertificateRequest(policy.subject, keys, policy.subjectAltNames, {
    ...(policy.keyUsage.length > 0 ? { keyUsage: policy.keyUsage } : {}),
    ...(policy.extKeyUsage.length > 0 ? { extKeyUsage: policy.extKeyUsage } : {}),
  }, undefined, signatureAlgorithmOf(policy.algorithm, policy.digest)));
  ctx.files.write(target, request.replace(/CERTIFICATE REQUEST/g, 'NEW CERTIFICATE REQUEST').replace(/\n/g, '\r\n'));
  ctx.certStore.addPending({ request, privateKey: keys.privateKey, exportable: policy.exportable });
  ctx.setExitCode(0);
  return 'CertReq: Request Created';
}

function acceptCertificate(ctx: CertReqContext, args: readonly string[]): string {
  const { files: [file], unknown } = parseArguments(args);
  if (unknown !== null || file === undefined) return refused(ctx, INVALID_DATA);
  const text = ctx.files.read(ctx.files.normalize(file));
  if (text === null) return refused(ctx, FILE_NOT_FOUND);
  const certificate = fileTextToCert(text);
  if (certificate === null) return refused(ctx, INVALID_DATA);
  if (ctx.judge(certificate) === 'unknown') return refused(ctx, UNTRUSTED_ROOT);
  const request = ctx.certStore.takePendingFor(certificate);
  if (request === null) return refused(ctx, NOT_FOUND);
  ctx.certStore.add(certificate, request.privateKey, request.exportable);
  ctx.setExitCode(0);
  return [
    'Installed Certificate:',
    `  Serial Number: ${certificate.serialNumber.toLowerCase()}`,
    `  Subject: ${windowsDistinguishedName(certificate.subject)}`,
    `  NotBefore: ${ctx.displayDate(certificate.notBefore)}`,
    `  NotAfter: ${ctx.displayDate(certificate.notAfter)}`,
    `  Thumbprint: ${certificateThumbprint(certificate).toLowerCase()}`,
  ].join('\n');
}

function namesThisAuthority(ctx: CertReqContext, config: string | undefined): boolean {
  if (config === undefined) return true;
  const [host, name] = config.split('\\');
  const local = [ctx.hostname, 'localhost', '.'].some((known) => known.toLowerCase() === host.split('.')[0].toLowerCase());
  return local && name?.toLowerCase() === ctx.adcs?.getCaCommonName()?.toLowerCase();
}

function answered(ctx: CertReqContext, outcome: FileRequestResult, certificateFile: string): string {
  const head = [`RequestId: ${outcome.requestId}`, `RequestId: "${outcome.requestId}"`];
  if (outcome.certificate === undefined) {
    ctx.setExitCode(1);
    return [...head, outcome.message].join('\n');
  }
  ctx.files.write(ctx.files.normalize(certificateFile), certToPem(outcome.certificate).replace(/\n/g, '\r\n'));
  ctx.setExitCode(0);
  return [...head, `Certificate retrieved(Issued) ${outcome.message}`].join('\n');
}

function retrieveCertificate(ctx: CertReqContext, args: readonly string[]): string {
  const { options, files: [id, certificateFile], unknown } = parseArguments(args);
  const requestId = Number(id);
  if (unknown !== null || !Number.isInteger(requestId) || certificateFile === undefined) return refused(ctx, INVALID_DATA);
  if (ctx.adcs === null || !namesThisAuthority(ctx, options.get('-config'))) return refused(ctx, UNAVAILABLE);
  const certificate = ctx.adcs.issuedFor(requestId);
  if (certificate !== null) return answered(ctx, { requestId, certificate, message: 'Issued' }, certificateFile);
  return ctx.adcs.isHeld(requestId)
    ? answered(ctx, { requestId, message: 'Certificate request is pending: Taken Under Submission (0)' }, certificateFile)
    : refused(ctx, NOT_FOUND);
}

function submitFile(ctx: CertReqContext, args: readonly string[]): string {
  const { options, files: [requestFile, certificateFile], unknown } = parseArguments(args);
  if (unknown !== null || requestFile === undefined || certificateFile === undefined) return refused(ctx, INVALID_DATA);
  const text = ctx.files.read(ctx.files.normalize(requestFile));
  if (text === null) return refused(ctx, FILE_NOT_FOUND);
  if (ctx.adcs === null || !namesThisAuthority(ctx, options.get('-config'))) return refused(ctx, UNAVAILABLE);
  const request = pemToCsr(text);
  if (request === null) return refused(ctx, INVALID_DATA);
  const template = /(?:^|\\n)CertificateTemplate:([^\\]+)/i.exec(options.get('-attrib') ?? '')?.[1].trim() ?? '';
  const outcome = ctx.adcs.submitCertificateRequest(request, template);
  if (outcome.requestId === undefined) return refused(ctx, outcome.message);
  return answered(ctx, outcome, certificateFile);
}

function submitDirectly(ctx: CertReqContext, options: ReadonlyMap<string, string>): string {
  const subject = options.get('-subject');
  const template = options.get('-template');
  if (!ctx.adcs) return `CertReq: ${UNAVAILABLE}`;
  if (!subject || !template) return USAGE;
  const res = ctx.adcs.submitRequest(subject, template, { requestedEku: options.get('-eku') });
  if (!res.ok) return res.message;
  ctx.certStore.add(res.certificate!, res.privateKey!);
  return `CertReq: Certificate Retrieved\nSerial Number: ${res.certificate!.serialNumber}\nThumbprint: ${certificateThumbprint(res.certificate!)}\nSubject: ${res.certificate!.subject}\nIssuer: ${res.certificate!.issuer}`;
}

export function cmdCertreq(ctx: CertReqContext, args: string[]): string {
  const rest = args.slice(1);
  switch (args[0]?.replace(/^\//, '-').toLowerCase()) {
    case '-new': return newRequest(ctx, rest);
    case '-accept': return acceptCertificate(ctx, rest);
    case '-retrieve': return retrieveCertificate(ctx, rest);
    case '-submit': {
      const { options, files } = parseArguments(rest);
      return files.length > 0 ? submitFile(ctx, rest) : submitDirectly(ctx, options);
    }
    default: return USAGE;
  }
}
