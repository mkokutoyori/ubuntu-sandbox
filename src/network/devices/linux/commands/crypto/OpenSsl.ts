import { errnoName, errnoNumber, errnoNumberOfText } from '@/network/core/Errno';
import { IPAddress, IPv6Address } from '@/network/core/types';
import { bytesToFileText, fileTextToBytes } from '@/crypto/encoding';

import type { Errno } from '@/network/core/Errno';
import { rehashDirectoryOf } from '../../pki/SystemTrustStore';
import { PathError } from '../../VfsPath';
import { pemToCertChain, pemToCrls } from '@/network/pki/pem';
import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { makeArgCompleter } from '../completionHelpers';
import { runOpenSsl } from '@/network/crypto/openssl/OpenSslEngine';
import { OPENSSL_VERSION } from '@/network/crypto/openssl/opensslVersion';
import type { OpenSslHost } from '@/network/crypto/openssl/OpenSslHost';
import { CertificateVerifier } from '@/network/pki/CertificateVerifier';
import { probeTlsPeer } from '@/network/tls/tlsPeerProbe';
import { Http1ClientSession } from '@/network/http/http1/Http1ClientSession';
import { HttpsClientSession } from '@/network/http/https/HttpsClientSession';
import { Http1ServerSession } from '@/network/http/http1/Http1ServerSession';
import { createRequest, createResponse } from '@/network/http/semantics/types';

const HASHED_CERTIFICATE = /^[0-9a-f]{8}\.\d+$/;
const HASHED_LIST = /^[0-9a-f]{8}\.r\d+$/;

function bytesText(bytes: Uint8Array | null): string {
  return bytes === null ? '' : bytesToFileText(bytes);
}

/**
 * docs/PRD-OpenSSL.md — la porte Linux du moteur `openssl`.
 *
 * Avant ce fichier, `dpkg -l openssl` annonçait le paquet installé et
 * le binaire n'existait pas : une machine affirmait disposer d'un outil
 * absent. `binaryPath` le déclare comme n'importe quel autre exécutable,
 * de sorte que `rm /usr/bin/openssl` le fasse disparaître pour de bon.
 */

