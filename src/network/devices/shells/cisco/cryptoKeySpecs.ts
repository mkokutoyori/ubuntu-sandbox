import { simulationNowMs } from '@/network/core/SystemClock';

import type { CommandSpec } from '@/cli/CommandTable';
import type { OptionSpec } from '@/cli/OptionBag';
import { EC_KEY_SIZES, generateEcKey, withEcKey, type CryptoEcKey, type EcKeySize } from '../../router/pki/EcKeyPairs';
import { withRsaKeys, type KeyAlgorithm } from '../../router/pki/KeyFamilies';
import type { CryptoRsaKey, RsaKeyUsage } from '../../router/security/CiscoSecurityConfig';
import type { PemCipher } from '../../router/pki/TrustpointPem';
import type { ArgumentSpec } from '@/cli/ArgumentTypes';
import { RSA_MODULUS_DEFAUT, RSA_MODULUS_MAX, RSA_MODULUS_MIN } from './CiscoSecurityCommands';

export interface CryptoKeyHost {
  domainName(): string;
  hostname(): string;
  keys(): CryptoRsaKey[];
  setKeys(keys: CryptoRsaKey[]): void;
  ecKeys(): CryptoEcKey[];
  setEcKeys(keys: CryptoEcKey[]): void;
  nextRsaOrigin(label: string, isDefaultLabel: boolean): string;
  refreshSshAvailability(): void;
}

const MODES = ['config'] as const;

/**
 * Les options de `crypto key generate rsa`, en ORDRE LIBRE.
 *
 * C'est la premiere famille a passer par le sac d'options du socle, et
 * c'est elle qui l'a rendu necessaire : ses quatre mots-cles se tapent
 * dans n'importe quel ordre, ce qu'un chemin — qui est une SEQUENCE — ne
 * sait pas dire. `signature` et `encryption` sont les deux moities que
 * `usage-keys` produit ; IOS les accepte a cette place, et ce
 * simulateur les acceptait deja.
 */
const GENERATE_OPTIONS: readonly OptionSpec[] = [
  { keyword: 'general-keys', description: 'Generate a general purpose RSA key pair for signing and encryption' },
  { keyword: 'usage-keys', description: 'Generate separate RSA key pairs for signing and encryption' },
  { keyword: 'signature', description: 'Generate a general purpose RSA key pair for signing' },
  { keyword: 'encryption', description: 'Generate a general purpose RSA key pair for encryption' },
  { keyword: 'exportable', description: 'Allow the key to be exported' },
  {
    keyword: 'label',
    description: 'Provide a label',
    argument: { name: 'label', type: 'WORD', description: 'RSA key label' },
  },
  {
    keyword: 'modulus',
    description: 'Provide number of modulus bits on the command line',
    argument: {
      name: 'modulus', type: 'INT', range: [RSA_MODULUS_MIN, RSA_MODULUS_MAX],
      description: 'Size of the key modulus',
    },
  },
];

function generatedUsages(args: Readonly<Record<string, string | undefined>>): readonly RsaKeyUsage[] {
  if (args['usage-keys'] !== undefined) return ['signature', 'encryption'];
  if (args.signature !== undefined) return ['signature'];
  return [args.encryption === undefined ? 'general' : 'encryption'];
}

const EC_GENERATE_OPTIONS: readonly OptionSpec[] = [
  { keyword: 'exportable', description: 'Allow the key to be exported' },
  {
    keyword: 'label',
    description: 'Provide a label',
    argument: { name: 'label', type: 'WORD', description: 'EC key label' },
  },
];

