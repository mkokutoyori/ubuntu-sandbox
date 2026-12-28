import { IPAddress, IPv6Address } from '@/network/core/types';
import { objectByText, objectLongName } from '@/network/pki/der/objectIdentifiers';
import type { PathParameters } from '@/network/pki/validation/PathValidation';
import type { PolicyNode, PolicyOutcome } from '@/network/pki/validation/policyTree';
import { PURPOSES, type PurposeName, type TrustSetting } from '@/network/pki/validation/purposes';
import { policyQualifiersText } from './ExtensionText';
import { loaded, refused, type Loaded } from './OpenSslIo';
import { option, section, type CommandLine, type OptionEntry } from './OpenSslOptions';

export const VALIDATION_OPTIONS: readonly OptionEntry[] = [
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
];

interface NamedSettings { readonly name: string; readonly purpose?: PurposeName; readonly trust?: TrustSetting }

const NAMED_SETTINGS: readonly NamedSettings[] = [
  { name: 'default' }, { name: 'pkcs7', purpose: 'smimesign', trust: 'email' }, { name: 'smime_sign', purpose: 'smimesign', trust: 'email' },
  { name: 'ssl_client', purpose: 'sslclient', trust: 'sslClient' }, { name: 'ssl_server', purpose: 'sslserver', trust: 'sslServer' },
];

export const VERIFICATION_NAMES: readonly string[] = NAMED_SETTINGS.map(({ name }) => name);

const isAddress = (text: string): boolean => IPAddress.tryParse(text) !== null || IPv6Address.tryParse(text) !== null;

function policyNodeText({ policy, critical, qualifiers }: PolicyNode): string {
  return `  Policy: ${objectLongName(policy)}\n    ${critical ? 'Critical' : 'Non Critical'}\n${qualifiers === null ? '    No Qualifiers' : policyQualifiersText(qualifiers, '    ')}`;
}

export function policiesText(policy: PolicyOutcome | null): string[] {
  const listed = (title: string, nodes: readonly PolicyNode[] | null | undefined): string[] =>
    nodes === null || nodes === undefined ? [`${title} Policies: <empty>`] : [`${title} Policies:`, ...nodes.map(policyNodeText)];
  return [`Require explicit Policy: ${policy?.explicit === true ? 'True' : 'False'}`, ...listed('Authority', policy?.authority), ...listed('User', policy?.user)];
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

const FLAG_OPTIONS: Readonly<Record<string, Partial<PathParameters>>> = {
  ignore_critical: { ignoreCritical: true }, crl_check_all: { revocation: 'chain' }, policy_check: { policyCheck: true }, explicit_policy: { explicitPolicy: true },
  inhibit_any: { inhibitAny: true }, inhibit_map: { inhibitMapping: true }, x509_strict: { strict: true }, extended_crl: { extendedCrl: true },
  use_deltas: { deltas: true }, policy_print: { notifyPolicy: true }, check_ss_sig: { checkSelfSignature: true }, partial_chain: { partialChain: true },
  allow_proxy_certs: { proxyCertificates: true },
};

const SUITE_B_LEVELS = { suiteB_128_only: '128only', suiteB_128: '128', suiteB_192: '192' } as const;

function widestSuiteB(current: PathParameters['suiteB'], added: NonNullable<PathParameters['suiteB']>): PathParameters['suiteB'] {
  return current === undefined || current === added ? added : '128';
}

export function pathParametersFrom(line: CommandLine, now: number): Loaded<PathParameters> {
  const settings: Mutable<PathParameters> = { now };
  const policies: string[] = [];
  for (const [name, value] of line.inOrder()) {
    Object.assign(settings, FLAG_OPTIONS[name]);
    if (name in SUITE_B_LEVELS) settings.suiteB = widestSuiteB(settings.suiteB, SUITE_B_LEVELS[name as keyof typeof SUITE_B_LEVELS]);
    switch (name) {
      case 'policy': {
        const policy = objectByText(value);
        if (policy === undefined) return refused(`${line.prog}: Invalid Policy ${value}`);
        policies.push(policy.oid);
        break;
      }
      case 'purpose': {
        const purpose = PURPOSES.find((candidate) => candidate.name === value);
        if (purpose === undefined) return refused(`${line.prog}: Invalid purpose ${value}`);
        settings.purpose = purpose.name as PurposeName;
        break;
      }
      case 'verify_name': {
        const named = NAMED_SETTINGS.find((candidate) => candidate.name === value);
        if (named === undefined) return refused(`${line.prog}: Invalid verify name ${value}`);
        if (named.purpose !== undefined) settings.purpose = named.purpose;
        if (named.trust !== undefined) settings.trust = named.trust;
        break;
      }
      case 'verify_depth': if (Number(value) >= 0) settings.depth = Number(value); break;
      case 'auth_level': if (Number(value) >= 0) settings.securityLevel = Number(value); break;
      case 'attime': settings.now = Number(value) * 1000; break;
      case 'no_check_time': if (line.value('attime') === undefined) settings.now = null; break;
      case 'verify_hostname': settings.host = value; break;
      case 'verify_email': settings.mailbox = value; break;
      case 'verify_ip':
        if (!isAddress(value)) return refused('');
        settings.address = value;
        break;
      case 'crl_check': settings.revocation ??= 'leaf'; break;
      default: break;
    }
  }
  return loaded({ ...settings, policies });
}
