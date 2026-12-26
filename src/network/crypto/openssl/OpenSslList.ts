import { registeredObjects } from '@/network/pki/der/objectIdentifiers';
import {
  DECODERS, ENCODERS, KEY_MANAGERS, NAMED_CIPHERS, NAMED_DIGESTS, PROVIDED, type ProviderName,
} from './algorithmLists';
import { CIPHER_COMMANDS, commandColumns, DIGEST_COMMANDS, isAvailableCipherCommand, isAvailableDigestCommand, STANDARD_COMMANDS } from './OpenSslHelp';
import { fail, type OpenSslResult } from './OpenSslHost';
import { parseCommandLine, type CommandLine, type OptionTable } from './OpenSslOptions';
import { OPENSSL_VERSION } from './opensslVersion';
import { LIST_OPTIONS } from './UtilityOptionTables';

const PROVIDER_TITLES: Readonly<Record<ProviderName, string>> = {
  base: 'OpenSSL Base Provider', default: 'OpenSSL Default Provider', legacy: 'OpenSSL Legacy Provider', null: 'OpenSSL Null Provider',
};
const DISABLED_FEATURES = ['IDEA', 'MD2', 'MDC2', 'RC5', 'SCTP', 'SSL3', 'ZLIB'];
const PUBLIC_KEY_METHODS: readonly (readonly [string, 'External' | 'Builtin'])[] = [
  ['rsaEncryption', 'External'], ['dhKeyAgreement', 'Builtin'], ['dsaEncryption', 'External'], ['id-ecPublicKey', 'Builtin'], ['rsassaPss', 'External'],
  ['X9.42 DH', 'Builtin'], ['X25519', 'Builtin'], ['X448', 'Builtin'], ['ED25519', 'Builtin'], ['ED448', 'Builtin'],
];
const PUBLIC_KEY_ALGORITHMS: readonly (readonly [string, string, string?])[] = [
  ['OpenSSL RSA method', 'rsaEncryption', 'RSA'], ['rsa', 'rsaEncryption'], ['OpenSSL PKCS#3 DH method', 'dhKeyAgreement', 'DH'],
  ['dsaWithSHA', 'dsaEncryption'], ['dsaEncryption-old', 'dsaEncryption'], ['dsaWithSHA1-old', 'dsaEncryption'], ['dsaWithSHA1', 'dsaEncryption'],
  ['OpenSSL DSA method', 'dsaEncryption', 'DSA'], ['OpenSSL EC algorithm', 'id-ecPublicKey', 'EC'], ['OpenSSL RSA-PSS method', 'rsassaPss', 'RSA-PSS'],
  ['OpenSSL X9.42 DH method', 'X9.42 DH', 'X9.42 DH'], ['OpenSSL X25519 algorithm', 'X25519', 'X25519'], ['OpenSSL X448 algorithm', 'X448', 'X448'],
  ['OpenSSL ED25519 algorithm', 'ED25519', 'ED25519'], ['OpenSSL ED448 algorithm', 'ED448', 'ED448'], ['sm2', 'id-ecPublicKey'],
];

export type OptionTables = (command: string) => OptionTable | null | undefined;

class AlgorithmListing {
  private readonly providers: readonly ProviderName[];

  constructor(private readonly line: CommandLine) {
    const loaded = line.values('provider') as ProviderName[];
    this.providers = loaded.length === 0 ? ['default'] : [...new Set(loaded)];
  }

  private selected(entries: readonly string[]): readonly string[] {
    const name = this.line.value('select')?.toLowerCase();
    return name === undefined ? entries
      : entries.filter((entry) => entry.replace(/^\{ | \}$/g, '').split(', ').some((candidate) => candidate.toLowerCase() === name));
  }

  provided(category: string): string {
    return this.providers.flatMap((provider) => this.selected(PROVIDED[category][provider] ?? []).map((entry) => `  ${entry} @ ${provider}\n`)).join('');
  }

  coders(table: typeof ENCODERS): string {
    return this.providers.filter((provider) => provider === 'default' || provider === 'base').flatMap((provider) => table.flatMap(([names, shapes]) =>
      (this.selected([names]).length === 0 ? [] : shapes.map((shape) => `  ${names} @ ${provider} (provider=${provider},${shape})\n`)))).join('');
  }

  keyManagers(): string {
    if (!this.providers.includes('default')) return '';
    return KEY_MANAGERS.map((entry) => entry.split('|')).filter(([, names]) => this.selected([names]).length > 0)
      .map(([title, names]) => `  Name: ${title}\n    Type: Provider Algorithm\n    IDs: ${names} @ default\n`).join('');
  }

  details(): string {
    return this.providers.length === 0 ? '' : `Providers:\n${[...this.providers].sort().map((provider) =>
      `  ${provider}\n    name: ${PROVIDER_TITLES[provider]}\n    version: ${OPENSSL_VERSION}\n    status: active\n`).join('')}`;
  }
}

function objectListing(): string {
  let room = 0;
  return registeredObjects().map(({ oid, shortName, longName }) => {
    if (oid === '') return `# None-OID object: ${shortName}, ${longName}\n`;
    const shown = oid.length === room ? oid.slice(0, -1) : oid;
    if (oid.length > room) room = oid.length + 1;
    return `${shortName} = ${shortName === longName ? '' : `${longName}, `}${shown}\n`;
  }).join('');
}

