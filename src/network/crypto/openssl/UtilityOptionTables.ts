import {
  HELP_OPTION, header, more, option, parameters, PROVIDER_OPTIONS, RANDOM_OPTIONS, section, type OptionTable,
} from './OpenSslOptions';

export const VERSION_OPTIONS: OptionTable = {
  prog: 'version',
  entries: [
    section('General'), HELP_OPTION,
    section('Output'), option('a', '-', 'Show all data'), option('b', '-', 'Show build date'), option('d', '-', 'Show configuration directory'),
    option('e', '-', 'Show engines directory'), option('m', '-', 'Show modules directory'), option('f', '-', 'Show compiler flags used'),
    option('o', '-', 'Show some internal datatype options'), option('p', '-', 'Show target build platform'),
    option('r', '-', 'Show random seeding options'), option('v', '-', 'Show library version'), option('c', '-', 'Show CPU settings info'),
  ],
};

export const INFO_OPTIONS: OptionTable = {
  prog: 'info',
  entries: [
    section('General'), HELP_OPTION,
    section('Output'), option('configdir', '-', 'Default configuration file directory'), option('enginesdir', '-', 'Default engine module directory'),
    option('modulesdir', '-', 'Default module directory (other than engine modules)'), option('dsoext', '-', 'Configured extension for modules'),
    option('dirnamesep', '-', 'Directory-filename separator'), option('listsep', '-', 'List separator character'),
    option('seeds', '-', 'Seed sources'), option('cpusettings', '-', 'CPU settings info'),
  ],
};

export const PASSWD_OPTIONS: OptionTable = {
  prog: 'passwd',
  entries: [
    header('Usage: %s [options] [password]\n'),
    section('General'), HELP_OPTION,
    section('Input'), option('in', '<', 'Read passwords from file'), option('noverify', '-', 'Never verify when reading password from terminal'),
    option('stdin', '-', 'Read passwords from stdin'),
    section('Output'), option('quiet', '-', 'No warnings'), option('table', '-', 'Format output as table'),
    option('reverse', '-', 'Switch table columns'),
    section('Cryptographic'), option('salt', 's', 'Use provided salt'), option('6', '-', 'SHA512-based password algorithm'),
    option('5', '-', 'SHA256-based password algorithm'), option('apr1', '-', 'MD5-based password algorithm, Apache variant'),
    option('1', '-', 'MD5-based password algorithm'), option('aixmd5', '-', 'AIX MD5-based password algorithm'), ...RANDOM_OPTIONS,
    ...PROVIDER_OPTIONS, parameters, option('password', '', 'Password text to digest (optional)'),
  ],
};

export const PRIME_OPTIONS: OptionTable = {
  prog: 'prime',
  entries: [
    header('Usage: %s [options] [number...]\n'),
    section('General'), HELP_OPTION, option('bits', 'p', 'Size of number in bits'), option('checks', 'p', 'Number of checks'),
    section('Output'), option('hex', '-', 'Hex output'), option('generate', '-', 'Generate a prime'),
    option('safe', '-', 'When used with -generate, generate a safe prime'), ...PROVIDER_OPTIONS, parameters,
    option('number', '', 'Number(s) to check for primality if not generating'),
  ],
};

export const ERRSTR_OPTIONS: OptionTable = {
  prog: 'errstr',
  entries: [
    header('Usage: %s [options] errnum...\n'),
    section('General'), HELP_OPTION, parameters, option('errnum', '', 'Error number(s) to decode'),
  ],
};

export const LIST_OPTIONS: OptionTable = {
  prog: 'list',
  entries: [
    section('General'), HELP_OPTION,
    section('Output'), option('1', '-', 'List in one column'), option('verbose', '-', 'Verbose listing'),
    option('select', 's', 'Select a single algorithm'), option('commands', '-', 'List of standard commands'),
    option('standard-commands', '-', 'List of standard commands'), option('digest-commands', '-', 'List of message digest commands (deprecated)'),
    option('digest-algorithms', '-', 'List of message digest algorithms'),
    option('kdf-algorithms', '-', 'List of key derivation and pseudo random function algorithms'),
    option('random-instances', '-', 'List the primary, public and private random number generator details'),
    option('random-generators', '-', 'List of random number generators'),
    option('mac-algorithms', '-', 'List of message authentication code algorithms'),
    option('cipher-commands', '-', 'List of cipher commands (deprecated)'), option('cipher-algorithms', '-', 'List of cipher algorithms'),
    option('encoders', '-', 'List of encoding methods'), option('decoders', '-', 'List of decoding methods'),
    option('key-managers', '-', 'List of key managers'), option('key-exchange-algorithms', '-', 'List of key exchange algorithms'),
    option('kem-algorithms', '-', 'List of key encapsulation mechanism algorithms'),
    option('signature-algorithms', '-', 'List of signature algorithms'), option('asymcipher-algorithms', '-', 'List of asymmetric cipher algorithms'),
    option('public-key-algorithms', '-', 'List of public key algorithms'), option('public-key-methods', '-', 'List of public key methods'),
    option('store-loaders', '-', 'List of store loaders'), option('providers', '-', 'List of provider information'),
    option('engines', '-', 'List of loaded engines'), option('disabled', '-', 'List of disabled features'),
    option('options', 's', 'List options for specified command'), option('objects', '-', 'List built in objects (OID<->name mappings)'),
    ...PROVIDER_OPTIONS,
  ],
};

