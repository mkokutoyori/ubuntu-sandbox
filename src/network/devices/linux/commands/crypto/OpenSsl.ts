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
import { TlsServerChannel } from '@/network/tls/TlsServerChannel';
import { TlsServerSession } from '@/network/tls/TlsServerSession';
import { HttpsServerSession } from '@/network/http/https/HttpsServerSession';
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
    writeErrno: (p) => (at(p).isDirectory() ? 'EISDIR' : refusalOf(() => at(p).assertWritable())),
    writeFile: (p, contenu, ownerOnly = false) => refusalOf(() => at(p).assertWritable()) === null && vfs.writeFile(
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
    tlsPeerCertificate: (ip, port, servername, options) => {
      const sonde = probeTlsPeer(ctx.net.getTcpStack(), ip, port, {
        servername, ...options, trustAnchors: [...ctx.tlsTrustAnchors, ...(options?.trustAnchors ?? [])],
      });
      if (!sonde.ok) return { ok: false, reason: sonde.reason ?? 'handshake failed', alert: sonde.alert ?? null, bytesRead: sonde.bytesRead ?? 0, bytesWritten: sonde.bytesWritten ?? 0 };
      return {
        ok: true, certificate: sonde.certificate,
        cipherSuite: sonde.cipherSuite, protocolVersion: sonde.protocolVersion ?? null, verified: sonde.verified,
        staple: sonde.staple ?? null,
        ...(sonde.received ? { received: sonde.received } : {}),
        ...(sonde.chain ? { chain: sonde.chain } : {}),
        ...(sonde.details ? { details: sonde.details } : {}),
        ...(sonde.channel ? { channel: sonde.channel } : {}),
      };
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
      return { stop: () => session.stop() };
    },
    processId: () => ctx.executor.logMgr.allocatePid(),
    processor: () => ({ vendor: ctx.executor.hardware.cpu.vendor, flags: ctx.executor.hardware.cpu.flags }),
    workingDirectory: () => ctx.executor.getCwd(),
    environmentVariable: (name) => ctx.executor.commandEnvironment()[name] ?? null,
    serveTlsStream: (port, tls, events) => {
      const stack = ctx.net.getTcpStack();
      if (stack.listListeners().some((l) => l.localPort === port)) return false;
      let current: TlsServerChannel | null = null;
      const counters = { accepts: 0, finished: 0, renegotiates: 0, hits: 0, misses: 0 };
      const settle = (channel: TlsServerChannel): void => {
        counters.renegotiates += channel.session.renegotiations;
        if (channel.session.sessionReused) counters.hits++;
        else if (channel.session.resumptionMissed) counters.misses++;
      };
      const config = {
        serverCert: tls.chain[0], serverChain: tls.chain.slice(1), serverPrivateKey: tls.privateKey,
        ...(tls.protocols ? { protocols: tls.protocols } : {}),
        ...(tls.cipherList ? { cipherList: tls.cipherList } : {}),
        ...(tls.clientAuth ? {
          requestClientCert: true,
          verifier: new CertificateVerifier({ trustAnchors: tls.clientAuth.anchors, clock: () => stack.nowMs() }),
          clientCertPolicy: tls.clientAuth.required ? 'strict' as const : 'optional' as const,
        } : {}),
      };
      stack.listen(port, {
        identity: { processName: 'openssl' },
        onAccept: (socket) => {
          counters.accepts++;
          const channel: TlsServerChannel = new TlsServerChannel(socket, new TlsServerSession(config as never), {
            onHandshakeComplete: () => { counters.finished++; events.accepted(); },
            onData: (bytes) => events.data(bytesText(bytes)),
          });
          current = channel;
          socket.onClose(() => {
            if (current === channel) current = null;
            settle(channel);
            events.closed();
          });
        },
      });
      return {
        send: (text) => { if (current === null || current.session.result !== 'accept') return false; current.write(fileTextToBytes(text)); return true; },
        sendClear: (text) => { if (current === null) return false; current.writeClear(fileTextToBytes(text)); return true; },
        connectionVersion: () => (current === null ? null : current.session.negotiatedVersion),
        statistics: () => ({
          itemsInCache: 0, accepts: counters.accepts, acceptsFinished: counters.finished,
          renegotiates: counters.renegotiates + (current?.session.renegotiations ?? 0),
          cacheHits: counters.hits + (current?.session.sessionReused ? 1 : 0),
          cacheMisses: counters.misses + (current?.session.resumptionMissed ? 1 : 0),
          cacheSize: 128,
        }),
        renegotiate: (requestClientCertificate) => current !== null && current.requestRenegotiation({ requestClientCertificate }),
        keyUpdate: (requestUpdate) => {
          if (current === null || current.session.negotiatedVersion !== '1.3') return false;
          current.keyUpdate(requestUpdate);
          return true;
        },
        closeConnection: () => { current?.close(); },
        stop: () => { current?.close(); stack.closeListener(port); },
      };
    },
    serveTls: (port, tls, respond) => {
      const stack = ctx.net.getTcpStack();
      if (stack.listListeners().some((l) => l.localPort === port)) return false;
      new HttpsServerSession(stack, port, {
        serverCert: tls.chain[0], serverChain: tls.chain.slice(1), serverPrivateKey: tls.privateKey,
        ...(tls.protocols ? { protocols: tls.protocols } : {}),
        ...(tls.cipherList ? { cipherList: tls.cipherList } : {}),
        ...(tls.clientAuth ? {
          requestClientCert: true,
          verifier: new CertificateVerifier({ trustAnchors: tls.clientAuth.anchors, clock: () => stack.nowMs() }),
          clientCertPolicy: tls.clientAuth.required ? 'strict' as const : 'optional' as const,
        } : {}),
      }, (req) => {
        const outcome = respond(req.method ?? 'GET', req.target ?? '/');
        const response = createResponse(outcome.status, outcome.status === 200 ? 'ok' : 'Not Found');
        response.headers.set('Content-Type', outcome.contentType);
        response.body = fileTextToBytes(outcome.body);
        return response;
      }).start({ processName: 'openssl' });
      return true;
    },
    resolveHost: (nom) => ctx.executor.resolvedHost(nom),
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
    if (r.channel) ctx.executor.offerInteractive({ kind: 'tls-client', channel: r.channel, version: r.channelVersion ?? '1.3' });
    if (r.streamServer) ctx.executor.offerInteractive({ kind: 'tls-server', controller: r.streamServer });
    return { output: r.output, exitCode: r.exitCode, stderr: r.stderr, ...(r.interleaved === undefined ? {} : { interleaved: r.interleaved }) };
  },
};