export function cryptoKeySpecs(ctx: () => CryptoKeyHost): CommandSpec[] {
  return [
    {
      id: 'crypto-key-generate-rsa',
      path: ['crypto', 'key', 'generate', 'rsa'],
      description: 'Generate RSA key',
      modes: MODES, minPrivilege: 15,
      options: GENERATE_OPTIONS,
      run: (_session, args) => {
        const host = ctx();
        const domain = host.domainName();
        if (args.label === undefined && !domain) return '% Please define a domain-name first.';

        const modulus = args.modulus === undefined
          ? RSA_MODULUS_DEFAUT : Number(args.modulus);
        const label = args.label ?? `${host.hostname()}.${domain}`;
        const usages = generatedUsages(args);
        const origin = host.nextRsaOrigin(label, label === `${host.hostname()}.${domain}`);
        const exportable = args.exportable !== undefined;
        host.setKeys(withRsaKeys(host.keys(), usages.map((usage) => ({ label, modulus, usage, generatedAtMs: simulationNowMs(), exportable, origin }))));
        // Generer les cles est ce qui monte le serveur SSH sur IOS, donc
        // l'ecouteur doit suivre : la configuration et le service ne
        // peuvent pas se contredire.
        host.refreshSshAvailability();
        const elapsedSec = Math.max(1, Math.round(modulus / 1024));
        return [
          `The name for the keys will be: ${label}`,
          `% The key modulus size is ${modulus} bits`,
          ...usages.flatMap(() => [
            `% Generating ${modulus} bit RSA keys, keys will be ${exportable ? '' : 'non-'}exportable...`,
            `[OK] (elapsed time was ${elapsedSec} seconds)`,
          ]),
        ].join('\n');
      },
    },
    {
      id: 'crypto-key-zeroize-rsa',
      path: ['crypto', 'key', 'zeroize', 'rsa', {
        name: 'label', type: 'WORD', optional: true,
        description: 'Key pair label',
      }],
      description: 'Delete RSA host keys',
      modes: MODES, minPrivilege: 15,
      run: (_session, args) => {
        const host = ctx();
        // Le nom de la paire etait accepte et JETE : `crypto key zeroize
        // rsa MACLE` effacait TOUTES les cles, y compris celles que
        // l'operateur venait de nommer pour les garder.
        const vises = args.label === undefined
          ? host.keys()
          : host.keys().filter(key => key.label === args.label);
        if (vises.length === 0) {
          return '% No Signature RSA Keys found in configuration.';
        }
        const fqdn = args.label ?? `${host.hostname()}.${host.domainName()}`;
        host.setKeys(host.keys().filter(key => !vises.includes(key)));
        // Effacer les cles coupe reellement SSH — c'est le §F7.2 du
        // routeur, et la facon classique de s'enfermer dehors sur une
        // machine qu'on administre par SSH.
        host.refreshSshAvailability();
        return `% Keys to be removed are named ${fqdn}.`;
      },
    },
    {
      id: 'crypto-key-generate-ec',
      path: ['crypto', 'key', 'generate', 'ec', 'keysize', {
        name: 'size', type: 'ENUM', description: 'Size of the EC key',
        values: EC_KEY_SIZES.map((size) => ({ keyword: String(size), description: `${size} bits EC key size` })),
      }],
      description: 'Generate EC keys for ECDSA',
      modes: MODES, minPrivilege: 15,
      options: EC_GENERATE_OPTIONS,
      run: (_session, args) => {
        const host = ctx();
        const domain = host.domainName();
        if (args.label === undefined && !domain) return '% Please define a domain-name first.';
        const label = args.label ?? `${host.hostname()}.${domain}`;
        const size = Number(args.size) as EcKeySize;
        host.setEcKeys(withEcKey(host.ecKeys(), generateEcKey(label, size, args.exportable !== undefined, simulationNowMs())));
        return `The name for the keys will be: ${label}\n\n EC key pair created successfully`;
      },
    },
    {
      id: 'crypto-key-zeroize-ec',
      path: ['crypto', 'key', 'zeroize', 'ec', {
        name: 'label', type: 'WORD', optional: true,
        description: 'Key pair label',
      }],
      description: 'Remove EC keys',
      modes: MODES, minPrivilege: 15,
      run: (_session, args) => {
        const host = ctx();
        const doomed = host.ecKeys().filter((key) => args.label === undefined || key.label === args.label);
        if (doomed.length === 0) return '% No Signature EC Keys found in configuration.';
        host.setEcKeys(host.ecKeys().filter((key) => !doomed.includes(key)));
        return doomed.map((key) => `% Keys to be removed are named ${key.label}.`).join('\n');
      },
    },
  ];
}