export const MAC_OPTIONS: OptionTable = {
  prog: 'mac',
  entries: [
    header('Usage: %s [options] mac_name\n'),
    section('General'), HELP_OPTION, option('macopt', 's', 'MAC algorithm parameters in n:v form'), option('cipher', 's', 'Cipher'),
    option('digest', 's', 'Digest'), more("See 'PARAMETER NAMES' in the EVP_MAC_ docs"),
    section('Input'), option('in', '<', 'Input file to MAC (default is stdin)'),
    section('Output'), option('out', '>', 'Output to filename rather than stdout'),
    option('binary', '-', 'Output in binary format (default is hexadecimal)'), ...PROVIDER_OPTIONS, parameters,
    option('mac_name', '', 'MAC algorithm'),
  ],
};

export const KDF_OPTIONS: OptionTable = {
  prog: 'kdf',
  entries: [
    header('Usage: %s [options] kdf_name\n'),
    section('General'), HELP_OPTION, option('kdfopt', 's', 'KDF algorithm control parameters in n:v form'), option('cipher', 's', 'Cipher'),
    option('digest', 's', 'Digest'), option('mac', 's', 'MAC'), more("See 'Supported Controls' in the EVP_KDF_ docs\n"),
    option('keylen', 's', 'The size of the output derived key'),
    section('Output'), option('out', '>', 'Output to filename rather than stdout'),
    option('binary', '-', 'Output in binary format (default is hexadecimal)'), ...PROVIDER_OPTIONS, parameters,
    option('kdf_name', '', 'Name of the KDF algorithm'),
  ],
};

export const DHPARAM_OPTIONS: OptionTable = {
  prog: 'dhparam',
  entries: [
    header('Usage: %s [options] [numbits]\n'),
    section('General'), HELP_OPTION, option('check', '-', 'Check the DH parameters'),
    option('dsaparam', '-', 'Read or generate DSA parameters, convert to DH'), option('engine', 's', 'Use engine e, possibly a hardware device'),
    section('Input'), option('in', '<', 'Input file'), option('inform', 'F', 'Input format, DER or PEM'),
    section('Output'), option('out', '>', 'Output file'), option('outform', 'F', 'Output format, DER or PEM'),
    option('text', '-', 'Print a text form of the DH parameters'), option('noout', '-', "Don't output any DH parameters"),
    option('2', '-', 'Generate parameters using 2 as the generator value'), option('3', '-', 'Generate parameters using 3 as the generator value'),
    option('5', '-', 'Generate parameters using 5 as the generator value'), ...RANDOM_OPTIONS, ...PROVIDER_OPTIONS, parameters,
    option('numbits', '', 'Number of bits if generating parameters (optional)'),
  ],
};

export const CIPHERS_OPTIONS: OptionTable = {
  prog: 'ciphers',
  entries: [
    header('Usage: %s [options] [cipher]\n'),
    section('General'), HELP_OPTION,
    section('Output'), option('v', '-', 'Verbose listing of the SSL/TLS ciphers'), option('V', '-', 'Even more verbose'),
    option('stdname', '-', 'Show standard cipher names'), option('convert', 's', 'Convert standard name into OpenSSL name'),
    section('Cipher specification'), option('s', '-', 'Only supported ciphers'),
    option('tls1', '-', 'Ciphers compatible with TLS1'), option('tls1_1', '-', 'Ciphers compatible with TLS1.1'),
    option('tls1_2', '-', 'Ciphers compatible with TLS1.2'), option('tls1_3', '-', 'Ciphers compatible with TLS1.3'),
    option('psk', '-', 'Include ciphersuites requiring PSK'), option('srp', '-', '(deprecated) Include ciphersuites requiring SRP'),
    option('ciphersuites', 's', 'Configure the TLSv1.3 ciphersuites to use'), ...PROVIDER_OPTIONS, parameters,
    option('cipher', '', 'Cipher string to decode (optional)'),
  ],
};