function linuxOpenSslHost(ctx: LinuxCommandContext, stdin?: string): OpenSslHost {
  const vfs = ctx.executor.vfs;
  const actor = ctx.executor.currentPathActor();
  const at = (p: string) => vfs.path(p, ctx.executor.getCwd(), actor);
  const refusalOf = (check: () => unknown): Errno | null => {
    try { check(); return null; } catch (error) {
      if (error instanceof PathError) return error.reason;
      throw error;
    }
  };
  const writeErrno = (p: string): Errno | null => {
    const refusal = ctx.executor.writeRefusal(at(p).named);
    return refusal === null ? null : errnoName(errnoNumberOfText(refusal) ?? errnoNumber('EIO'));
  };
  const readErrno = (p: string): Errno | null => refusalOf(() => at(p).assertReadable()) ?? (at(p).isDirectory() ? 'EISDIR' : null);
  return {
    readFile: (p) => (readErrno(p) === null ? vfs.readFile(at(p).value) : null),
    readErrno,
    trustAnchors: () => ctx.tlsTrustAnchors,
    certificateDirectory: (p) => {
      const texts = (pattern: RegExp): string[] => (vfs.listDirectory(at(p).value) ?? [])
        .filter(({ name }) => pattern.test(name) && readErrno(`${p}/${name}`) === null).map(({ name }) => vfs.readFile(`${at(p).value}/${name}`) ?? '');
      return { certificates: texts(HASHED_CERTIFICATE).flatMap(pemToCertChain), lists: texts(HASHED_LIST).flatMap(pemToCrls) };
    },
    rehashFiles: rehashDirectoryOf(vfs, (p) => at(p).value, (p) => at(p).isWritableDir()),
    ensureDirectory: (p) => { if (!at(p).exists()) vfs.mkdirp(at(p).value, 0o755, actor.uid, actor.gid); },
    writeErrno,
    writeFile: (p, contenu, ownerOnly = false) => writeErrno(p) === null && vfs.writeFile(
      at(p).value, contenu, actor.uid, actor.gid, ctx.executor.getUmask() | (ownerOnly ? 0o077 : 0),
      false, undefined, false, actor.gids,
    ),
    fileExists: (p) => readErrno(p) === null,
    now: () => ctx.executor.simulatedDate().getTime(),
    randomBytes: (n) => {
      const out = new Uint8Array(n);
      for (let i = 0; i < n; i++) out[i] = Math.floor(Math.random() * 256);
      return out;
    },
    stdin: () => stdin ?? null,
    // §P7 : le verdict d'une vraie connexion, par la même porte que
    // `nc` et `nmap` — `EndHost.tcpConnectOutcome`, synchrone parce que
    // la livraison de trames l'est dans ce simulateur.
    tcpConnect: (ip, port) => ctx.net.tcpConnectOutcome(ip, port),
    tlsPeerCertificate: (ip, port, options) => probeTlsPeer(ctx.net.getTcpStack(), ip, port, options),
    servicePort: (name) => ctx.executor.resolveServicePort(name, 'tcp'),
    ownsAddress: (address) => {
      const v4 = IPAddress.tryParse(address);
      const v6 = v4 === null ? IPv6Address.tryParse(address) : null;
      return v4 !== null ? v4.isLoopback() || ctx.net.isLocalAddress(v4) : v6 !== null && (v6.isLoopback() || ctx.net.isLocalAddress6(v6));
    },
    httpGet: (ip, port, path, headers) => {
      const request = createRequest('GET', path);
      for (const [name, value] of Object.entries(headers)) request.headers.set(name, value);
      const session = new Http1ClientSession(ctx.net.getTcpStack(), ip, port);
      const result = session.send(request);
      session.close();
      if (result.ok === false || !result.response) return { ok: false };
      return { ok: true, status: result.response.statusCode ?? 0, reason: result.response.reasonPhrase ?? '', body: bytesText(result.response.body) };
    },
    httpPost: (ip, port, path, body, headers, secure) => {
      const request = createRequest('POST', path);
      request.headers.set('Host', `${ip}:${port}`);
      for (const [name, value] of Object.entries(headers)) request.headers.set(name, value);
      const payload = fileTextToBytes(body);
      request.headers.set('Content-Length', String(payload.length));
      request.body = payload;
      const session = secure === true
        ? new HttpsClientSession(ctx.net.getTcpStack(), ip, port, { verifier: new CertificateVerifier({ trustAnchors: [] }), allowUntrustedPeer: true } as never)
        : new Http1ClientSession(ctx.net.getTcpStack(), ip, port);
      const result = session.send(request);
      session.close();
      if (result.ok === false || !result.response) return { ok: false, reason: result.ok === false ? result.error ?? 'no response' : 'no response' };
      return { ok: true, status: result.response.statusCode ?? 0, body: bytesText(result.response.body) };
    },
    serveHttp: (port, pid, handler) => {
      const stack = ctx.net.getTcpStack();
      if (stack.listListeners().some((l) => l.localPort === port)) return false;
      const session = new Http1ServerSession(stack, port, (req) => {
        const outcome = handler(bytesText(req.body));
        const response = createResponse(outcome.status, outcome.status === 200 ? 'OK' : 'Bad Request');
        response.headers.set('Content-Type', 'application/ocsp-response');
        response.body = fileTextToBytes(outcome.body);
        return response;
      });
      session.start({ processName: 'openssl', pid });
      if (ctx.executor.listeningProcess('openssl') !== pid) return { stop: () => session.stop() };
      let served: () => void = () => undefined;
      ctx.executor.holdUnitProgram(pid, new Promise((resolve) => { served = () => resolve({ output: '', exitCode: 0 }); }));
      const forget = ctx.executor.processMgr.whenKilled(pid, () => { forget(); session.stop(); });
      return { stop: () => { forget(); session.stop(); served(); } };
    },
    processId: () => ctx.executor.listeningProcess('openssl') ?? ctx.executor.logMgr.allocatePid(),
    processor: () => ({ vendor: ctx.executor.hardware.cpu.vendor, flags: ctx.executor.hardware.cpu.flags }),
    workingDirectory: () => ctx.executor.getCwd(),
    environmentVariable: (name) => ctx.executor.commandEnvironment()[name] ?? null,
    listenTcp: (port, address, accept) => {
      try {
        const listener = ctx.net.getTcpStack().listen(port, { identity: { processName: 'openssl' }, ownerUid: actor.uid, serialAccept: true, onAccept: accept }, address ?? undefined);
        return { port: listener.localPort, acceptNext: () => ctx.net.getTcpStack().acceptNext(listener), stop: () => ctx.net.getTcpStack().closeListener(listener.localPort, listener.localIp) };
      } catch (error) {
        return /EACCES/.test(String(error)) ? 'EACCES' : 'EADDRINUSE';
      }
    },
    resolveHost: (nom) => ctx.executor.resolvedHost(nom),
    lookupFailure: (name) => ctx.executor.lookupFailure(name),
  };
}

