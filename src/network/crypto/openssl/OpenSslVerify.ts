import { factsOf } from '@/network/pki/validation/CertificateFacts';
import { PathValidation, type PathCallback, type PathEvent, type PathParameters, type PathResult, type PathSources } from '@/network/pki/validation/PathValidation';
import { PURPOSES } from '@/network/pki/validation/purposes';
import { VERIFY_ERROR, verifyErrorText, type VerifyErrorCode } from '@/network/pki/validation/verificationErrors';
import type { CertificateRevocationList } from '@/network/pki/CertificateRevocationList';
import { nameStyleFrom, printedName, type NamePrintingStyle } from '@/network/pki/der/NamePrinting';
import { tbsBytesOfCrl } from '@/network/pki/der/CrlDer';
import { tbsPayload, type X509Certificate } from '@/network/pki/X509Certificate';
import { CommandSession, resultOf } from './CommandSession';
import { itemVerificationErrors, verificationParameterRefusal } from './OpenSslCertificateSigning';
import { listsFromDistributionPoints } from './OpenSslCrlDownload';
import { printErrors } from './OpenSslErrorQueue';
import type { OpenSslHost, OpenSslResult } from './OpenSslHost';
import { loadCertificate, loadCertificates, loadRevocationLists } from './OpenSslKeys';
import { header, HELP_OPTION, option, optionHelp, parameters, parseCommandLine, PROVIDER_OPTIONS, section, type CommandLine, type OptionTable } from './OpenSslOptions';
import { trustStoreFrom, type TrustStore } from './OpenSslTrust';
import { pathParametersFrom, policiesText, VALIDATION_OPTIONS, VERIFICATION_NAMES } from './OpenSslVerificationOptions';

export const VERIFY_TABLE: OptionTable = {
  prog: 'verify',
  entries: [
    header('Usage: %s [options] [cert...]\n'),
    section('General'), HELP_OPTION, option('engine', 's', 'Use engine, possibly a hardware device'),
    option('verbose', '-', 'Print extra information about the operations being performed.'),
    option('nameopt', 's', 'Certificate subject/issuer name printing options'),
    section('Certificate chain'),
    option('trusted', '<', 'A file of trusted certificates'),
    option('CAfile', '<', 'A file of trusted certificates'),
    option('CApath', '/', 'A directory of files with trusted certificates'),
    option('CAstore', ':', 'URI to a store of trusted certificates'),
    option('no-CAfile', '-', 'Do not load the default trusted certificates file'),
    option('no-CApath', '-', 'Do not load trusted certificates from the default directory'),
    option('no-CAstore', '-', 'Do not load trusted certificates from the default certificates store'),
    option('untrusted', '<', 'A file of untrusted certificates'),
    option('CRLfile', '<', "File containing one or more CRL's (in PEM format) to load"),
    option('crl_download', '-', 'Try downloading CRL information for certificates via their CDP entries'),
    option('show_chain', '-', 'Display information about the certificate chain'),
    ...VALIDATION_OPTIONS,
    option('vfyopt', 's', 'Verification parameter in n:v form'),
    ...PROVIDER_OPTIONS,
    parameters, option('cert', '', 'Certificate(s) to verify (optional; stdin used otherwise)'),
  ],
};

