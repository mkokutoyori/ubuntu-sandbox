import { buildCertificateRequest } from '../pki/CertificateSigningRequest';
import { CertificateAuthority } from '../pki/CertificateAuthority';
import { certToPem, csrToPem, pemToCert, pemToCsr } from '../pki/pem';
import {
  addCertificateRequest, addSelfSigned, addTrusted, certificateByDn, changeWalletPassword, displayWallet, importUserCertificate, sameName, type Wallet,
} from './OracleWallet';
import {
  WALLET_PROMPTS, WEAK_PASSWORD, WRONG_PASSWORD, WalletConsole, WalletDirectory, acceptablePassword, flag, option, type WalletHost, type WalletToolResult,
} from './WalletTool';

export const ORAPKI_TOOL = 'Oracle PKI Tool';
const FAILED = 255;
const COMPLETED = 'Operation is successfully completed.';
const KEY_SIZES: readonly number[] = [512, 768, 1024, 2048, 4096, 8192, 16384];
const DAY_MS = 24 * 3600 * 1000;
const VALIDITY_MISSING = 'Please specify [-validity] alone OR both [-valid_from] and [-valid_until]';
const USAGE = 'orapki [crl|wallet|cert|help] <-nologo> <-jsafe> <-use_jce> <-use_jce_only> <-fips140_mode>';
const CERT_USAGE = `cert:
display [-cert [url|filename]] <-summary> <-complete>
create [-wallet [wallet]] [-request [url|filename]] [-cert [filename]]
       [-serial_file <file_loc> | -serial_num <serial_num>]
       [-validity [days]] | [-valid_from [mm/dd/yyyy] -valid_until [mm/dd/yyyy]]
       <-summary> [-pwd <pwd>] [-sign_alg <md5|sha1|sha256|sha384|sha512|ecdsasha1|ecdsasha256|ecdsasha384|ecdsasha512>]
       [-issuer_subject_dn <subject_dn_of_issuer_certificate>]
       [-issuer_issuer_dn <issuer_dn_of_issuer_certificate>]
       [-issuer_serial_num <serial_number_of_issuer_certificate>]
help\n`;
const WALLET_USAGE = `wallet:
create [-wallet [wallet]] [[-pwd <pwd>] [-auto_login|-auto_login_local]] | [-auto_login_only] [-with_trust_flags] [-compat_v12]
display [-wallet [wallet]] <-summary|-complete> [-pwd <pwd>]
convert [-wallet [wallet]] [-pwd <pwd>] | [-auto_login_only] [-compat_v12]
change_pwd [-wallet [wallet]] [-oldpwd <oldpwd>] [-newpwd <newpwd>]
enable_trust_flags [-wallet [wallet]] [-pwd <pwd>] | [-auto_login_only] <-untrust_all>
add [-wallet [wallet]] <[-dn [dn]]> <-asym_alg [RSA|ECC]> <[-keysize [512|1024|2048|4096|8192|16384]] |
                                                           [-eccurve [p192|p224|p256|p384|p521|k163|k233|k283|k409|k571|b163|b233|b283|b409|b571]]>
     <-self_signed [-validity [days]] | [-valid_from [mm/dd/yyyy] -valid_until [mm/dd/yyyy]]
                   [-serial_file <file_loc>] | [-serial_num <serial_num>]> <-addext_ski>
                   <-addext_ku digitalSignature,nonRepudiation,keyEncipherment,dataEncipherment,keyAgreement,keyCertSign,cRLSign,encipherOnly,decipherOnly> 
                   <-addext_basic_cons [CA] | [-pathLen [pathlen]]]> 
                    <-addext_san [DNS:<value>]> 
     <[-cert [filename]] [-trusted_cert|-user_cert]> [-pwd <pwd>] | [-auto_login_only]
                   [-sign_alg <md5|sha1|sha256|sha384|sha512|ecdsasha1|ecdsasha256|ecdsasha384|ecdsasha512>]
     <-trust_flags [SERVER_AUTH,CLIENT_AUTH|VALID_PEER|NULL]>
assign_trust_flags [-wallet [wallet]] [-pwd <pwd>] [-trust_flags [SERVER_AUTH,CLIENT_AUTH|VALID_PEER|NULL]]
     [-dn [cert_dn]] <-issuer [issuer_dn]> <-serial_num [serial_num]>
remove [-wallet [wallet]] [-dn [subject_dn]] [-issuer_dn [issuer_dn]] [-serial_num <serial_num>]
     [-trusted_cert_all|-trusted_cert|-user_cert|-cert_req]  [-pwd <pwd>] | [-auto_login_only]
replace [-wallet [wallet]] [-issuer_dn <issuer_dn>] [-serial_num <serial_num>] [-cert [filename]]
     [-trusted_cert|-user_cert]> <-trust_flags [SERVER_AUTH,CLIENT_AUTH|VALID_PEER|NULL]> [-pwd <pwd>]
export [-wallet [wallet]] [-dn [dn]] [-cert [filename] | -request [filename]] [-pwd <pwd>]
     <-issuer_dn [issuer_dn]> <-serial_num [serial_num]>
export_trust_chain [-wallet [wallet]] [-certchain [filename]] [-dn [user_cert_dn]] [-pwd <pwd>]
     <-issuer_dn [issuer_dn]> <-serial_num [serial_num]>
export_private_key [-wallet [wallet]] [-pwd <pwd>] [-pvtkeyfile [filename]] [-alias [pvtkey_alias]] [-pvtkeypwd <pwd>] [-salt salt]
import_private_key [-wallet [wallet]] [-pwd <pwd>] [-alias [pvtkey_alias]] [-pvtkeyfile [filename]] [-pvtkeypwd <pwd>] [-salt salt] [-cert [certfilename]] [-cacert [cacertfilename]]
upload [-wallet [wallet]] [-ldap [host:port]] [-user [user]] [-userpwd [userpwd]] [-pwd <pwd>]
download [-wallet [wallet]] [-ldap [host:nonsslport]] [-user [user]] [-userpwd [userpwd]] [-pwd <pwd>]
jks_to_pkcs12 [-wallet [wallet]] [-pwd <pwd>] [-keystore [keystore]] [-jkspwd [jkspwd]]
     <-aliases [alias:alias..]>
pkcs12_to_jks [-wallet [wallet]] [-pwd <pwd>] [-jksKeyStoreLoc <jksKSloc> -jksKeyStorepwd <jksKS_pwd>]
     [-jksTrustStoreLoc <loc> -jksTrustStorepwd <pwd>]
p11_add [-wallet [wallet]] [-p11_lib <pkcs11Lib>] [-p11_tokenlabel <tokenLabel>]
     [-p11_tokenpw <tokenPassphrase>] [-p11_certlabel <certlabel>] [-pwd <pwd>]
p11_verify [-wallet [wallet]] [-pwd <pwd>]
import_pkcs12 [-wallet <wallet>] [[-pwd <pwd>] | [-auto_login_only]] [-pkcs12file <pkcs12Loc>] [-pkcs12pwd <pkcs12Pwd>]
help\n`;
const AUTO_LOGIN_OPTIONS = ['-auto_login', '-auto_login_local', '-auto_login_only'] as const;

