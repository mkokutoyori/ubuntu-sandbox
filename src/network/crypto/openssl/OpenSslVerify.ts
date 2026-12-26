import { CertificateVerifier, type CertificatePurpose } from '@/network/pki/CertificateVerifier';
import type { CertificateRevocationList } from '@/network/pki/CertificateRevocationList';
import { opensslDistinguishedName } from '@/network/pki/der/DistinguishedName';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { x509VerifyError } from '@/network/pki/x509VerifyErrors';
import { fail, type OpenSslHost, type OpenSslResult } from './OpenSslHost';
import { loaded, type Loaded } from './OpenSslIo';
import { loadCertificate, loadCertificates, loadRevocationLists } from './OpenSslKeys';
import { header, HELP_OPTION, option, optionHelp, parameters, parseCommandLine, PROVIDER_OPTIONS, section, type OptionTable } from './OpenSslOptions';
import { anchorsFrom } from './OpenSslTrust';

const VERIFY_TABLE: OptionTable = {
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
    section('Validation'),
    option('policy', 's', 'adds policy to the acceptable policy set'),
    option('purpose', 's', 'certificate chain purpose'),
    option('verify_name', 's', 'verification policy name'),
    option('verify_depth', 'n', 'chain depth limit'),
    option('auth_level', 'n', 'chain authentication security level'),
    option('attime', 'M', 'verification epoch time'),
    option('verify_hostname', 's', 'expected peer hostname'),
    option('verify_email', 's', 'expected peer email'),
    option('verify_ip', 's', 'expected peer IP address'),
    option('ignore_critical', '-', 'permit unhandled critical extensions'),
    option('issuer_checks', '-', '(deprecated)'),
    option('crl_check', '-', 'check leaf certificate revocation'),
    option('crl_check_all', '-', 'check full chain revocation'),
    option('policy_check', '-', 'perform rfc5280 policy checks'),
    option('explicit_policy', '-', 'set policy variable require-explicit-policy'),
    option('inhibit_any', '-', 'set policy variable inhibit-any-policy'),
    option('inhibit_map', '-', 'set policy variable inhibit-policy-mapping'),
    option('x509_strict', '-', 'disable certificate compatibility work-arounds'),
    option('extended_crl', '-', 'enable extended CRL features'),
    option('use_deltas', '-', 'use delta CRLs'),
    option('policy_print', '-', 'print policy processing diagnostics'),
    option('check_ss_sig', '-', 'check root CA self-signatures'),
    option('trusted_first', '-', 'search trust store first (default)'),
    option('suiteB_128_only', '-', 'Suite B 128-bit-only mode'),
    option('suiteB_128', '-', 'Suite B 128-bit mode allowing 192-bit algorithms'),
    option('suiteB_192', '-', 'Suite B 192-bit-only mode'),
    option('partial_chain', '-', 'accept chains anchored by intermediate trust-store CAs'),
    option('no_alt_chains', '-', '(deprecated)'),
    option('no_check_time', '-', 'ignore certificate validity time'),
    option('allow_proxy_certs', '-', 'allow the use of proxy certificates'),
    option('vfyopt', 's', 'Verification parameter in n:v form'),
    ...PROVIDER_OPTIONS,
    parameters, option('cert', '', 'Certificate(s) to verify (optional; stdin used otherwise)'),
  ],
};

const PURPOSE_NAMES: readonly (readonly [string, string])[] = [
  ['sslclient', 'SSL client'], ['sslserver', 'SSL server'], ['nssslserver', 'Netscape SSL server'], ['smimesign', 'S/MIME signing'],
  ['smimeencrypt', 'S/MIME encryption'], ['crlsign', 'CRL signing'], ['any', 'Any Purpose'], ['ocsphelper', 'OCSP helper'],
  ['timestampsign', 'Time Stamp signing'],
];

const POLICY_NAMES = ['default', 'pkcs7', 'smime_sign', 'ssl_client', 'ssl_server'];

const EVALUATED_PURPOSES: Readonly<Record<string, CertificatePurpose | undefined>> = {
  sslserver: 'serverAuth', nssslserver: 'serverAuth', sslclient: 'clientAuth', any: undefined,
};

const UNIMPLEMENTED = [
  'CAstore', 'crl_download', 'policy', 'verify_name', 'verify_email', 'policy_check', 'explicit_policy', 'inhibit_any',
  'inhibit_map', 'x509_strict', 'extended_crl', 'use_deltas', 'policy_print', 'suiteB_128_only', 'suiteB_128', 'suiteB_192', 'vfyopt', 'nameopt',
];

function trailingHelp(): string {
  return '\nRecognized certificate chain purposes:\n'
    + PURPOSE_NAMES.map(([short, long]) => `  ${short.padEnd(15)}  ${long}\n`).join('')
    + 'Recognized certificate policy names:\n'
    + POLICY_NAMES.map((name) => `  ${name}\n`).join('');
}

interface TrustSources { readonly anchors: readonly X509Certificate[]; readonly untrusted: readonly X509Certificate[]; readonly crls: readonly CertificateRevocationList[] }

function gather<T>(host: OpenSslHost, paths: readonly string[], load: (path: string) => Loaded<readonly T[]>): Loaded<readonly T[]> {
  const all: T[] = [];
  for (const path of paths) {
    const read = load(path);
    if (read.ok === false) return read;
    all.push(...read.value);
  }
  return loaded(all);
}

