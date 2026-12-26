/**
 * Ubuntu's OpenSSL 3.0 is built without SSLv3: `s_client -ssl3` is not an option (apps/s_client.c guards it with
 * OPENSSL_NO_SSL3; the generic path prints "s_client: Unknown option: -ssl3" then "s_client: Use -help for summary.").
 *
 * Measured on the base: the flag was accepted and ignored, the handshake went on in TLS 1.3 (1 of 2 cases falls; the
 * witness, a plain s_client against the same server, passes either way and proves the server answers).
 *
 * `-quiet` (apps/s_client.c: c_quiet suppresses the certificate, handshake and session report) was ignored: the full report
 * was printed. 1 more case, falls on the base.
 *
 * `-reconnect` (apps/s_client.c: reconnect = 5; each round prints "drop connection and then reconnect", reconnects with the same session and
 * prints the short report, "Reused" when the session was resumed) was ignored: 2 more cases, fall on the base.
 * In TLS 1.3 the real client shuts the connection down before reading the ticket, so all six handshakes are full ones (measured against 3.0.13).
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

describe('openssl s_client -ssl3', () => {
  it('witness: the server completes a TLS handshake', async () => {
    const client = await lab();
    expect(await client.executeCommand('openssl s_client -connect 10.0.0.1:443 </dev/null 2>&1')).toContain('New, TLSv1.3');
  });

  it('is refused as an unknown option', async () => {
    const client = await lab();
    const out = await client.executeCommand('openssl s_client -connect 10.0.0.1:443 -ssl3 </dev/null 2>&1');
    expect(out).toContain('s_client: Unknown option: -ssl3');
    expect(out).not.toContain('New, TLSv1');
  });

  it('-quiet prints only what the server sent, none of the handshake report', async () => {
    const client = await lab();
    const out = await client.executeCommand('openssl s_client -connect 10.0.0.1:443 -quiet <<EOF\nGET / HTTP/1.1\nHost: s.local\nConnection: close\n\nEOF');
    expect(out).toContain('HTTP/1.1 200 OK');
    expect(out).not.toContain('Certificate chain');
    expect(out).not.toContain('SSL handshake has read');
  });

  it('-reconnect drops and remakes the connection five times, a TLS 1.3 session starting anew: its ticket is never read', async () => {
    const client = await lab();
    const out = await client.executeCommand('openssl s_client -connect 10.0.0.1:443 -reconnect </dev/null 2>&1');
    expect(out.match(/drop connection and then reconnect/g)).toHaveLength(5);
    expect(out.match(/New, TLSv1\.3/g)).toHaveLength(6);
  });

  it('-reconnect resumes a TLS 1.2 session too', async () => {
    const client = await lab();
    const out = await client.executeCommand('openssl s_client -connect 10.0.0.1:443 -tls1_2 -reconnect </dev/null 2>&1');
    expect(out.match(/Reused, TLSv1\.2/g)).toHaveLength(5);
  });
});