type Outcome = { readonly wallet: Wallet } | { readonly lines: readonly string[]; readonly failed: boolean };

const refused = (...lines: readonly string[]): Outcome => ({ lines, failed: true });
const done = (...lines: readonly string[]): Outcome => ({ lines: [...lines, COMPLETED], failed: false });
const unloadable = (location: string): string => `PKI-02003: Unable to load the wallet at: ${location}`;

function validityDays(args: readonly string[]): number | null {
  const days = Number.parseInt(option(args, '-validity') ?? '', 10);
  return Number.isInteger(days) && days > 0 ? days : null;
}

function addCertificateFile(wallet: Wallet, args: readonly string[], host: WalletHost): Outcome {
  const file = option(args, '-cert') ?? 'null';
  const certificate = pemToCert(host.read(file) ?? '');
  if (certificate === null) return refused(`Unable to read certificate at ${file}`);
  if (flag(args, '-trusted_cert')) {
    const known = wallet.trustedCertificates.some((trusted) => certToPem(trusted) === certToPem(certificate));
    return known
      ? refused(`Could not install trusted cert at${file}`, 'PKI-04003: The trusted certificate is already present in the wallet. ')
      : { wallet: addTrusted(wallet, certificate) };
  }
  const imported = importUserCertificate(wallet, certificate);
  return typeof imported === 'string'
    ? refused(imported, `Could not install user cert at${file}`, 'Please add all trusted certificates before adding the user certificate')
    : { wallet: imported };
}

