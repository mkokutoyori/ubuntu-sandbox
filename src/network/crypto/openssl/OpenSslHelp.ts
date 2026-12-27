import { padToWidth } from '@/network/devices/shells/cli/TextTable';
export const STANDARD_COMMANDS: readonly string[] = [
  'asn1parse', 'ca', 'ciphers', 'cmp', 'cms', 'crl',
  'crl2pkcs7', 'dgst', 'dhparam', 'dsa', 'dsaparam', 'ec',
  'ecparam', 'enc', 'engine', 'errstr', 'fipsinstall', 'gendsa',
  'genpkey', 'genrsa', 'help', 'info', 'kdf', 'list',
  'mac', 'nseq', 'ocsp', 'passwd', 'pkcs12', 'pkcs7',
  'pkcs8', 'pkey', 'pkeyparam', 'pkeyutl', 'prime', 'rand',
  'rehash', 'req', 'rsa', 'rsautl', 's_client', 's_server',
  's_time', 'sess_id', 'smime', 'speed', 'spkac', 'srp',
  'storeutl', 'ts', 'verify', 'version', 'x509',
];

export const DIGEST_COMMANDS: readonly string[] = [
  'blake2b512', 'blake2s256', 'md4', 'md5', 'rmd160', 'sha1',
  'sha224', 'sha256', 'sha3-224', 'sha3-256', 'sha3-384', 'sha3-512',
  'sha384', 'sha512', 'sha512-224', 'sha512-256', 'shake128', 'shake256',
  'sm3',
];

export const CIPHER_COMMANDS: readonly string[] = [
  'aes-128-cbc', 'aes-128-ecb', 'aes-192-cbc', 'aes-192-ecb', 'aes-256-cbc', 'aes-256-ecb',
  'aria-128-cbc', 'aria-128-cfb', 'aria-128-cfb1', 'aria-128-cfb8', 'aria-128-ctr', 'aria-128-ecb',
  'aria-128-ofb', 'aria-192-cbc', 'aria-192-cfb', 'aria-192-cfb1', 'aria-192-cfb8', 'aria-192-ctr',
  'aria-192-ecb', 'aria-192-ofb', 'aria-256-cbc', 'aria-256-cfb', 'aria-256-cfb1', 'aria-256-cfb8',
  'aria-256-ctr', 'aria-256-ecb', 'aria-256-ofb', 'base64', 'bf', 'bf-cbc',
  'bf-cfb', 'bf-ecb', 'bf-ofb', 'camellia-128-cbc', 'camellia-128-ecb', 'camellia-192-cbc',
  'camellia-192-ecb', 'camellia-256-cbc', 'camellia-256-ecb', 'cast', 'cast-cbc', 'cast5-cbc',
  'cast5-cfb', 'cast5-ecb', 'cast5-ofb', 'des', 'des-cbc', 'des-cfb',
  'des-ecb', 'des-ede', 'des-ede-cbc', 'des-ede-cfb', 'des-ede-ofb', 'des-ede3',
  'des-ede3-cbc', 'des-ede3-cfb', 'des-ede3-ofb', 'des-ofb', 'des3', 'desx',
  'rc2', 'rc2-40-cbc', 'rc2-64-cbc', 'rc2-cbc', 'rc2-cfb', 'rc2-ecb',
  'rc2-ofb', 'rc4', 'rc4-40', 'seed', 'seed-cbc', 'seed-cfb',
  'seed-ecb', 'seed-ofb', 'sm4-cbc', 'sm4-cfb', 'sm4-ctr', 'sm4-ecb',
  'sm4-ofb',
];

const COLUMNS = 4;
const COLUMN_WIDTH = 18;

const LEGACY_DIGEST_COMMANDS: ReadonlySet<string> = new Set(['md4', 'rmd160']);
const LEGACY_CIPHER_COMMAND = /^(bf|cast|des$|des-(cbc|cfb|ecb|ofb)$|desx|rc2|rc4|seed|base64$)/;

export const isAvailableDigestCommand = (name: string): boolean => !LEGACY_DIGEST_COMMANDS.has(name);
export const isAvailableCipherCommand = (name: string): boolean => !LEGACY_CIPHER_COMMAND.test(name);

export const commandColumns = (names: readonly string[]): string => columns(names).join('\n');

function columns(names: readonly string[]): string[] {
  const rows: string[] = [];
  for (let i = 0; i < names.length; i += COLUMNS) {
    rows.push(names.slice(i, i + COLUMNS).map((name) => padToWidth(name, COLUMN_WIDTH)).join(''));
  }
  return rows;
}

export function opensslHelpLines(): string[] {
  return [
    'help:',
    '',
    'Standard commands',
    ...columns(STANDARD_COMMANDS),
    '',
    "Message Digest commands (see the `dgst' command for more details)",
    ...columns(DIGEST_COMMANDS),
    '',
    "Cipher commands (see the `enc' command for more details)",
    ...columns(CIPHER_COMMANDS),
    '',
  ];
}