export function runVerify(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(VERIFY_TABLE, argv, (path) => host.readErrno(path) === 'EISDIR');
  if (parsed.ok === false) {
    const help = parsed.result.exitCode === 0 && parsed.result.stderr === optionHelp(VERIFY_TABLE);
    return help ? { ...parsed.result, stderr: parsed.result.stderr + trailingHelp() } : parsed.result;
  }
  const { line } = parsed;
  const unimplemented = line.lastOf(UNIMPLEMENTED);
  if (unimplemented !== undefined) return fail(`openssl: 'verify -${unimplemented}' is not implemented in this simulator`);
  const purposeName = line.value('purpose');
  if (purposeName !== undefined && !PURPOSE_NAMES.some(([short]) => short === purposeName)) return fail(`verify: Invalid purpose ${purposeName}`);
  if (purposeName !== undefined && !(purposeName in EVALUATED_PURPOSES)) {
    return fail(`openssl: 'verify -purpose ${purposeName}' is not implemented in this simulator`);
  }
  const untrusted = gather(host, line.values('untrusted'), (path) => loadCertificates(host, path, 'untrusted certificates'));
  if (untrusted.ok === false) return fail(untrusted.error);
  const trusted = gather(host, line.values('trusted'), (path) => loadCertificates(host, path, 'trusted certificates'));
  if (trusted.ok === false) return fail(trusted.error);
  const crls = gather(host, line.values('CRLfile'), (path) => loadRevocationLists(host, path, 'other CRLs'));
  if (crls.ok === false) return fail(crls.error);
  if (line.values('trusted').length > 0 && line.lastOf(['CAfile', 'CApath', 'CAstore']) !== undefined) {
    return fail('verify: Cannot use -trusted with -CAfile, -CApath or -CAstore');
  }
  const anchors = line.values('trusted').length > 0 ? loaded<readonly X509Certificate[]>([]) : anchorsFrom(host, line);
  if (anchors.ok === false) return fail(anchors.error);
  return verdicts(host, line.rest.length > 0 ? line.rest : [undefined], {
    anchors: [...anchors.value, ...trusted.value], untrusted: untrusted.value, crls: crls.value,
  }, {
    clock: line.has('no_check_time') ? null : line.value('attime') === undefined ? host.now() : Number(line.value('attime')) * 1000,
    purpose: purposeName === undefined ? undefined : EVALUATED_PURPOSES[purposeName],
    hostname: line.value('verify_hostname'), address: line.value('verify_ip'),
    revocation: line.has('crl_check_all') ? 'chain' : line.has('crl_check') ? 'leaf' : null,
    depth: line.value('verify_depth') === undefined ? undefined : Number(line.value('verify_depth')) + 1,
    level: line.value('auth_level') === undefined ? 0 : Number(line.value('auth_level')),
    partialChain: line.has('partial_chain'), showChain: line.has('show_chain'),
  });
}

interface VerifySettings {
  readonly clock: number | null;
  readonly purpose: CertificatePurpose | undefined;
  readonly hostname: string | undefined;
  readonly address: string | undefined;
  readonly revocation: 'leaf' | 'chain' | null;
  readonly depth: number | undefined;
  readonly level: number;
  readonly partialChain: boolean;
  readonly showChain: boolean;
}

const ADDRESS_MISMATCH = { n: 64, texte: 'IP address mismatch' };
const ISSUER_NOT_FOUND = { n: 2, texte: 'unable to get issuer certificate' };

function verdicts(host: OpenSslHost, files: readonly (string | undefined)[], trust: TrustSources, settings: VerifySettings): OpenSslResult {
  let output = '';
  const messages: string[] = [];
  let failures = 0;
  for (const file of files) {
    const name = file ?? 'stdin';
    const certificate = loadCertificate(host, file, 'certificate file');
    if (certificate.ok === false) {
      messages.push(certificate.error, 'Unable to load certificate file');
      failures++;
      continue;
    }
    const cert = certificate.value;
    const verifier = new CertificateVerifier({
      trustAnchors: trust.anchors, clock: () => settings.clock ?? cert.notBefore, crls: trust.crls,
      revocationCheck: settings.revocation === null ? 'none' : 'crl-strict', revocationScope: settings.revocation ?? 'chain',
      securityLevel: settings.level, partialChain: settings.partialChain,
      ...(settings.depth === undefined ? {} : { maxDepth: settings.depth }),
    });
    const expected = settings.hostname ?? settings.address;
    const diagnosis = verifier.diagnose(cert, expected, trust.untrusted, settings.purpose);
    if (diagnosis.reason === null) {
      output += `${name}: OK\n`;
      if (settings.showChain) {
        output += 'Chain:\n' + diagnosis.chain.map((member, depth) => {
          const anchored = trust.anchors.some((anchor) => anchor.subject === member.subject && anchor.signature === member.signature);
          return `depth=${depth}: ${opensslDistinguishedName(member.subject)}${anchored ? '' : ' (untrusted)'}\n`;
        }).join('');
      }
      continue;
    }
    failures++;
    const culprit = diagnosis.chain[diagnosis.depth] ?? cert;
    const isAddress = settings.hostname === undefined && settings.address !== undefined && diagnosis.reason === 'hostname-mismatch';
    const trustedTop = diagnosis.reason === 'unknown' && diagnosis.depth > 0 && trust.anchors.includes(culprit);
    const { n, texte } = isAddress ? ADDRESS_MISMATCH : trustedTop ? ISSUER_NOT_FOUND : x509VerifyError(diagnosis.reason, culprit, trust.crls, diagnosis.chain);
    messages.push(opensslDistinguishedName(culprit.subject), `error ${n} at ${diagnosis.depth} depth lookup: ${texte}`, `error ${name}: verification failed`);
  }
  return { output, stderr: messages.join('\n'), exitCode: failures > 0 ? 2 : 0 };
}
