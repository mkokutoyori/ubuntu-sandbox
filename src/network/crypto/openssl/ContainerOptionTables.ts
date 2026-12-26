import {
  header, HELP_OPTION, more, option, parameters, PROVIDER_OPTIONS, RANDOM_OPTIONS, section, type OptionTable,
} from './OpenSslOptions';

export const ASN1PARSE_OPTIONS: OptionTable = {
  prog: 'asn1parse',
  entries: [
    section('General'), HELP_OPTION, option('oid', '<', 'file of extra oid definitions'),
    section('I/O'), option('inform', 'F', 'input format - one of DER PEM'), option('in', '<', 'input file'),
    option('out', '>', 'output file (output format is always DER)'), option('noout', '', 'do not produce any output'),
    option('offset', 'p', 'offset into file'), option('length', 'p', 'length of section in file'),
    option('strparse', 'p', "offset; a series of these can be used to 'dig'"), option('genstr', 's', 'string to generate ASN1 structure from'),
    more('into multiple ASN1 blob wrappings'), option('genconf', 's', 'file to generate ASN1 structure from'),
    option('strictpem', '', 'do not attempt base64 decode outside PEM markers'), option('item', 's', 'item to parse and print'),
    more('(-inform  will be ignored)'),
    section('Formatting'), option('i', '', 'indents the output'), option('dump', '', 'unknown data in hex form'),
    option('dlimit', 'p', 'dump the first arg bytes of unknown data in hex form'),
  ],
};

export const PKCS12_OPTIONS: OptionTable = {
  prog: 'pkcs12',
  entries: [
    section('General'), HELP_OPTION, option('in', '<', 'Input file'), option('out', '>', 'Output file'),
    option('passin', 's', 'Input file pass phrase source'), option('passout', 's', 'Output file pass phrase source'),
    option('password', 's', 'Set PKCS#12 import/export password source'), option('twopass', '-', 'Separate MAC, encryption passwords'),
    option('nokeys', '-', "Don't output private keys"), option('nocerts', '-', "Don't output certificates"),
    option('noout', '-', "Don't output anything, just verify PKCS#12 input"),
    option('legacy', '-', 'Use legacy encryption: 3DES_CBC for keys, RC2_CBC for certs'),
    option('engine', 's', 'Use engine, possibly a hardware device'), ...PROVIDER_OPTIONS, ...RANDOM_OPTIONS,
    section('PKCS#12 import (parsing PKCS#12)'), option('info', '-', 'Print info about PKCS#12 structure'),
    option('nomacver', '-', "Don't verify integrity MAC"), option('clcerts', '-', 'Only output client certificates'),
    option('cacerts', '-', 'Only output CA certificates'), option('', '-', 'Any supported cipher for output encryption'),
    option('noenc', '-', "Don't encrypt private keys"), option('nodes', '-', "Don't encrypt private keys; deprecated"),
    section('PKCS#12 output (export)'), option('export', '-', 'Create PKCS12 file'),
    option('inkey', 's', 'Private key, else read from -in input file'), option('certfile', '<', 'Extra certificates for PKCS12 output'),
    option('passcerts', 's', 'Certificate file pass phrase source'), option('chain', '-', 'Build and add certificate chain for EE cert,'),
    more('which is the 1st cert from -in matching the private key (if given)'), option('untrusted', '<', 'Untrusted certificates for chain building'),
    option('CAfile', '<', "PEM-format file of CA's"), option('CApath', '/', "PEM-format directory of CA's"),
    option('CAstore', ':', "URI to store of CA's"), option('no-CAfile', '-', 'Do not load the default certificates file'),
    option('no-CApath', '-', 'Do not load certificates from the default certificates directory'),
    option('no-CAstore', '-', 'Do not load certificates from the default certificates store'), option('name', 's', 'Use name as friendly name'),
    option('caname', 's', 'Use name as CA friendly name (can be repeated)'), option('CSP', 's', 'Microsoft CSP name'),
    option('LMK', '-', 'Add local machine keyset attribute to private key'), option('keyex', '-', 'Set key type to MS key exchange'),
    option('keysig', '-', 'Set key type to MS key signature'), option('keypbe', 's', 'Private key PBE algorithm (default AES-256 CBC)'),
    option('certpbe', 's', 'Certificate PBE algorithm (default PBES2 with PBKDF2 and AES-256 CBC)'),
    option('descert', '-', 'Encrypt output with 3DES (default PBES2 with PBKDF2 and AES-256 CBC)'),
    option('macalg', 's', 'Digest algorithm to use in MAC (default SHA1)'), option('iter', 'p', 'Specify the iteration count for encryption and MAC'),
    option('noiter', '-', "Don't use encryption iteration"), option('nomaciter', '-', "Don't use MAC iteration)"),
    option('maciter', '-', 'Unused, kept for backwards compatibility'), option('nomac', '-', "Don't generate MAC"),
  ],
};

