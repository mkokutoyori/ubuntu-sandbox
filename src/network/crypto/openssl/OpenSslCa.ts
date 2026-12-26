import { attributeTypeNamed, opensslDistinguishedName, multilineDistinguishedName, splitDistinguishedName, renderDistinguishedName, type NameAttribute } from '@/network/pki/der/DistinguishedName';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { certificateText } from './OpenSslCertificateText';
import { openFailed, withErrors } from './OpenSslErrorQueue';
import type { OpenSslHost } from './OpenSslHost';
import { loaded, readInputText, refused, type Loaded } from './OpenSslIo';
import { configString, parseOpensslConfig, type ConfigFile } from './X509v3Config';

export type ExtensionCopy = 'none' | 'copy' | 'copyall';
type PolicyRule = readonly [attribute: string, demand: string];

export interface CaConfiguration {
  readonly file: string;
  readonly config: ConfigFile;
  readonly section: string;
  readonly copy: ExtensionCopy;
  readonly detailed: boolean;
  readonly uniqueSubject: boolean;
}

const lookupFailed = (host: OpenSslHost, section: string, name: string): string => withErrors(host, `variable lookup failed for ${section}::${name}`, [{
  code: 0x0700006c, library: 'configuration file routines', routine: 'NCONF_get_string', reason: 'no value',
  file: '../crypto/conf/conf_lib.c', line: 315, data: `group=${section} name=${name}`,
}]);
const isYes = (text: string | undefined, fallback: boolean): boolean => (text === undefined ? fallback : /^[yYtT1]/.test(text) || (!/^[nNfF0]/.test(text) && fallback));

export function loadCaConfiguration(host: OpenSslHost, file: string, requestedSection: string | undefined): Loaded<CaConfiguration> {
  const using = `Using configuration from ${file}`;
  const text = readInputText(host, file);
  if (text.ok === false) return refused(`${using}\n${text.error}`);
  const config = parseOpensslConfig(text.value);
  const section = requestedSection ?? configString(config, 'ca', 'default_ca');
  if (section === undefined) return refused(`${using}\n${lookupFailed(host, 'ca', 'default_ca')}`);
  const copy = configString(config, section, 'copy_extensions') ?? 'none';
  if (copy !== 'none' && copy !== 'copy' && copy !== 'copyall') return refused(`${using}\nInvalid extension copy option: "${copy}"`);
  return loaded({
    file, config, section, copy,
    detailed: configString(config, section, 'name_opt') !== undefined || configString(config, section, 'cert_opt') !== undefined,
    uniqueSubject: isYes(configString(config, section, 'unique_subject'), true),
  });
}

export const caSetting = (ca: CaConfiguration, name: string): string | undefined => configString(ca.config, ca.section, name);

export function requiredCaSetting(host: OpenSslHost, ca: CaConfiguration, name: string): Loaded<string> {
  const value = caSetting(ca, name);
  return value === undefined ? refused(lookupFailed(host, ca.section, name)) : loaded(value);
}

export function rotateCaFiles(host: OpenSslHost, ca: CaConfiguration, paths: readonly string[]): void {
  for (const path of paths) {
    const before = host.readFile(path);
    if (before !== null) host.writeFile(`${path}.old`, before);
    if (path !== caSetting(ca, 'database')) continue;
    const attributes = host.readFile(`${path}.attr`);
    if (attributes !== null) host.writeFile(`${path}.attr.old`, attributes);
    host.writeFile(`${path}.attr`, `unique_subject = ${ca.uniqueSubject ? 'yes' : 'no'}\n`);
  }
}

export function indexProblem(host: OpenSslHost, path: string): string | null {
  const errno = host.readErrno(path);
  return errno === null ? null
    : withErrors(host, '', openFailed(path, 'r', errno)) + `\nProblem with index file: ${path} (could not load/parse file)`;
}

export function subjectUnderPolicy(host: OpenSslHost, ca: CaConfiguration, requestedPolicy: string | undefined, request: string, issuer: string): Loaded<string> {
  const name = requestedPolicy ?? caSetting(ca, 'policy');
  if (name === undefined) return refused(lookupFailed(host, ca.section, 'policy'));
  const rules: readonly PolicyRule[] | undefined = ca.config.sections.get(name);
  if (rules === undefined) return refused(`unable to find 'section' for ${name}`);
  const asked = splitDistinguishedName(request);
  const own = splitDistinguishedName(issuer);
  const kept: NameAttribute[] = [];
  for (const [attribute, demand] of rules) {
    const type = attributeTypeNamed(attribute);
    if (type === undefined) return refused(`${attribute}:unknown object type in 'policy' configuration`);
    const given = asked.filter((entry) => entry.type === type);
    if (demand === 'supplied' && given.length === 0) return refused(`The ${attribute} field needed to be supplied and was missing`);
    if (demand === 'match') {
      if (given.length === 0) return refused(`The mandatory ${attribute} field was missing`);
      const expected = own.filter((entry) => entry.type === type);
      if (expected.length === 0) return refused(`The ${attribute} field does not exist in the CA certificate,\nthe 'policy' is misconfigured`);
      const stranger = given.find((entry) => !expected.some((mine) => mine.value === entry.value));
      if (stranger !== undefined) {
        return refused(`The ${attribute} field is different between\nCA certificate (${expected[expected.length - 1].value}) and the request (${stranger.value})`);
      }
    } else if (demand !== 'optional' && demand !== 'supplied') return refused(`${demand}:invalid type in 'policy' configuration`);
    kept.push(...given);
  }
  return loaded(isYes(configString(ca.config, 'ca', 'preserve'), false) ? request : renderDistinguishedName(kept));
}

export function certificateDetails(cert: X509Certificate): string[] {
  const lines = certificateText(cert);
  const serial = lines.findIndex((line) => line.startsWith('        Serial Number'));
  const validity = lines.indexOf('        Validity');
  const extensions = lines.indexOf('        X509v3 extensions:');
  const signature = lines.findIndex((line, at) => at > extensions && line.startsWith('    Signature Algorithm'));
  const afterSerial = lines.findIndex((line, at) => at > serial && line.startsWith('        Signature Algorithm'));
  return [
    'Certificate Details:',
    ...lines.slice(serial, afterSerial),
    ...lines.slice(validity, validity + 3),
    '        Subject:',
    ...multilineDistinguishedName(cert.subject, '            ').split('\n'),
    ...(extensions < 0 ? [] : lines.slice(extensions, signature)),
  ];
}

export const certificateWithText = (cert: X509Certificate, pem: string): string =>
  `${certificateText(cert, opensslDistinguishedName).join('\n')}\n${pem}`;