function publicKeyAlgorithms(listing: AlgorithmListing): string {
  const builtin = PUBLIC_KEY_ALGORITHMS.map(([name, target, label]) => (label === undefined
    ? ` Name: ${name}\n\tAlias for: ${target}\n` : ` Name: ${name}\n\tType: Builtin Algorithm\n\tOID: ${target}\n\tPEM string: ${label}\n`)).join('');
  return `Legacy:\n${builtin}Provided:\n Key Managers:\n${listing.keyManagers()}`;
}

function publicKeyMethods(listing: AlgorithmListing): string {
  const builtin = PUBLIC_KEY_METHODS.map(([name, kind]) => ` ${name}\n\tType: ${kind} Algorithm\n`).join('');
  return `Legacy:\n${builtin}Provided:\n Encryption:\n${listing.provided('asymcipher-algorithms')} Key Exchange:\n${listing.provided('key-exchange-algorithms')}`
    + ` Signatures:\n${listing.provided('signature-algorithms')} Key encapsulation:\n${listing.provided('kem-algorithms')}`;
}

function randomInstances(): string {
  return ['primary', 'public', 'private'].map((role) => `${role}:\n  CTR-DRBG @ default\n  state = ready\n  cipher: 'AES-256-CTR'\n`).join('');
}

const named = (names: readonly string[]): string => `Legacy:\n${names.map((name) => `  ${name}\n`).join('')}Provided:\n`;

function optionLetters(table: OptionTable): string {
  let text = '';
  for (const entry of table.entries) {
    if (entry.kind === 'parameters') break;
    if (entry.kind === 'option' && entry.name !== '') text += `${entry.name} ${entry.valtype === '' ? '-' : entry.valtype}\n`;
  }
  return `${text}- -\n`;
}

export function runList(argv: readonly string[], tables: OptionTables): OpenSslResult {
  const parsed = parseCommandLine(LIST_OPTIONS, argv);
  if (parsed.ok === false) return parsed.result;
  const { line } = parsed;
  let output = '';
  const errors: string[] = [];
  for (const command of line.values('options')) {
    const table = tables(command);
    if (table === undefined) errors.push(`Invalid command '${command}'; type "help" for a list.`);
    else if (table !== null) output += optionLetters(table);
  }
  if (line.rest.length > 0) return { ...line.usageError(), output };
  if (line.has('verbose')) return fail('openssl: list: -verbose is not implemented in this simulator');
  const listing = new AlgorithmListing(line);
  const selection = line.value('select')?.toLowerCase();
  const commands = (names: readonly string[]): string => (line.has('1') ? names.map((name) => `${name}\n`).join('') : `${commandColumns(names)}\n\n`);
  const views: readonly (readonly [readonly string[], () => string])[] = [
    [['commands', 'standard-commands'], () => commands(STANDARD_COMMANDS)],
    [['random-instances'], randomInstances],
    [['random-generators'], () => `Provided RNGs and seed sources:\n${listing.provided('random-generators')}`],
    [['digest-commands'], () => commands(DIGEST_COMMANDS.filter(isAvailableDigestCommand))],
    [['digest-algorithms'], () => `${named(NAMED_DIGESTS)}${listing.provided('digest-algorithms')}`],
    [['kdf-algorithms'], () => `Provided KDFs and PDFs:\n${listing.provided('kdf-algorithms')}`],
    [['mac-algorithms'], () => `Provided MACs:\n${listing.provided('mac-algorithms')}`],
    [['cipher-commands'], () => commands(CIPHER_COMMANDS.filter(isAvailableCipherCommand))],
    [['cipher-algorithms'], () => `${named(NAMED_CIPHERS.filter((name) => selection === undefined || name.toLowerCase() === selection))}${listing.provided('cipher-algorithms')}`],
    [['encoders'], () => `Provided ENCODERs:\n${listing.coders(ENCODERS)}`],
    [['decoders'], () => `Provided DECODERs:\n${listing.coders(DECODERS)}`],
    [['key-managers'], () => listing.keyManagers()],
    [['signature-algorithms'], () => listing.provided('signature-algorithms')],
    [['asymcipher-algorithms'], () => listing.provided('asymcipher-algorithms')],
    [['key-exchange-algorithms'], () => listing.provided('key-exchange-algorithms')],
    [['kem-algorithms'], () => listing.provided('kem-algorithms')],
    [['public-key-algorithms'], () => publicKeyAlgorithms(listing)],
    [['public-key-methods'], () => publicKeyMethods(listing)],
    [['store-loaders'], () => `Provided STORE LOADERs:\n${listing.provided('store-loaders')}`],
    [['providers'], () => listing.details()],
    [['engines'], () => 'Engines:\ndynamic\n'],
    [['disabled'], () => `Disabled algorithms:\n${DISABLED_FEATURES.map((feature) => `${feature}\n`).join('')}`],
    [['objects'], objectListing],
  ];
  output += views.filter(([names]) => names.some((name) => line.has(name))).map(([, view]) => view()).join('');
  return line.inOrder().length === 0 ? line.usageError() : { output, stderr: errors.join('\n'), exitCode: 0 };
}