export const DSA_OPTIONS: OptionTable = {
  prog: 'dsa',
  entries: [
    section('General'), HELP_OPTION, option('', '-', 'Any supported cipher'),
    option('pvk-strong', '-', "Enable 'Strong' PVK encoding level (default)"), option('pvk-weak', '-', "Enable 'Weak' PVK encoding level"),
    option('pvk-none', '-', "Don't enforce PVK encoding"), option('engine', 's', 'Use engine e, possibly a hardware device'),
    section('Input'), option('in', 's', 'Input key'), option('inform', 'f', 'Input format (DER/PEM/PVK); has no effect'),
    option('pubin', '-', 'Expect a public key in input file'), option('passin', 's', 'Input file pass phrase source'),
    section('Output'), option('out', '>', 'Output file'), option('outform', 'f', 'Output format, DER PEM PVK'),
    option('noout', '-', "Don't print key out"), option('text', '-', 'Print the key in text'), option('modulus', '-', 'Print the DSA public value'),
    option('pubout', '-', 'Output public key, not private'), option('passout', 's', 'Output file pass phrase source'), ...PROVIDER_OPTIONS,
  ],
};

export const DSAPARAM_OPTIONS: OptionTable = {
  prog: 'dsaparam',
  entries: [
    header('Usage: %s [options] [numbits]\n'),
    section('General'), HELP_OPTION, option('engine', 's', 'Use engine e, possibly a hardware device'),
    section('Input'), option('in', '<', 'Input file'), option('inform', 'F', 'Input format - DER or PEM'),
    section('Output'), option('out', '>', 'Output file'), option('outform', 'F', 'Output format - DER or PEM'), option('text', '-', 'Print as text'),
    option('noout', '-', 'No output'), option('verbose', '-', 'Verbose output'), option('genkey', '-', 'Generate a DSA key'), ...RANDOM_OPTIONS,
    ...PROVIDER_OPTIONS, parameters, option('numbits', '', 'Number of bits if generating parameters (optional)'),
  ],
};

export const GENDSA_OPTIONS: OptionTable = {
  prog: 'gendsa',
  entries: [
    header('Usage: %s [options] dsaparam-file\n'),
    section('General'), HELP_OPTION, option('engine', 's', 'Use engine, possibly a hardware device'),
    section('Output'), option('out', '>', 'Output the key to the specified file'), option('passout', 's', 'Output file pass phrase source'),
    ...RANDOM_OPTIONS, ...PROVIDER_OPTIONS, option('', '-', 'Encrypt the output with any supported cipher'), option('verbose', '-', 'Verbose output'),
    parameters, option('dsaparam-file', '', 'File containing DSA parameters'),
  ],
};

export const PKEYPARAM_OPTIONS: OptionTable = {
  prog: 'pkeyparam',
  entries: [
    section('General'), HELP_OPTION, option('engine', 's', 'Use engine, possibly a hardware device'),
    option('check', '-', 'Check key param consistency'),
    section('Input'), option('in', '<', 'Input file'),
    section('Output'), option('out', '>', 'Output file'), option('text', '-', 'Print parameters as text'),
    option('noout', '-', "Don't output encoded parameters"), ...PROVIDER_OPTIONS,
  ],
};

export const ENGINE_OPTIONS: OptionTable = {
  prog: 'engine',
  entries: [
    header('Usage: %s [options] engine...\n'),
    section('General'), HELP_OPTION, option('t', '-', 'Check that specified engine is available'),
    option('pre', 's', 'Run command against the ENGINE before loading it'), option('post', 's', 'Run command against the ENGINE after loading it'),
    section('Output'), option('v', '-', "List 'control commands' For each specified engine"),
    option('vv', '-', "Also display each command's description"), option('vvv', '-', 'Also add the input flags for each command'),
    option('vvvv', '-', 'Also show internal input flags'), option('c', '-', 'List the capabilities of specified engine'),
    option('tt', '-', 'Display error trace for unavailable engines'), more('Commands are like "SO_PATH:/lib/libdriver.so"'), parameters,
    option('engine', '', 'ID of engine(s) to load'),
  ],
};

export const SPKAC_OPTIONS: OptionTable = {
  prog: 'spkac',
  entries: [
    section('General'), HELP_OPTION, option('spksect', 's', 'Specify the name of an SPKAC-dedicated section of configuration'),
    option('engine', 's', 'Use engine, possibly a hardware device'),
    section('Input'), option('in', '<', 'Input file'), option('key', '<', 'Create SPKAC using private key'),
    option('keyform', 'f', 'Private key file format (ENGINE, other values ignored)'), option('passin', 's', 'Input file pass phrase source'),
    option('challenge', 's', 'Challenge string'), option('spkac', 's', 'Alternative SPKAC name'),
    section('Output'), option('digest', 's', 'Sign new SPKAC with the specified digest (default: MD5)'), option('out', '>', 'Output file'),
    option('noout', '-', "Don't print SPKAC"), option('pubkey', '-', 'Output public key'), option('verify', '-', 'Verify SPKAC signature'),
    ...PROVIDER_OPTIONS,
  ],
};