export const opensslCommand: LinuxCommand = {
  name: 'openssl',
  package: 'openssl',
  // Malgré son nom, `needsNetworkContext: true` est la convention de ce
  // dépôt pour « dispatcher par le registre » plutôt que par un `case`
  // du switch — elle est écrite dans `Xxd.ts`, et `date`/`uname`/`bc`
  // la suivent sans toucher au réseau non plus. Avec `false`, la
  // commande était enregistrée, listée, complétée à la tabulation… et
  // répondait `command not found`.
  needsNetworkContext: true,
  binaryPath: '/usr/bin/openssl',
  complete: makeArgCompleter({
    flags: ['version', 'help', 'dgst', 'rand', 'base64', 'passwd', 'genrsa',
      'rsa', 'req', 'x509', 'verify', 'list', 'errstr', 'prime'],
  }),
  manSection: 1,
  usage: 'openssl command [ options ... ] [ parameters ... ]',
  help: `OpenSSL ${OPENSSL_VERSION} cryptography toolkit.`,
  options: [
    { flag: 'version', description: 'Display version information.' },
    { flag: 'dgst', description: 'Compute a message digest.' },
    { flag: 'enc', description: 'Symmetric encryption and base64 armour.' },
    { flag: 'genrsa', description: 'Generate an RSA private key.' },
    { flag: 'req', description: 'Create a certificate request or a self-signed certificate.' },
    { flag: 'x509', description: 'Display, convert or sign a certificate.' },
    { flag: 'verify', description: 'Verify a certificate chain.' },
  ],

  readsStdin: true,

  run(ctx: LinuxCommandContext, args: string[], stdin?: string): string {
    const r = this.runWithStatusSync!(ctx, args, stdin);
    return `${r.output}${r.stderr}`;
  },

  runWithStatusSync(ctx: LinuxCommandContext, args: string[], stdin?: string) {
    const interactive = ctx.executor.interactiveTerminal && stdin === undefined && (args[0] === 's_client' || args[0] === 's_server');
    const print = ctx.executor.interactiveOutput ?? undefined;
    const r = runOpenSsl(linuxOpenSslHost(ctx, stdin), args, { interactive, ...(print ? { print } : {}) });
    if (r.dialogue) ctx.executor.offerInteractive({ kind: 'tls-client', dialogue: r.dialogue });
    if (r.console) ctx.executor.offerInteractive({ kind: 'tls-server', console: r.console });
    return { output: r.output, exitCode: r.exitCode, stderr: r.stderr, ...(r.interleaved === undefined ? {} : { interleaved: r.interleaved }) };
  },
};
