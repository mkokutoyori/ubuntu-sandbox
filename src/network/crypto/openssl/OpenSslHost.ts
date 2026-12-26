import type { Errno } from '@/network/core/Errno';
import type { TlsProtocolVersion } from '@/network/tls/legacy/legacyCipherSuites';
import type { CertificateRevocationList } from '@/network/pki/CertificateRevocationList';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import type { PkiPrivateKey } from '@/network/pki/PkiKeyPair';
import type { RehashDirectory } from './OpenSslRehash';
import type { TcpWireOutcome } from '@/network/tcp/types';
import type { TlsProbeOptions, TlsProbeOutcome } from '@/network/tls/tlsPeerProbe';
import type { SClientDialogue } from './SClientDialogue';
/**
 * docs/PRD-OpenSSL.md §6 — le port étroit que la plateforme remplit.
 *
 * Le moteur `openssl` est séparé du `LinuxCommand` pour la même raison
 * que celui de `curl` : le jour où une seconde porte en a besoin (un
 * script de service, un test, un rôle Windows qui exporterait vers le
 * même format), elle doit pouvoir appeler le moteur sans passer par un
 * terminal.
 *
 * `randomBytes` passe par ce port plutôt que d'appeler `Math.random`
 * directement : sans cela `openssl rand` n'est pas testable et `genrsa`
 * rend une clé différente à chaque exécution du même scénario.
 */

export interface TlsPeerChannelPort {
  exchange(payload: Uint8Array): Uint8Array;
  keyUpdate(requestUpdate: boolean): void;
  renegotiate(): boolean;
  onPush(handler: (text: string) => void): void;
  shutdown(): void;
}

export interface TlsServerStatistics {
  readonly itemsInCache: number;
  readonly accepts: number;
  readonly acceptsFinished: number;
  readonly renegotiates: number;
  readonly cacheHits: number;
  readonly cacheMisses: number;
  readonly cacheSize: number;
}

export interface TlsStreamServerPort {
  send(text: string): boolean;
  sendClear(text: string): boolean;
  connectionVersion(): string | null;
  statistics(): TlsServerStatistics;
  renegotiate(requestClientCertificate: boolean): boolean;
  keyUpdate(requestUpdate: boolean): boolean;
  closeConnection(): void;
  stop(): void;
}

export interface TlsStreamServerEvents {
  accepted(): void;
  data(text: string): void;
  closed(): void;
}

export interface TlsServeSettings {
  readonly chain: readonly X509Certificate[];
  readonly privateKey: PkiPrivateKey;
  readonly protocols?: readonly TlsProtocolVersion[];
  readonly cipherList?: string;
  readonly clientAuth?: { readonly anchors: readonly X509Certificate[]; readonly required: boolean };
}

export interface OpenSslHost {
  readFile(path: string): string | null;
  writeFile(path: string, content: string, ownerOnly?: boolean): boolean;
  trustAnchors?(): readonly X509Certificate[];
  certificateDirectory?(path: string): { readonly certificates: readonly X509Certificate[]; readonly lists: readonly CertificateRevocationList[] };
  readonly rehashFiles?: RehashDirectory;
  ensureDirectory(path: string): void;
  readErrno(path: string): Errno | null;
  writeErrno(path: string): Errno | null;
  fileExists(path: string): boolean;
  /** Millisecondes depuis l'époque — l'horloge de la machine simulée. */
  now(): number;
  randomBytes(n: number): Uint8Array;
  /** L'entrée standard, quand la commande est au bout d'un tube. */
  stdin(): string | null;

  /**
   * Le verdict d'une VRAIE connexion TCP — `s_client` (§P7).
   *
   * Synchrone, et ce n'est pas une simplification : dans ce simulateur la
   * livraison de trames l'est de bout en bout, ce dont
   * `EndHost.tcpConnectOutcome` tire déjà parti pour `nc` et `nmap`. La
   * rendre asynchrone ici aurait un coût réel et invisible : le runner
   * réseau teste `runWithStatusSync` AVANT `runWithStatus`, si bien
   * qu'une commande qui déclare les deux ne verrait jamais sa version
   * asynchrone appelée — et n'en déclarer qu'une casserait
   * `sudo openssl`, qui reste sur le chemin synchrone.
   */
  tcpConnect(ip: string, port: number): TcpWireOutcome;

  /**
   * La chaine REELLEMENT presentee par le pair, obtenue en deroulant la
   * poignee de main que `HttpsClientSession` deroule deja — meme pilote
   * (`runTlsHandshakeOverSocket`), donc `s_client` et `curl` ne peuvent pas
   * decrire deux certificats differents pour le meme serveur.
   */
  tlsPeerCertificate?(
    ip: string, port: number, options: TlsProbeOptions,
  ): TlsProbeOutcome;

  servicePort?(name: string): number | null;

  ownsAddress?(address: string): boolean;

  httpGet?(
    ip: string, port: number, path: string, headers: Readonly<Record<string, string>>,
  ): { readonly ok: true; readonly status: number; readonly reason: string; readonly body: string } | { readonly ok: false };

  /**
   * Un POST HTTP/1.1 porté par de vraies trames (`openssl ocsp -url`).
   */
  httpPost?(
    ip: string, port: number, path: string, body: string, headers: Readonly<Record<string, string>>, secure?: boolean,
  ): { readonly ok: true; readonly status: number; readonly body: string } | { readonly ok: false; readonly reason: string };

  /**
   * Ouvre une écoute HTTP qui reste ouverte après la commande (`openssl ocsp -port`).
   * `false` quand le port est pris.
   */
  serveHttp?(port: number, pid: number, handler: (body: string) => { readonly status: number; readonly body: string }): { stop(): void } | false;

  /**
   * Ouvre une écoute TLS qui reste ouverte après la commande (`openssl s_server`).
   * `false` quand le port est pris.
   */
  serveTls?(
    port: number, tls: TlsServeSettings,
    respond: (method: string, target: string) => { readonly status: number; readonly contentType: string; readonly body: string },
  ): boolean;

  serveTlsStream?(port: number, tls: TlsServeSettings, events: TlsStreamServerEvents): TlsStreamServerPort | false;

  processId?(): number;

  processor?(): { readonly vendor: string; readonly flags: readonly string[] };

  workingDirectory?(): string;

  environmentVariable?(name: string): string | null;

  /** Résolution par `/etc/hosts` — synchrone, pour la même raison. */
  resolveHost(nom: string): string | null;
}

export interface OpenSslResult {
  output: string;
  stderr: string;
  exitCode: number;
  interleaved?: string;
  raw?: boolean;
  dialogue?: SClientDialogue;
  streamServer?: TlsStreamServerPort;
}

export function ok(output = ''): OpenSslResult {
  return { output, stderr: '', exitCode: 0 };
}

export function fail(stderr: string, exitCode = 1): OpenSslResult {
  return { output: '', stderr, exitCode };
}