export const SPEED_OPTIONS: OptionTable = {
  prog: 'speed',
  entries: [
    header('Usage: %s [options] [algorithm...]\n'),
    section('General'), HELP_OPTION, option('mb', '-', 'Enable (tls1>=1) multi-block mode on EVP-named cipher'),
    option('mr', '-', 'Produce machine readable output'), option('multi', 'p', 'Run benchmarks in parallel'),
    option('async_jobs', 'p', 'Enable async mode and start specified number of jobs'),
    option('engine', 's', 'Use engine, possibly a hardware device'), option('primes', 'p', 'Specify number of primes (for RSA only)'),
    section('Selection'), option('evp', 's', 'Use EVP-named cipher or digest'), option('hmac', 's', 'HMAC using EVP-named digest'),
    option('cmac', 's', 'CMAC using EVP-named cipher'), option('decrypt', '-', 'Time decryption instead of encryption (only EVP)'),
    option('aead', '-', 'Benchmark EVP-named AEAD cipher in TLS-like sequence'),
    section('Timing'), option('elapsed', '-', 'Use wall-clock time instead of CPU user time as divisor'),
    option('seconds', 'p', 'Run benchmarks for specified amount of seconds'), option('bytes', 'p', 'Run [non-PKI] benchmarks on custom-sized buffer'),
    option('misalign', 'p', 'Use specified offset to mis-align buffers'), ...RANDOM_OPTIONS, ...PROVIDER_OPTIONS, parameters,
    option('algorithm', '', 'Algorithm(s) to test (optional; otherwise tests all)'),
  ],
};

export const SRP_OPTIONS: OptionTable = {
  prog: 'srp',
  entries: [
    header('Usage: %s [options] [user...]\n'),
    section('General'), HELP_OPTION, option('verbose', '-', 'Talk a lot while doing things'), option('config', '<', 'A config file'),
    option('name', 's', 'The particular srp definition to use'), option('engine', 's', 'Use engine, possibly a hardware device'),
    section('Action'), option('add', '-', 'Add a user and SRP verifier'), option('modify', '-', 'Modify the SRP verifier of an existing user'),
    option('delete', '-', 'Delete user from verifier file'), option('list', '-', 'List users'),
    section('Configuration'), option('srpvfile', '<', 'The srp verifier file name'),
    option('gn', 's', 'Set g and N values to be used for new verifier'), option('userinfo', 's', 'Additional info to be set for user'),
    option('passin', 's', 'Input file pass phrase source'), option('passout', 's', 'Output file pass phrase source'), ...RANDOM_OPTIONS,
    ...PROVIDER_OPTIONS, parameters, option('user', '', 'Username(s) to process (optional)'),
  ],
};

export const REHASH_OPTIONS: OptionTable = {
  prog: 'rehash',
  entries: [
    header('Usage: %s [options] [directory...]\n'),
    section('General'), HELP_OPTION, option('compat', '-', 'Create both new- and old-style hash links'),
    option('old', '-', 'Use old-style hash to generate links'), option('n', '-', 'Do not remove existing links'),
    section('Output'), option('v', '-', 'Verbose output'), ...PROVIDER_OPTIONS, parameters,
    option('directory', '', 'One or more directories to process (optional)'),
  ],
};

export const SESS_ID_OPTIONS: OptionTable = {
  prog: 'sess_id',
  entries: [
    section('General'), HELP_OPTION, option('context', 's', 'Set the session ID context'),
    section('Input'), option('in', 's', 'Input file - default stdin'), option('inform', 'F', 'Input format - default PEM (DER or PEM)'),
    section('Output'), option('out', '>', 'Output file - default stdout'), option('outform', 'f', 'Output format - default PEM (PEM, DER or NSS)'),
    option('text', '-', 'Print ssl session id details'), option('cert', '-', 'Output certificate '),
    option('noout', '-', "Don't output the encoded session info"),
  ],
};

export const HELP_OPTIONS: OptionTable = {
  prog: 'help',
  entries: [
    header('Usage: help [options] [command]\n'),
    section('General'), option('help', '-', 'Display this summary'), parameters, option('command', '', 'Name of command to display help (optional)'),
  ],
};
