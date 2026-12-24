/**
 * OpenSSL 3.0.13 `s_client -groups`/`-curves` (apps/lib/s_cb.c config_ctx, ssl/t1_lib.c gid_cb): an unknown name fails the whole command with
 * "Call to SSL_CONF_cmd(-curves, X) failed" and "group 'X' cannot be set"; a known list is what the client offers, so the handshake uses it.
 * OpenSSL 3.0 has no hybrid post-quantum group (X25519Kyber768 / X25519MLKEM768 arrived in 3.5): refusing them is the right answer.
 *
 * Measured on the base: the option was read and ignored (the handshake went on with the default groups): 2 of 3 cases fall;
 * the witness (no -groups) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { IPAddress, SubnetMask, resetCounters, MACAddress } from '@/network/core/types';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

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
  return client;
}

describe('openssl s_client -groups', () => {
  it('witness: without the option the handshake completes with X25519', async () => {
    const client = await lab();
    expect(await client.executeCommand('openssl s_client -connect 10.0.0.1:443 </dev/null 2>&1')).toContain('Server Temp Key: X25519');
  });

  it('refuses a group OpenSSL 3.0 does not know, post-quantum ones included', async () => {
    const client = await lab();
    const out = await client.executeCommand('openssl s_client -connect 10.0.0.1:443 -groups X25519MLKEM768 </dev/null 2>&1');
    expect(out).toContain('Call to SSL_CONF_cmd(-groups, X25519MLKEM768) failed');
    expect(out).toContain("group 'X25519MLKEM768' cannot be set");
    expect(out).not.toContain('CONNECTED');
  });

  it('offers only the listed group', async () => {
    const client = await lab();
    const out = await client.executeCommand('openssl s_client -connect 10.0.0.1:443 -groups secp256r1 </dev/null 2>&1');
    expect(out).toMatch(/Server Temp Key: ECDH, (P-256|prime256v1)/);
  });
});
