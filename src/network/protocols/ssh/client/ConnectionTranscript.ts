import { bytesToBase64 } from '@/crypto/encoding';
import { describeHostCertificate } from '../certificate/SshCertificate';
import { SshFingerprint } from '../SshFingerprint';
import { OPENSSH_UBUNTU_CLIENT_VERSION, OPENSSH_WINDOWS_CLIENT_VERSION, opensshIdentificationFor, SSH_SERVER_IDENTIFICATION } from '../serverIdentification';
import type { SshSession } from '../session/SshSession';

export interface VerboseClient {
  readonly version: string;
  readonly configuration: readonly string[];
  readonly identification: string;
}

export interface VerboseConnection {
  readonly host: string;
  readonly address: string;
  readonly port: number;
  readonly method: string | undefined;
  readonly serverHostKey: { readonly algorithm: string; readonly fingerprint: string; readonly certificate?: string } | null;
  readonly negotiated?: SshSession['negotiated'];
  readonly peerIdentification?: string | null;
  readonly authTrace?: readonly string[];
}

export const UBUNTU_CLIENT: VerboseClient = {
  version: OPENSSH_UBUNTU_CLIENT_VERSION,
  configuration: [
    'debug1: Reading configuration data /etc/ssh/ssh_config',
    'debug1: /etc/ssh/ssh_config line 19: include /etc/ssh/ssh_config.d/*.conf matched no files',
    'debug1: /etc/ssh/ssh_config line 21: Applying options for *',
  ],
  identification: SSH_SERVER_IDENTIFICATION,
};

export function windowsClient(configurationFiles: readonly string[]): VerboseClient {
  return {
    version: OPENSSH_WINDOWS_CLIENT_VERSION,
    configuration: configurationFiles.map((path) => `debug1: Reading configuration data ${path.replace(/\\/g, '\\\\')}`),
    identification: opensshIdentificationFor('windows'),
  };
}

function serverHostKeyOf(
  session: SshSession, zoneOffset: (atMs: number) => number,
): { algorithm: string; fingerprint: string; certificate?: string } | null {
  const blob = session.serverHostKeyBlob;
  if (blob === null || blob.length < 4) return null;
  const length = (blob[0] << 24) | (blob[1] << 16) | (blob[2] << 8) | blob[3];
  const algorithm = String.fromCharCode(...blob.slice(4, 4 + length));
  const certificate = session.serverHostCertificate;
  const key = { algorithm, fingerprint: SshFingerprint.fromPublicKey(bytesToBase64(blob)).toString() };
  return certificate === null ? key : { ...key, certificate: describeHostCertificate(certificate, zoneOffset) };
}

export function verboseConnectionOf(
  session: SshSession, endpoint: { readonly host: string; readonly address: string; readonly port: number }, zoneOffset: (atMs: number) => number,
): VerboseConnection {
  return {
    ...endpoint, method: session.authenticatedMethod ?? undefined, serverHostKey: serverHostKeyOf(session, zoneOffset),
    negotiated: session.negotiated, peerIdentification: session.serverIdentification, authTrace: session.authTrace,
  };
}

export function verboseTranscript(success: VerboseConnection, authenticated = true, client: VerboseClient = UBUNTU_CLIENT): string {
  const lines = [
    client.version,
    ...client.configuration,
    `debug1: Connecting to ${success.host} [${success.address}] port ${success.port}.`,
    'debug1: Connection established.',
    `debug1: Local version string ${client.identification}`,
  ];
  const remote = success.peerIdentification ?? null;
  if (remote !== null) {
    const match = /^SSH-([^-]+)-(.*)$/.exec(remote);
    if (match !== null) lines.push(`debug1: Remote protocol version ${match[1]}, remote software version ${match[2]}`);
  }
  const negotiated = success.negotiated ?? null;
  if (negotiated !== null) {
    lines.push(`debug1: kex: algorithm: ${negotiated.kex}`);
    lines.push(`debug1: kex: host key algorithm: ${negotiated.hostKey}`);
    lines.push(`debug1: kex: server->client cipher: ${negotiated.encryptionServerToClient} MAC: ${negotiated.macServerToClient ?? '<implicit>'} compression: ${negotiated.compressionServerToClient}`);
    lines.push(`debug1: kex: client->server cipher: ${negotiated.encryptionClientToServer} MAC: ${negotiated.macClientToServer ?? '<implicit>'} compression: ${negotiated.compressionClientToServer}`);
  }
  if (success.serverHostKey !== null) {
    lines.push(success.serverHostKey.certificate === undefined
      ? `debug1: Server host key: ${success.serverHostKey.algorithm} ${success.serverHostKey.fingerprint}`
      : `debug1: Server host certificate: ${success.serverHostKey.certificate}`);
  }
  lines.push(...(success.authTrace ?? []));
  if (!authenticated) return `${lines.join('\n')}\n`;
  lines.push(`debug1: Authentication succeeded (${success.method ?? 'password'}).`);
  lines.push(`Authenticated to ${success.host} ([${success.address}]:${success.port}) using "${success.method ?? 'password'}".`);
  return `${lines.join('\n')}\n`;
}