export const PKCS7_OPTIONS: OptionTable = {
  prog: 'pkcs7',
  entries: [
    section('General'), HELP_OPTION, option('engine', 's', 'Use engine, possibly a hardware device'),
    section('Input'), option('in', '<', 'Input file'), option('inform', 'F', 'Input format - DER or PEM'),
    section('Output'), option('outform', 'F', 'Output format - DER or PEM'), option('out', '>', 'Output file'),
    option('noout', '-', "Don't output encoded data"), option('text', '-', 'Print full details of certificates'),
    option('print', '-', 'Print out all fields of the PKCS7 structure'),
    option('print_certs', '-', 'Print_certs  print any certs or crl in the input'), ...PROVIDER_OPTIONS,
  ],
};

export const CRL2PKCS7_OPTIONS: OptionTable = {
  prog: 'crl2pkcs7',
  entries: [
    section('General'), HELP_OPTION,
    section('Input'), option('in', '<', 'Input file'), option('inform', 'F', 'Input format - DER or PEM'),
    option('nocrl', '-', "No crl to load, just certs from '-certfile'"),
    option('certfile', '<', 'File of chain of certs to a trusted CA; can be repeated'),
    section('Output'), option('out', '>', 'Output file'), option('outform', 'F', 'Output format - DER or PEM'), ...PROVIDER_OPTIONS,
  ],
};

export const NSEQ_OPTIONS: OptionTable = {
  prog: 'nseq',
  entries: [
    section('General'), HELP_OPTION,
    section('Input'), option('in', '<', 'Input file'),
    section('Output'), option('toseq', '-', 'Output NS Sequence file'), option('out', '>', 'Output file'), ...PROVIDER_OPTIONS,
  ],
};

export const STOREUTL_OPTIONS: OptionTable = {
  prog: 'storeutl',
  entries: [
    header('Usage: %s [options] uri\n'),
    section('General'), HELP_OPTION, option('', '-', 'Any supported digest'), option('engine', 's', 'Use engine, possibly a hardware device'),
    section('Search'), option('certs', '-', 'Search for certificates only'), option('keys', '-', 'Search for keys only'),
    option('crls', '-', 'Search for CRLs only'), option('subject', 's', 'Search by subject'),
    option('issuer', 's', 'Search by issuer and serial, issuer name'), option('serial', 's', 'Search by issuer and serial, serial number'),
    option('fingerprint', 's', 'Search by public key fingerprint, given in hex'), option('alias', 's', 'Search by alias'),
    option('r', '-', 'Recurse through names'),
    section('Input'), option('passin', 's', 'Input file pass phrase source'),
    section('Output'), option('out', '>', 'Output file - default stdout'), option('text', '-', 'Print a text form of the objects'),
    option('noout', '-', 'No PEM output, just status'), ...PROVIDER_OPTIONS, parameters, option('uri', '', 'URI of the store object'),
  ],
};

export const CRL_OPTIONS: OptionTable = {
  prog: 'crl',
  entries: [
    section('General'), HELP_OPTION, option('verify', '-', 'Verify CRL signature'),
    section('Input'), option('in', '<', 'Input file - default stdin'), option('inform', 'F', 'CRL input format (DER or PEM); has no effect'),
    option('key', '<', 'CRL signing Private key to use'), option('keyform', 'F', 'Private key file format (DER/PEM/P12); has no effect'),
    section('Output'), option('out', '>', 'output file - default stdout'), option('outform', 'F', 'Output format - default PEM'),
    option('dateopt', 's', 'Datetime format used for printing. (rfc_822/iso_8601). Default is rfc_822.'),
    option('text', '-', 'Print out a text format version'), option('hash', '-', 'Print hash value'),
    option('hash_old', '-', 'Print old-style (MD5) hash value'), option('nameopt', 's', 'Certificate subject/issuer name printing options'),
    option('', '-', 'Any supported digest'),
    section('CRL'), option('issuer', '-', 'Print issuer DN'), option('lastupdate', '-', 'Set lastUpdate field'),
    option('nextupdate', '-', 'Set nextUpdate field'), option('noout', '-', 'No CRL output'), option('fingerprint', '-', 'Print the crl fingerprint'),
    option('crlnumber', '-', 'Print CRL number'), option('badsig', '-', 'Corrupt last byte of loaded CRL signature (for test)'),
    option('gendelta', '<', 'Other CRL to compare/diff to the Input one'),
    section('Certificate'), option('CApath', '/', 'Verify CRL using certificates in dir'),
    option('CAfile', '<', 'Verify CRL using certificates in file name'), option('CAstore', ':', 'Verify CRL using certificates in store URI'),
    option('no-CAfile', '-', 'Do not load the default certificates file'),
    option('no-CApath', '-', 'Do not load certificates from the default certificates directory'),
    option('no-CAstore', '-', 'Do not load certificates from the default certificates store'), ...PROVIDER_OPTIONS,
  ],
};
