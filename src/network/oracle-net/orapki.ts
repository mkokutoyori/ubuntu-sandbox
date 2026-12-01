import { certToPem, pemToCert, csrToPem, pemToCsr } from '../pki/pem';
import { buildCertificateRequest } from '../pki/CertificateSigningRequest';
import { CertificateAuthority } from '../pki/CertificateAuthority';
import {
  AUTO_LOGIN_FILE, WALLET_FILE, addCertificateRequest, addSelfSigned, addTrusted, certificateByDn, importUserCertificate, displayWallet, emptyWallet, parseWallet, passwordMatches, serializeWallet, type Wallet,
} from './OracleWallet';

export interface OrapkiHost {
  read(path: string): string | null;
  write(path: string, content: string, secret: boolean): boolean;
  makeDirectory(path: string): void;
  nowMs(): number;
}

export interface OrapkiResult {
  readonly output: string;
  readonly exitCode: number;
}

const KEY_SIZES = new Set([512, 768, 1024, 2048, 4096, 8192, 16384]);

function option(args: readonly string[], name: string): string | undefined {
  const index = args.findIndex((argument) => argument.toLowerCase() === name);
  return index < 0 ? undefined : args[index + 1];
}

function flag(args: readonly string[], name: string): boolean {
  return args.some((argument) => argument.toLowerCase() === name);
}

function load(host: OrapkiHost, directory: string): Wallet | null {
  return parseWallet(host.read(`${directory}/${WALLET_FILE}`));
}

function store(host: OrapkiHost, directory: string, wallet: Wallet, autoLogin: boolean): void {
  host.makeDirectory(directory);
  host.write(`${directory}/${WALLET_FILE}`, serializeWallet(wallet), true);
  if (autoLogin) host.write(`${directory}/${AUTO_LOGIN_FILE}`, serializeWallet(wallet), true);
}

function createCertificate(args: readonly string[], host: OrapkiHost): OrapkiResult {
  const directory = option(args, '-wallet');
  const requestFile = option(args, '-request');
  const certFile = option(args, '-cert');
  if (directory === undefined || requestFile === undefined || certFile === undefined) {
    return { output: 'orapki: cert create needs -wallet, -request and -cert', exitCode: 1 };
  }
  const wallet = load(host, directory);
  if (wallet === null) return { output: `orapki: no wallet found at ${directory}`, exitCode: 1 };
  const autoLogin = host.read(`${directory}/${AUTO_LOGIN_FILE}`) !== null;
  if (!autoLogin && !passwordMatches(wallet, option(args, '-pwd') ?? null)) return { output: 'orapki: wrong wallet password', exitCode: 1 };
  const issuer = wallet.userCertificates[0];
  if (issuer === undefined) return { output: 'orapki: the wallet holds no user certificate to sign with', exitCode: 1 };
  const request = pemToCsr(host.read(requestFile) ?? '');
  if (request === null) return { output: 'orapki: -request must name a PEM certificate request', exitCode: 1 };
  const validity = Number.parseInt(option(args, '-validity') ?? '3650', 10);
  const now = host.nowMs();
  const signed = CertificateAuthority.fromKeyPair(issuer.certificate, issuer.privateKey).signRequest(request, {
    notBefore: now - 1000, notAfter: now + validity * 24 * 3600 * 1000, extKeyUsage: ['serverAuth', 'clientAuth'],
  });
  if (signed === null) return { output: 'orapki: the signature of the certificate request does not verify', exitCode: 1 };
  host.write(certFile, certToPem(signed), false);
  return { output: '', exitCode: 0 };
}