export interface KeyTransferCommands {
  exportText(algorithm: KeyAlgorithm, label: string, cipher: PemCipher, phrase: string): string;
  exportFiles(algorithm: KeyAlgorithm, label: string, cipher: PemCipher, phrase: string, url: string): string;
  importFiles(algorithm: KeyAlgorithm, usage: string | undefined, label: string, exportable: boolean, phrase: string, url: string): string;
}

const URL: ArgumentSpec = { name: 'url', type: 'WORD', description: 'URL of the PEM files' };
const PHRASE: ArgumentSpec = { name: 'phrase', type: 'REST', literal: 'LINE', description: 'Passphrase used to protect the private key' };
const CIPHER: ArgumentSpec = {
  name: 'cipher', type: 'ENUM', description: 'Encryption of the exported private key',
  values: [
    { keyword: '3des', description: 'Encrypt the private key with Triple DES' },
    { keyword: 'des', description: 'Encrypt the private key with DES' },
  ],
};

const EXPORTABLE = 'exportable';

interface ImportForm { readonly from: 'terminal' | 'url'; readonly id: string; readonly path: CommandSpec['path']; readonly usage?: string }

const RSA_IMPORT_USAGES: readonly (string | undefined)[] = [undefined, 'usage-keys', 'signature', 'encryption', 'general-purpose'];

function importForms(algorithm: KeyAlgorithm, label: ArgumentSpec, exportable: boolean): ImportForm[] {
  const option = exportable ? [EXPORTABLE] : [];
  const suffix = exportable ? '-exportable' : '';
  const start = ['crypto', 'key', 'import', algorithm, label];
  if (algorithm === 'ec') {
    return [
      { from: 'terminal', id: `terminal${suffix}`, path: [...start, ...option, 'terminal', PHRASE] },
      { from: 'url', id: `url${suffix}`, path: [...start, ...option, 'url', URL, PHRASE] },
    ];
  }
  return RSA_IMPORT_USAGES.flatMap((usage): ImportForm[] => {
    const [words, tag] = usage === undefined ? [[], ''] : [[usage], `-${usage}`];
    return [
      { usage, from: 'terminal', id: `terminal${suffix}${tag}`, path: [...start, 'pem', ...words, 'terminal', ...option, PHRASE] },
      { usage, from: 'url', id: `url${suffix}${tag}`, path: [...start, 'pem', ...words, 'url', URL, ...option, PHRASE] },
    ];
  });
}

export function keyTransferSpecs(algorithm: KeyAlgorithm, host: () => KeyTransferCommands): CommandSpec[] {
  const base = { modes: MODES, minPrivilege: 15 } as const;
  const name = algorithm.toUpperCase();
  const label: ArgumentSpec = { name: 'label', type: 'WORD', description: `Name of the ${name} key pair` };
  const cipher = (args: Readonly<Record<string, string>>): PemCipher => args.cipher as PemCipher;
  const exports = ['crypto', 'key', 'export', algorithm, label, 'pem'];
  return [
    {
      ...base, id: `crypto-key-export-${algorithm}-terminal`, path: [...exports, 'terminal', CIPHER, PHRASE],
      description: `Export the ${name} key pair as PEM on the terminal`,
      run: (_session, args) => host().exportText(algorithm, args.label, cipher(args), args.phrase),
    },
    {
      ...base, id: `crypto-key-export-${algorithm}-url`, path: [...exports, 'url', URL, CIPHER, PHRASE],
      description: `Export the ${name} key pair to PEM files`,
      run: (_session, args) => host().exportFiles(algorithm, args.label, cipher(args), args.phrase, args.url),
    },
    ...[false, true].flatMap((exportable) => importForms(algorithm, label, exportable).map(({ from, id, path, usage }): CommandSpec => ({
      ...base, id: `crypto-key-import-${algorithm}-${id}`, path,
      description: from === 'terminal' ? `Paste the ${name} key pair on the terminal` : `Import the ${name} key pair from PEM files`,
      run: (_session, args) => (from === 'terminal'
        ? '% Pasting PEM text needs an interactive terminal session'
        : host().importFiles(algorithm, usage, args.label, exportable, args.phrase, args.url)),
    }))),
  ];
}