const {
  NO_EXPLICIT_POLICY, CERT_HAS_EXPIRED, DEPTH_ZERO_SELF_SIGNED_CERT, INVALID_CA, INVALID_NON_CA, PATH_LENGTH_EXCEEDED, CRL_HAS_EXPIRED, CRL_NOT_YET_VALID,
  UNHANDLED_CRITICAL_EXTENSION, INVALID_PURPOSE, PATHLEN_INVALID_FOR_NON_CA, PATHLEN_WITHOUT_KU_KEY_CERT_SIGN, CA_BCONS_NOT_CRITICAL, CA_CERT_MISSING_KEY_USAGE,
  KU_KEY_CERT_SIGN_INVALID_FOR_NON_CA, ISSUER_NAME_EMPTY, SUBJECT_NAME_EMPTY, EMPTY_SUBJECT_SAN_NOT_CRITICAL, EMPTY_SUBJECT_ALT_NAME,
  SIGNATURE_ALGORITHM_INCONSISTENCY, AUTHORITY_KEY_IDENTIFIER_CRITICAL, SUBJECT_KEY_IDENTIFIER_CRITICAL, MISSING_AUTHORITY_KEY_IDENTIFIER,
  MISSING_SUBJECT_KEY_IDENTIFIER, EXTENSIONS_REQUIRE_VERSION_3,
} = VERIFY_ERROR;

const REPORTED_THEN_CONTINUED: ReadonlySet<VerifyErrorCode> = new Set<VerifyErrorCode>([
  NO_EXPLICIT_POLICY, CERT_HAS_EXPIRED, DEPTH_ZERO_SELF_SIGNED_CERT, INVALID_CA, INVALID_NON_CA, PATH_LENGTH_EXCEEDED, CRL_HAS_EXPIRED, CRL_NOT_YET_VALID,
  UNHANDLED_CRITICAL_EXTENSION, INVALID_PURPOSE, PATHLEN_INVALID_FOR_NON_CA, PATHLEN_WITHOUT_KU_KEY_CERT_SIGN, CA_BCONS_NOT_CRITICAL, CA_CERT_MISSING_KEY_USAGE,
  KU_KEY_CERT_SIGN_INVALID_FOR_NON_CA, ISSUER_NAME_EMPTY, SUBJECT_NAME_EMPTY, EMPTY_SUBJECT_SAN_NOT_CRITICAL, EMPTY_SUBJECT_ALT_NAME,
  SIGNATURE_ALGORITHM_INCONSISTENCY, AUTHORITY_KEY_IDENTIFIER_CRITICAL, SUBJECT_KEY_IDENTIFIER_CRITICAL, MISSING_AUTHORITY_KEY_IDENTIFIER,
  MISSING_SUBJECT_KEY_IDENTIFIER, EXTENSIONS_REQUIRE_VERSION_3,
]);

function trailingHelp(): string {
  return '\nRecognized certificate chain purposes:\n'
    + PURPOSES.map(({ name, title }) => `  ${name.padEnd(15)}  ${title}\n`).join('')
    + 'Recognized certificate policy names:\n'
    + VERIFICATION_NAMES.map((name) => `  ${name}\n`).join('');
}

class Verification extends CommandSession {
  private output = '';

  constructor(private readonly host: OpenSslHost, private readonly line: CommandLine) { super(); }

  run(): OpenSslResult {
    const settings: PathParameters = {
      ...this.obtained(pathParametersFrom(this.line, this.host.now())), ...(this.line.has('vfyopt') ? { distinguishedSigner: true } : {}),
    };
    const untrusted = this.line.values('untrusted').flatMap((path) => this.obtained(loadCertificates(this.host, path, 'untrusted certificates')));
    const trusted = this.line.values('trusted').flatMap((path) => this.obtained(loadCertificates(this.host, path, 'trusted certificates')));
    const lists = this.line.values('CRLfile').flatMap((path) => this.obtained(loadRevocationLists(this.host, path, 'other CRLs')));
    const style = nameStyleFrom(this.line.values('nameopt'));
    if (style === null) this.refuse();
    const separate = this.line.values('trusted').length > 0;
    if (separate && this.line.lastOf(['CAfile', 'CApath', 'CAstore']) !== undefined) this.refuse('verify: Cannot use -trusted with -CAfile, -CApath or -CAstore');
    const store = this.obtained(trustStoreFrom(this.host, this.line, separate));
    const sources: PathSources = { store: store.certificates, untrusted, lists, ...(separate ? { trusted } : {}), storedLists: this.storedLists(store) };
    const files = this.line.rest.length > 0 ? this.line.rest : [undefined];
    const verified = files.map((file) => this.verified(file, sources, settings, style));
    return { output: this.output, stderr: this.messages.join('\n'), exitCode: verified.includes(false) ? 2 : 0 };
  }

