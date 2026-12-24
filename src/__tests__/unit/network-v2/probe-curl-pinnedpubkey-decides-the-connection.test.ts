/**
 * curl 8.5.0 lib/vtls/vtls.c Curl_pin_peer_pubkey + lib/vtls/openssl.c: `--pinnedpubkey` is either "sha256//<base64 of the SHA-256 of the DER
 * SubjectPublicKeyInfo>[;sha256//...]" or the path of a PEM/DER public key; the peer key must equal one of them or the transfer ends with
 * "curl: (90) SSL: public key does not match pinned public key", EVEN with -k (pinning does not depend on verification). The matching hash is
 * traced as " public key hash: sha256//...". The option was refused as unknown.
 *
 * Measured on the base: the option was unknown, so every case that pins falls (3 of 4); the witness (no pin) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { IPAddress, SubnetMask, resetCounters, MACAddress } from '@/network/core/types';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { pemToCert } from '@/network/pki/pem';
import { encodeSubjectPublicKeyInfo } from '@/network/pki/der/X509Der';
import { sha256 } from '@/crypto/hash';
import { bytesToBase64 } from '@/crypto/encoding';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

async function lab() {
  const sw = new GenericSwitch('switch-generic', 'sw', 8, 0, 0);
  const server = new LinuxServer('linux-server', 'S', 0, 0);
  const client = new LinuxPC('linux-pc', 'C', 0, 0);
  new Cable('1').connect(server.getPorts()[0], sw.getPorts()[0]);
  new Cable('2').connect(client.getPorts()[0], sw.getPorts()[1]);
  server.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), new SubnetMask('255.255.255.0'));
  client.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), new SubnetMask('255.255.255.0'));
  for (const line of [
    'mkdir -p /etc/ssl/lab',
    'openssl req -x509 -newkey rsa:2048 -nodes -keyout /etc/ssl/lab/s.key -out /etc/ssl/lab/s.crt -days 30 -subj "/CN=s.local"',
    `printf 'server {\\n listen 443 ssl;\\n ssl_certificate /etc/ssl/lab/s.crt;\\n ssl_certificate_key /etc/ssl/lab/s.key;\\n location / { return 200 "ok"; }\\n}\\n' > /etc/nginx/conf.d/tls.conf`,
    'systemctl restart nginx',
  ]) await server.executeCommand(line);
  const peer = pemToCert(await server.executeCommand('cat /etc/ssl/lab/s.crt'))!;
  const spki = encodeSubjectPublicKeyInfo(peer.publicKey);
  const hash = bytesToBase64(sha256(spki));
  const pem = `-----BEGIN PUBLIC KEY-----\n${bytesToBase64(spki).replace(/(.{64})/g, '$1\n')}\n-----END PUBLIC KEY-----\n`;
  await client.executeCommand(`printf '%s' '${pem}' > /tmp/peer.pub`);
  return { client, hash };
}

describe('curl --pinnedpubkey', () => {
  it('witness: without a pin the transfer succeeds with -k', async () => {
    const { client } = await lab();
    expect((await client.executeCommand('curl -sk https://10.0.0.1/')).trim()).toBe('ok');
  });

  it('a pin that is not the peer key ends with exit 90 even with -k', async () => {
    const { client } = await lab();
    const out = await client.executeCommand('curl -k --pinnedpubkey "sha256//AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=" https://10.0.0.1/ 2>&1');
    expect(out).toContain('curl: (90) SSL: public key does not match pinned public key');
  });

  it('the hash of the peer key, alone or among others, is accepted', async () => {
    const { client, hash } = await lab();
    expect(hash).toMatch(/^[A-Za-z0-9+/]{43}=$/);
    expect((await client.executeCommand(`curl -sk --pinnedpubkey "sha256//${hash}" https://10.0.0.1/`)).trim()).toBe('ok');
    expect((await client.executeCommand(`curl -sk --pinnedpubkey "sha256//AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=;sha256//${hash}" https://10.0.0.1/`)).trim()).toBe('ok');
  });

  it('a PEM public key file is accepted when it is the peer key', async () => {
    const { client } = await lab();
    expect((await client.executeCommand('curl -sk --pinnedpubkey /tmp/peer.pub https://10.0.0.1/')).trim()).toBe('ok');
  });
});
