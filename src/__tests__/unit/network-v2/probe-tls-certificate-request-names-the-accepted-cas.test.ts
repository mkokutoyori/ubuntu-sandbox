/**
 * RFC 8446 section 4.2.4 (certificate_authorities, extension 47) and OpenSSL 3.0 apps/s_client.c: a server that asks for a client
 * certificate lists the CAs it accepts, and s_client prints them under "Acceptable client certificate CA names".
 * nginx `ssl_client_certificate` is the source of that list.
 * (The names travel as DER X.501 Name, the encoding the real openssl client of tls-real-openssl-interop-probe parses.)
 *
 * Measured on the base: the CertificateRequest carried no CA list and s_client always printed "No client certificate CA names sent"
 * (1 of 2 cases falls; the witness, a server that does not ask for a certificate, passes either way).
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

async function lab(askForCertificate: boolean) {
  const sw = new GenericSwitch('switch-generic', 'sw', 8, 0, 0);
  const server = new LinuxServer('linux-server', 'S', 0, 0);
  const client = new LinuxPC('linux-pc', 'C', 0, 0);
  new Cable('1').connect(server.getPorts()[0], sw.getPorts()[0]);
  new Cable('2').connect(client.getPorts()[0], sw.getPorts()[1]);
  server.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), new SubnetMask('255.255.255.0'));
  client.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), new SubnetMask('255.255.255.0'));
  const verify = askForCertificate ? ' ssl_client_certificate /etc/ssl/lab/ca.pem;\\n ssl_verify_client on;\\n' : '';
  for (const line of [
    'mkdir -p /etc/ssl/lab',
    'openssl req -x509 -newkey rsa:2048 -nodes -keyout /etc/ssl/lab/ca.key -out /etc/ssl/lab/ca.pem -days 30 -subj "/CN=Lab Root CA" -addext "basicConstraints=critical,CA:TRUE"',
    'openssl req -x509 -newkey rsa:2048 -nodes -keyout /etc/ssl/lab/s.key -out /etc/ssl/lab/s.crt -days 30 -subj "/CN=s.local"',
    `printf 'server {\\n listen 443 ssl;\\n ssl_certificate /etc/ssl/lab/s.crt;\\n ssl_certificate_key /etc/ssl/lab/s.key;\\n${verify} location / { return 200 "ok"; }\\n}\\n' > /etc/nginx/conf.d/tls.conf`,
    'systemctl restart nginx',
  ]) await server.executeCommand(line);
  return client;
}

describe('TLS 1.3 CertificateRequest', () => {
  it('witness: a server that does not ask sends no CA names', async () => {
    const client = await lab(false);
    expect(await client.executeCommand('openssl s_client -connect 10.0.0.1:443 </dev/null 2>&1')).toContain('No client certificate CA names sent');
  });

  it('lists the accepted CA under Acceptable client certificate CA names', async () => {
    const client = await lab(true);
    const out = await client.executeCommand('openssl s_client -connect 10.0.0.1:443 </dev/null 2>&1');
    expect(out).toContain('Acceptable client certificate CA names');
    expect(out).toContain('CN = Lab Root CA');
  });
});