function addToWallet(wallet: Wallet, args: readonly string[], host: WalletHost): Outcome {
  if (flag(args, '-trusted_cert') || flag(args, '-user_cert')) return addCertificateFile(wallet, args, host);
  const dn = option(args, '-dn');
  if (dn === undefined) return done();
  const size = option(args, '-keysize');
  if (size === undefined) return refused('PKI-07010: A key size must be specified when creating an RSA key');
  if (!KEY_SIZES.includes(Number(size))) return refused(`PKI-07008: Keysize must be ${KEY_SIZES.join(' or ')}`);
  if (!flag(args, '-self_signed')) return { wallet: addCertificateRequest(wallet, dn, Number(size)) };
  const days = validityDays(args);
  return days === null ? refused(VALIDITY_MISSING) : { wallet: addSelfSigned(wallet, dn, Number(size), days, host.nowMs()) };
}

function exportFrom(wallet: Wallet, args: readonly string[], host: WalletHost): Outcome {
  const dn = option(args, '-dn') ?? '';
  const requestFile = option(args, '-request');
  if (requestFile !== undefined) {
    const pending = wallet.requests.find((entry) => sameName(entry.dn, dn));
    if (pending === undefined) return refused('Please check DN, could not found certificate request with matching DN.');
    host.write(requestFile, csrToPem(buildCertificateRequest(pending.dn, pending)), true);
    return done();
  }
  const certificate = certificateByDn(wallet, dn);
  if (certificate === undefined) return refused('Please check DN, could not found certificate with matching DN.');
  const file = option(args, '-cert');
  if (file !== undefined) host.write(file, certToPem(certificate), true);
  return done();
}

function signRequest(wallet: Wallet, args: readonly string[], host: WalletHost): Outcome {
  const target = option(args, '-cert') ?? 'null';
  const requestFile = option(args, '-request') ?? 'null';
  const request = pemToCsr(host.read(requestFile) ?? '');
  if (request === null) return refused(`Unable to read certificate request at ${requestFile}`);
  const days = validityDays(args);
  if (days === null) return refused(VALIDITY_MISSING);
  const issuer = wallet.userCertificates[0];
  if (issuer === undefined) return refused(`Unable to save certificate at ${target}`, 'java.io.IOException: PKI-04007: No matching certificate in the wallet ');
  const now = host.nowMs();
  const signed = CertificateAuthority.fromKeyPair(issuer.certificate, issuer.privateKey).signRequest(request, {
    notBefore: now - 1000, notAfter: now + days * DAY_MS, extKeyUsage: ['serverAuth', 'clientAuth'],
  });
  if (signed === null || !host.write(target, certToPem(signed), true)) return refused(`Unable to save certificate at ${target}`);
  return done();
}

function showCertificate(args: readonly string[], host: WalletHost): Outcome {
  const file = option(args, '-cert') ?? 'null';
  const certificate = pemToCert(host.read(file) ?? '');
  if (certificate === null) return refused(`File not found at ${file}`);
  const [weekday, day, month, year, time] = new Date(certificate.notAfter).toUTCString().replace(',', '').split(' ');
  return {
    lines: [
      `Subject:        ${certificate.subject}`, `Issuer:         ${certificate.issuer}`, `Valid Until:    ${weekday} ${month} ${day} ${time} UTC ${year}`,
    ],
    failed: false,
  };
}

function asksForPassword(verb: string, args: readonly string[], directory: WalletDirectory): boolean {
  if (option(args, '-pwd') !== undefined || flag(args, '-auto_login_only')) return false;
  if (verb === 'create') return true;
  return directory.exists && (verb === 'add' || !directory.opensAlone);
}

export function orapkiPrompts(args: readonly string[], host: WalletHost): string[] {
  const [family, verb = '', ...rest] = args.map((word, index) => (index < 2 ? word.toLowerCase() : word));
  const location = option(rest, '-wallet');
  const known = family === 'wallet' ? ['create', 'add', 'display', 'export'].includes(verb) : family === 'cert' && verb === 'create';
  if (!known || location === undefined || !asksForPassword(family === 'cert' ? 'sign' : verb, rest, new WalletDirectory(host, location))) return [];
  return family === 'wallet' && verb === 'create' ? [WALLET_PROMPTS.chosen, WALLET_PROMPTS.repeated] : [WALLET_PROMPTS.existing];
}

