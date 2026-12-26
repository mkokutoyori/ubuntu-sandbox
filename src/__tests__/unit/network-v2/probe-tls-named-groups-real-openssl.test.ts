/*
 * Probe - the ten named groups OpenSSL 3.0 offers by default are computed, not only named. Authorities: RFC 7748 section 5.2 and 6.2 (X448 vectors),
 * RFC 8446 section 4.2.8 and 7.4 (key_share and shared secret), RFC 7919 (ffdhe), and a real openssl on the other end of the wire in both directions.
 * Measured against the commit before (819a4363c, in a copy): 20 of the 24 cases fall, secp384r1, secp521r1, x448 and the five ffdhe groups were neither
 * offered nor accepted, and s_client announced two groups where the real one announces ten. The witnesses are x25519 and secp256r1 in both directions.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import { bytesToHex, hexToBytes } from '@/crypto/encoding';
import { x448, x448Base } from '@/crypto/ecc';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { CertificateVerifier } from '@/network/pki/CertificateVerifier';
import { TlsClientSession } from '@/network/tls/TlsClientSession';
import { realCertificate, runSimClient, startRealServer, type RealServer } from './_realOpenssl';
import { startTcpRelay, type TcpRelay } from './_tcpRelay';

const GROUPS = ['x25519', 'secp256r1', 'x448', 'secp521r1', 'secp384r1', 'ffdhe2048', 'ffdhe3072', 'ffdhe4096', 'ffdhe6144', 'ffdhe8192'] as const;
const TEMPORARY_KEYS: Readonly<Record<string, string>> = {
  x25519: 'X25519, 253 bits', secp256r1: 'ECDH, prime256v1, 256 bits', x448: 'X448, 448 bits', secp384r1: 'ECDH, secp384r1, 384 bits', secp521r1: 'ECDH, secp521r1, 521 bits',
};
const temporaryKey = (group: string): string => TEMPORARY_KEYS[group] ?? `DH, ${group.slice(5)} bits`;

let device: LinuxServer;
let relay: TcpRelay;
let real: RealServer;

function realClient(...options: string[]): Promise<string> {
  return new Promise((resolve) => {
    const child = spawn('openssl', ['s_client', '-connect', `127.0.0.1:${relay.port}`, ...options], { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stdin.end();
    child.on('close', () => resolve(out));
  });
}

beforeAll(async () => {
  device = new LinuxServer('linux-server', 'srv');
  device.powerOn();
  await device.executeCommand('mkdir -p /srv/www; echo site > /srv/www/index.html; cd /root; openssl req -x509 -newkey rsa:2048 -nodes -subj "/CN=lab.example" -keyout s.key -out s.crt 2>/dev/null');
  await device.executeCommand("printf 'server { listen 4431 ssl; root /srv/www; ssl_certificate /root/s.crt; ssl_certificate_key /root/s.key; }\\n' > /etc/nginx/conf.d/s.conf; systemctl start nginx");
  relay = await startTcpRelay(device.getTcpStack(), '127.0.0.1', 4431);
  real = await startRealServer(realCertificate('lab.example'));
}, 60000);

afterAll(() => { relay.stop(); real.stop(); });

describe('X448, RFC 7748', () => {
  it('section 5.2, first vector', () => {
    expect(bytesToHex(x448(
      hexToBytes('3d262fddf9ec8e88495266fea19a34d28882acef045104d0d1aae121700a779c984c24f8cdd78fbff44943eba368f54b29259a4f1c600ad3'),
      hexToBytes('06fce640fa3487bfda5f6cf2d5263f8aad88334cbd07437f020f08f9814dc031ddbdc38c19c6da2583fa5429db94ada18aa7a7fb4ef8a086'),
    ))).toBe('ce3e4ff95a60dc6697da1db1d85e6afbdf79b50a2412d7546d5f239fe14fbaadeb445fc66a01b0779d98223961111e21766282f73dd96b6f');
  });

  it('section 6.2, the public key of Alice', () => {
    expect(bytesToHex(x448Base(hexToBytes('9a8f4925d1519f5775cf46b04b5800d4ee9ee8bae8bc5565d498c28dd9c9baf574a9419744897391006382a6f127ab1d9ac2d8c0a598726b'))))
      .toBe('9b08f7cc31b7e3e67d22d5aea121074a273bd2b83de09c63faa73d2c22c5d9bbc836647241d953d40c5b12da88120d53177f80e532c41fa0');
  });
});

describe('a real openssl on the other end', () => {
  it.each(GROUPS)('the real client reaches the simulated nginx with %s', async (group) => {
    expect(await realClient('-tls1_3', '-groups', group)).toContain(`Server Temp Key: ${temporaryKey(group)}`);
  }, 60000);

  it.each(GROUPS)('the simulated client reaches the real server with %s', async (group) => {
    const client = new TlsClientSession({ verifier: new CertificateVerifier({ trustAnchors: [] }), allowUntrustedPeer: true, supportedGroups: [group], versions: ['1.3'] });
    const run = await runSimClient(real.port, client);
    expect(client.result).toBe('success');
    expect(client.serverTempKey).toBe(temporaryKey(group));
    expect(run.response).toContain('200 ok');
  }, 60000);

  it('the real client offers x25519 and the server asks for the group it accepts', async () => {
    await device.executeCommand("sed -i 's/root/ssl_ecdh_curve secp521r1; root/' /etc/nginx/conf.d/s.conf; nginx -s reload");
    expect(await realClient('-tls1_3')).toContain('Server Temp Key: ECDH, secp521r1, 521 bits');
    expect(await realClient('-tls1_2')).toContain('Server Temp Key: ECDH, secp521r1, 521 bits');
  }, 60000);

  it('s_client announces the ten groups in the order of OpenSSL', async () => {
    const trace = await device.executeCommand('openssl s_client -connect 127.0.0.1:4431 -trace </dev/null 2>/dev/null');
    const offered = /extension_type=supported_groups\(10\), length=\d+\n((?: {10}.*\n)+)/.exec(trace)?.[1] ?? '';
    expect([...offered.matchAll(/\((\d+)\)$/gm)].map((match) => Number(match[1]))).toEqual([29, 23, 30, 25, 24, 256, 257, 258, 259, 260]);
  });
});
