import type { CommandSpec } from '../../CommandTable';
import { asaSpec, choice, rest, word } from './asaCommandSpec';
import { ASA_ENABLED_MODES } from './asaModes';

export type AsaTrustpointSetting = 'subject' | 'fqdn' | 'keypair' | 'password' | 'ipAddress' | 'revocation' | 'enrollment';

export interface AsaPkiHost {
  generateKey(algorithm: 'rsa' | 'ecdsa', text: string | undefined): string;
  zeroizeKey(algorithm: 'rsa' | 'ecdsa', text: string | undefined): string;
  showKeys(algorithm: 'rsa' | 'ecdsa'): string;
  trustpoint(name: string, present: boolean): string;
  setting(which: AsaTrustpointSetting, text: string | undefined): string;
  serialNumber(on: boolean): string;
  authenticate(name: string, text: string | undefined): string;
  enroll(name: string): string;
  requestCrl(name: string): string;
  exportIdentity(name: string): string;
  showCertificates(name: string | undefined): string;
  showTrustpoints(name: string | undefined): string;
  showCrls(name: string | undefined): string;
  clearCrls(name: string | undefined): string;
}

const MODE = ['config-ca-trustpoint'];
const TRUSTPOINT = word('trustpoint', 'Trustpoint name');
const OPTIONAL = word('trustpoint', 'Trustpoint name', true);
const ALGORITHMS = [['rsa', 'RSA keys'], ['ecdsa', 'ECDSA keys']] as const;

export function asaPkiFamily(host: () => AsaPkiHost): CommandSpec[] {
  const setting = (path: readonly string[], which: AsaTrustpointSetting, description: string, place = rest('text', description)): CommandSpec =>
    asaSpec(`trustpoint-${path.join('-')}`, [...path, place], description, MODE, ({ text }) => host().setting(which, text), () => host().setting(which, undefined));
  const enrollment = (path: readonly string[], description: string, prefix: string): CommandSpec =>
    asaSpec(`trustpoint-enrollment-${path.join('-')}`, ['enrollment', ...path, ...(prefix === '' ? [] : [word('url', 'CA server enrollment URL')])], description, MODE,
      ({ url }) => host().setting('enrollment', prefix === '' ? path[0] : `url ${url}`), () => host().setting('enrollment', undefined));
  return [
    ...ALGORITHMS.flatMap(([algorithm, description]) => [
      asaSpec(`crypto-key-generate-${algorithm}`, ['crypto', 'key', 'generate', algorithm, rest('text', 'label, modulus or elliptic-curve, noconfirm', [], true)], `Generate ${description}`, ['config'], ({ text }) => host().generateKey(algorithm, text)),
      asaSpec(`crypto-key-zeroize-${algorithm}`, ['crypto', 'key', 'zeroize', algorithm, rest('text', 'label, default, noconfirm', [], true)], `Remove ${description}`, ['config'], ({ text }) => host().zeroizeKey(algorithm, text)),
      asaSpec(`show-crypto-key-${algorithm}`, ['show', 'crypto', 'key', 'mypubkey', algorithm], `Display the ${description}`, ASA_ENABLED_MODES, () => host().showKeys(algorithm)),
    ]),
    { ...asaSpec('crypto-ca-trustpoint', ['crypto', 'ca', 'trustpoint', TRUSTPOINT, { ...choice([['noconfirm', 'Suppress all prompts']], 'noconfirm'), optional: true }], 'Configure a certification authority', ['config'],
      ({ trustpoint }) => host().trustpoint(trustpoint ?? '', true), ({ trustpoint }) => host().trustpoint(trustpoint ?? '', false)), undoOmitsArguments: false } as CommandSpec,
    enrollment(['terminal'], 'Cut and paste enrollment', ''), enrollment(['self'], 'Generate a self-signed certificate', ''),
    enrollment(['url'], 'SCEP enrollment URL', 'url'), enrollment(['protocol', 'scep', 'url'], 'SCEP enrollment URL', 'url'),
    setting(['subject-name'], 'subject', 'Subject name of the certificate'),
    setting(['fqdn'], 'fqdn', 'Fully qualified domain name to include, or none', word('text', 'Fully qualified domain name to include, or none')),
    setting(['keypair'], 'keypair', 'Key pair to certify', word('text', 'Label of the key pair')),
    setting(['password'], 'password', 'Challenge phrase registered with the CA', word('text', 'Challenge phrase')),
    setting(['ip-address'], 'ipAddress', 'IP address to include', word('text', 'IP address, or none')),
    setting(['revocation-check'], 'revocation', 'Revocation checking methods: crl, ocsp, none'),
    asaSpec('trustpoint-serial-number', ['serial-number'], 'Include the serial number of the device', MODE, () => host().serialNumber(true), () => host().serialNumber(false)),
    asaSpec('crypto-ca-authenticate', ['crypto', 'ca', 'authenticate', TRUSTPOINT, rest('text', 'fingerprint, nointeractive', [], true)], 'Get the certificate of the CA', ['config'], ({ trustpoint, text }) => host().authenticate(trustpoint ?? '', text)),
    asaSpec('crypto-ca-enroll', ['crypto', 'ca', 'enroll', TRUSTPOINT, { ...choice([['noconfirm', 'Suppress all prompts']], 'noconfirm'), optional: true }], 'Request a certificate from a CA', ['config'], ({ trustpoint }) => host().enroll(trustpoint ?? '')),
    asaSpec('crypto-ca-crl-request', ['crypto', 'ca', 'crl', 'request', TRUSTPOINT], 'Request a revocation list', ['config'], ({ trustpoint }) => host().requestCrl(trustpoint ?? '')),
    asaSpec('crypto-ca-export', ['crypto', 'ca', 'export', TRUSTPOINT, 'identity-certificate'], 'Export the identity certificate in PEM format', ['config'], ({ trustpoint }) => host().exportIdentity(trustpoint ?? '')),
    asaSpec('show-crypto-ca-certificates', ['show', 'crypto', 'ca', 'certificates', OPTIONAL], 'Display the certificates', ASA_ENABLED_MODES, ({ trustpoint }) => host().showCertificates(trustpoint)),
    asaSpec('show-crypto-ca-trustpoints', ['show', 'crypto', 'ca', 'trustpoints', OPTIONAL], 'Display the trustpoints', ASA_ENABLED_MODES, ({ trustpoint }) => host().showTrustpoints(trustpoint)),
    asaSpec('show-crypto-ca-crl', ['show', 'crypto', 'ca', 'crl'], 'Display the cached revocation lists', ASA_ENABLED_MODES, () => host().showCrls(undefined)),
    asaSpec('show-crypto-ca-crl-trustpoint', ['show', 'crypto', 'ca', 'crl', 'trustpoint', TRUSTPOINT], 'Display the revocation list of a trustpoint', ASA_ENABLED_MODES, ({ trustpoint }) => host().showCrls(trustpoint)),
    asaSpec('clear-crypto-ca-crls', ['clear', 'crypto', 'ca', 'crls'], 'Empty the revocation list cache', ASA_ENABLED_MODES, () => host().clearCrls(undefined)),
    asaSpec('clear-crypto-ca-crls-trustpoint', ['clear', 'crypto', 'ca', 'crls', 'trustpoint', TRUSTPOINT], 'Forget the revocation list of a trustpoint', ASA_ENABLED_MODES, ({ trustpoint }) => host().clearCrls(trustpoint)),
  ];
}