export function runOrapki(args: readonly string[], host: OrapkiHost): OrapkiResult {
  const [family, verb, ...rest] = args;
  if (family?.toLowerCase() === 'cert' && verb?.toLowerCase() === 'create') return createCertificate(rest, host);
  if (family?.toLowerCase() !== 'wallet' || verb === undefined) {
    return { output: 'orapki: usage: orapki wallet create|add|display -wallet <wallet_location> [options]', exitCode: 1 };
  }
  const directory = option(rest, '-wallet');
  if (directory === undefined) return { output: 'orapki: the option -wallet is required', exitCode: 1 };
  const password = option(rest, '-pwd') ?? null;

  if (verb.toLowerCase() === 'create') {
    const autoLogin = flag(rest, '-auto_login') || flag(rest, '-auto_login_only') || flag(rest, '-auto_login_local');
    if (password === null && !autoLogin) return { output: 'orapki: a password (-pwd) is required unless the wallet is auto-login', exitCode: 1 };
    store(host, directory, emptyWallet(password), autoLogin);
    return { output: '', exitCode: 0 };
  }

  const wallet = load(host, directory);
  if (wallet === null) return { output: `orapki: no wallet found at ${directory}`, exitCode: 1 };
  const autoLogin = host.read(`${directory}/${AUTO_LOGIN_FILE}`) !== null;
  if (!autoLogin && !passwordMatches(wallet, password)) return { output: 'orapki: wrong wallet password', exitCode: 1 };

  if (verb.toLowerCase() === 'export' && option(rest, '-request') !== undefined) {
    const dn = option(rest, '-dn');
    const file = option(rest, '-request') as string;
    const pending = wallet.requests.find((entry) => dn !== undefined && entry.dn.replace(/\s+/g, '').toLowerCase() === dn.replace(/\s+/g, '').toLowerCase());
    if (pending === undefined) return { output: `orapki: no certificate request with the subject ${dn ?? ''} in the wallet`, exitCode: 1 };
    host.write(file, csrToPem(buildCertificateRequest(pending.dn, pending)), false);
    return { output: '', exitCode: 0 };
  }

  if (verb.toLowerCase() === 'export') {
    const dn = option(rest, '-dn');
    const file = option(rest, '-cert');
    if (dn === undefined || file === undefined) return { output: 'orapki: wallet export needs -dn <dn> and -cert <file>', exitCode: 1 };
    const certificate = certificateByDn(wallet, dn);
    if (certificate === undefined) return { output: `orapki: no certificate with the subject ${dn} in the wallet`, exitCode: 1 };
    host.write(file, certToPem(certificate), false);
    return { output: '', exitCode: 0 };
  }

  if (verb.toLowerCase() === 'add' && flag(rest, '-trusted_cert')) {
    const file = option(rest, '-cert');
    const certificate = file === undefined ? null : pemToCert(host.read(file) ?? '');
    if (certificate === null) return { output: 'orapki: -cert must name a PEM certificate file', exitCode: 1 };
    store(host, directory, addTrusted(wallet, certificate), autoLogin);
    return { output: '', exitCode: 0 };
  }

  if (verb.toLowerCase() === 'add' && flag(rest, '-user_cert')) {
    const file = option(rest, '-cert');
    const certificate = file === undefined ? null : pemToCert(host.read(file) ?? '');
    if (certificate === null) return { output: 'orapki: -cert must name a PEM certificate file', exitCode: 1 };
    const imported = importUserCertificate(wallet, certificate);
    if (typeof imported === 'string') return { output: `orapki: ${imported}`, exitCode: 1 };
    store(host, directory, imported, autoLogin);
    return { output: '', exitCode: 0 };
  }

  if (verb.toLowerCase() === 'add' && !flag(rest, '-self_signed') && option(rest, '-dn') !== undefined) {
    const dn = option(rest, '-dn') as string;
    const keySize = Number.parseInt(option(rest, '-keysize') ?? '2048', 10);
    if (!KEY_SIZES.has(keySize)) return { output: 'orapki: -keysize must be one of 512, 768, 1024, 2048, 4096, 8192, 16384', exitCode: 1 };
    store(host, directory, addCertificateRequest(wallet, dn, keySize), autoLogin);
    return { output: '', exitCode: 0 };
  }

  if (verb.toLowerCase() === 'add') {
    const dn = option(rest, '-dn');
    const keySize = Number.parseInt(option(rest, '-keysize') ?? '2048', 10);
    const validity = Number.parseInt(option(rest, '-validity') ?? '3650', 10);
    if (dn === undefined || !flag(rest, '-self_signed')) return { output: 'orapki: only wallet add -dn <dn> -keysize <bits> -self_signed -validity <days> is supported', exitCode: 1 };
    if (!KEY_SIZES.has(keySize)) return { output: 'orapki: -keysize must be one of 512, 768, 1024, 2048, 4096, 8192, 16384', exitCode: 1 };
    store(host, directory, addSelfSigned(wallet, dn, keySize, validity, host.nowMs()), autoLogin);
    return { output: '', exitCode: 0 };
  }

  if (verb.toLowerCase() === 'display') return { output: displayWallet(wallet).join('\n'), exitCode: 0 };
  return { output: `orapki: unknown wallet command ${verb}`, exitCode: 1 };
}
