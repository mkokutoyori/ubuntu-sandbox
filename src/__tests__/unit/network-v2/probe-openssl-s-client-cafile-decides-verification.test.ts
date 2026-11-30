/**
 * `openssl s_client -CAfile ca.pem` adds the file to the trust store the peer chain is verified against (OpenSSL 3.0 apps/s_client.c,
 * setup_verify). `-CAfile` was read and displayed but never handed to the wire verifier, so a leaf signed by a private CA stayed
 * "unable to get local issuer certificate" whatever the file held.
 *
 * Measured on the base: 1 of 3 cases falls (the CA-signed leaf with -CAfile). The witness (the same server without -CAfile is refused
 * with code 20) and the wrong-CA case (a CA file that did not sign the leaf is refused) pass either way and bound the fixed case.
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
  const lines = [
    'mkdir -p /etc/ssl/lab',
    'openssl req -x509 -newkey rsa:2048 -nodes -keyout /etc/ssl/lab/ca.key -out /etc/ssl/lab/ca.pem -days 3650 -subj "/CN=Lab Root CA" -addext "basicConstraints=critical,CA:TRUE" -addext "keyUsage=critical,keyCertSign,cRLSign"',
    'openssl req -x509 -newkey rsa:2048 -nodes -keyout /etc/ssl/lab/other.key -out /etc/ssl/lab/other.pem -days 3650 -subj "/CN=Other CA" -addext "basicConstraints=critical,CA:TRUE"',
    'openssl req -newkey rsa:2048 -nodes -keyout /etc/ssl/lab/s.key -out /etc/ssl/lab/s.csr -subj "/CN=s.local"',
    `printf 'subjectAltName=DNS:s.local,IP:10.0.0.1\\nbasicConstraints=CA:FALSE\\n' > /etc/ssl/lab/leaf.ext`,
    'openssl x509 -req -in /etc/ssl/lab/s.csr -CA /etc/ssl/lab/ca.pem -CAkey /etc/ssl/lab/ca.key -CAcreateserial -out /etc/ssl/lab/s.crt -days 365 -extfile /etc/ssl/lab/leaf.ext',
    `printf 'server {\\n listen 443 ssl;\\n ssl_certificate /etc/ssl/lab/s.crt;\\n ssl_certificate_key /etc/ssl/lab/s.key;\\n location / { return 200 "ok"; }\\n}\\n' > /etc/nginx/conf.d/tls.conf`,
    'systemctl restart nginx',
  ];
  for (const line of lines) await server.executeCommand(line);
  for (const name of ['ca', 'other']) {
    const pem = (await server.executeCommand(`cat /etc/ssl/lab/${name}.pem`)).trim();
    await client.executeCommand('sudo mkdir -p /etc/ssl/lab');
    await client.executeCommand(`sudo tee /etc/ssl/lab/${name}.pem > /dev/null <<'EOF'\n${pem}\nEOF`);
  }
  return client;
}

describe('openssl s_client -CAfile', () => {
  it('witness: without a CA file the private CA is not trusted', async () => {
    const client = await lab();
    expect(await client.executeCommand('openssl s_client -connect 10.0.0.1:443 </dev/null 2>&1')).toContain('Verify return code: 20 (unable to get local issuer certificate)');
  });

  it('trusts a leaf signed by the CA in the file', async () => {
    const client = await lab();
    expect(await client.executeCommand('openssl s_client -connect 10.0.0.1:443 -CAfile /etc/ssl/lab/ca.pem </dev/null 2>&1')).toContain('Verify return code: 0 (ok)');
  });

  it('still refuses when the file holds another CA', async () => {
    const client = await lab();
    expect(await client.executeCommand('openssl s_client -connect 10.0.0.1:443 -CAfile /etc/ssl/lab/other.pem </dev/null 2>&1')).toContain('Verify return code: 20');
  });
});