  private storedLists(store: TrustStore): (certificate: X509Certificate) => readonly CertificateRevocationList[] {
    if (!this.line.has('crl_download')) return () => store.lists;
    return (certificate) => {
      const { lists, messages } = listsFromDistributionPoints(this.host, certificate);
      this.say(...messages);
      return lists;
    };
  }

  private subjectText(certificate: X509Certificate, style: NamePrintingStyle): string {
    return printedName(factsOf(certificate).subjectNode, style);
  }

  private verified(file: string | undefined, sources: PathSources, settings: PathParameters, style: NamePrintingStyle): boolean {
    const name = file ?? 'stdin';
    const certificate = loadCertificate(this.host, file, 'certificate file');
    if (certificate.ok === false) {
      this.say(certificate.error);
      return false;
    }
    const refusal = verificationParameterRefusal(this.line.values('vfyopt'));
    if (refusal !== null) {
      this.say(refusal);
      return false;
    }
    const result = new PathValidation(certificate.value, sources, settings, this.reporter(style)).validate();
    if (!result.accepted || result.error !== VERIFY_ERROR.OK) {
      this.say(`error ${name}: verification failed`);
      if (!result.accepted) this.say(...this.signatureErrors(result));
      return false;
    }
    this.output += `${name}: OK\n`;
    if (this.line.has('show_chain')) {
      this.output += `Chain:\n${result.chain.map((member, depth) =>
        `depth=${depth}: ${this.subjectText(member, style)}${depth < result.untrustedCount ? ' (untrusted)' : ''}\n`).join('')}`;
    }
    return true;
  }

  private signatureErrors({ error, depth, chain, revocationList }: PathResult): string[] {
    const item = error === VERIFY_ERROR.CRL_SIGNATURE_FAILURE && revocationList !== null
      ? { signed: revocationList.list, content: tbsBytesOfCrl(revocationList.list), signer: revocationList.signer }
      : error === VERIFY_ERROR.CERT_SIGNATURE_FAILURE ? { signed: chain[depth], content: tbsPayload(chain[depth]), signer: chain[depth + 1] ?? chain[depth] } : null;
    if (item === null) return [];
    const { signature, signatureAlgorithm: algorithm } = item.signed;
    const errors = itemVerificationErrors({ key: item.signer.publicKey, content: item.content, algorithm, signature });
    return [printErrors(this.host, depth === 0 && this.line.has('vfyopt') ? errors.slice(-1) : errors)];
  }

  private reporter(style: NamePrintingStyle): PathCallback {
    return ({ kind, error, depth, certificate, revocationPath, policy }: PathEvent) => {
      if (kind !== 'failure') {
        if (kind === 'policy' && error === VERIFY_ERROR.OK) this.say(...policiesText(policy));
        return true;
      }
      if (certificate !== null) this.say(this.subjectText(certificate, style));
      this.say(`${revocationPath ? '[CRL path] ' : ''}error ${error} at ${depth} depth lookup: ${verifyErrorText(error)}`);
      if (error === NO_EXPLICIT_POLICY) this.say(...policiesText(policy));
      return REPORTED_THEN_CONTINUED.has(error);
    };
  }
}

export function runVerify(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(VERIFY_TABLE, argv, (path) => host.readErrno(path) === 'EISDIR');
  if (parsed.ok === false) {
    const help = parsed.result.exitCode === 0 && parsed.result.stderr === optionHelp(VERIFY_TABLE);
    return help ? { ...parsed.result, stderr: parsed.result.stderr + trailingHelp() } : parsed.result;
  }
  const { line } = parsed;
  return resultOf(() => new Verification(host, line).run());
}