export function runOrapki(args: readonly string[], host: WalletHost, stdin?: string): WalletToolResult {
  const console = new WalletConsole(stdin);
  const finish = (outcome: Outcome): WalletToolResult => {
    if ('lines' in outcome) console.say(...outcome.lines);
    return console.finish(ORAPKI_TOOL, 'lines' in outcome && outcome.failed ? FAILED : 0, flag(args, '-nologo'));
  };
  const [family, verb, ...rest] = args.filter((word) => word.toLowerCase() !== '-nologo').map((word, index) => (index < 2 ? word.toLowerCase() : word));
  if (family === undefined || family === 'help') return finish({ lines: [USAGE], failed: false });
  if (family !== 'wallet' && family !== 'cert') return finish(refused(`Invalid command: ${family}`, USAGE));
  const usage = family === 'wallet' ? WALLET_USAGE : CERT_USAGE;
  if (verb === 'help') return finish({ lines: [usage], failed: false });
  if (family === 'cert' && verb === 'display') return finish(showCertificate(rest, host));
  const verbs = family === 'wallet' ? ['create', 'add', 'display', 'export', 'change_pwd'] : ['create'];
  if (verb === undefined) return finish(refused(usage));
  if (!verbs.includes(verb)) return finish(refused(`Invalid command: ${verb}`, usage));
  const location = option(rest, '-wallet');
  if (location === undefined) return finish(refused(usage));
  const directory = new WalletDirectory(host, location);

  if (family === 'wallet' && verb === 'create') return finish(createWallet(directory, rest, console));
  if (!directory.exists) return finish(verb === 'display' ? refused('null') : refused('null', unloadable(location)));
  if (family === 'wallet' && verb === 'change_pwd') return finish(changePassword(directory, rest, console));

  const role = family === 'cert' ? 'sign' : verb;
  let password = option(rest, '-pwd') ?? null;
  if (asksForPassword(role, rest, directory)) {
    if (role === 'add' && directory.opensAlone) console.say('Cannot modify auto-login (sso) wallet');
    password = console.ask(WALLET_PROMPTS.existing);
  }
  const wallet = password === null ? directory.openAlone() : directory.open(password);
  if (wallet === null) return finish(verb === 'display' ? refused(WRONG_PASSWORD) : refused(WRONG_PASSWORD, unloadable(location)));
  if (role === 'display') return finish({ lines: displayWallet(wallet), failed: false });
  if (role === 'export') return finish(exportFrom(wallet, rest, host));
  if (role === 'sign') return finish(signRequest(wallet, rest, host));
  const outcome = addToWallet(wallet, rest, host);
  if ('lines' in outcome) return finish(outcome);
  return finish(directory.save(outcome.wallet, password) ? done() : refused(`Unable to save wallet at ${location}`));
}

function createWallet(directory: WalletDirectory, args: readonly string[], console: WalletConsole): Outcome {
  const autoLogin = AUTO_LOGIN_OPTIONS.some((name) => flag(args, name));
  const autoLoginOnly = flag(args, '-auto_login_only');
  const written = option(args, '-pwd') ?? null;
  if (written !== null && !acceptablePassword(written)) return refused(WEAK_PASSWORD);
  const password = autoLoginOnly ? null : written ?? console.choosePassword();
  if (password === null && !autoLoginOnly) return refused();
  if (directory.exists) {
    if (!autoLogin || password === null) return refused(`PKI-02001: A wallet already exists at: ${directory.path}`);
    const wallet = directory.open(password);
    if (wallet === null) return refused(WRONG_PASSWORD, unloadable(directory.path));
    return directory.save(wallet, password, true) ? done() : refused(`Unable to save wallet at ${directory.path}`);
  }
  return directory.create(password, autoLogin) ? done() : refused(`Unable to save wallet at ${directory.path}`);
}

function changePassword(directory: WalletDirectory, args: readonly string[], console: WalletConsole): Outcome {
  const old = option(args, '-oldpwd') ?? console.ask(WALLET_PROMPTS.existing);
  const wallet = directory.open(old);
  if (wallet === null) return refused(WRONG_PASSWORD, unloadable(directory.path));
  const chosen = option(args, '-newpwd') ?? console.choosePassword();
  if (chosen === null) return refused();
  if (!acceptablePassword(chosen)) return refused(WEAK_PASSWORD);
  directory.save(changeWalletPassword(wallet, chosen), chosen);
  return { lines: ['Wallet password has been changed.'], failed: false };
}
