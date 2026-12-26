/**
 * OpenSSL 3.0.13 apps/s_client.c (the loop reading the terminal): unless -quiet/-ign_eof/-nocommands is given, a stdin line starting with
 * 'Q' ends the session ("DONE"), 'R' renegotiates ("RENEGOTIATING"), 'K' / 'k' send a TLS 1.3 KeyUpdate ("KEYUPDATE", the line is NOT sent as
 * data); with -quiet (which implies -ign_eof) these lines are plain application data. RFC 9112 section 2.2: a server ignores empty lines around a
 * request, so a blank line after the header block must not turn a good request into a 400.
 *
 * Measured on the base: the piped stdin was sent verbatim, so "K" reached nginx as data and the trailing blank lines gave 400: 2 of 4 cases fall
 * (K before the request, blank lines after it; the first was then written line by line, which only a keyboard does); the witness (single blank line) and the -quiet case (K is data, 400, as the real tool) pass either way.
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

const GET = 'GET / HTTP/1.1\nHost: 10.0.0.1\n\n';

describe('openssl s_client piped stdin', () => {
  it('witness: a request followed by one blank line is answered', async () => {
    const out = await (await lab()).executeCommand(`openssl s_client -connect 10.0.0.1:443 -tls1_3 2>&1 <<EOF\n${GET}EOF`);
    expect(out).toContain('HTTP/1.1 200 OK');
  });

  it('extra blank lines after the headers do not make the request a 400', async () => {
    const out = await (await lab()).executeCommand(`openssl s_client -connect 10.0.0.1:443 -tls1_3 2>&1 <<EOF\n${GET}\n\nEOF`);
    expect(out).toContain('HTTP/1.1 200 OK');
  });

  it('a K opening the piped input sends a KeyUpdate and swallows the whole read, as raw_read_stdin takes it in one piece', async () => {
    const out = await (await lab()).executeCommand(`openssl s_client -connect 10.0.0.1:443 -tls1_3 2>&1 <<EOF\nK\n${GET}EOF`);
    expect(out).toMatch(/KEYUPDATE\nDONE$/);
    expect(out).not.toContain('HTTP/1.1');
  });

  it('with -quiet the same K line is application data and the server refuses it', async () => {
    const out = await (await lab()).executeCommand(`openssl s_client -connect 10.0.0.1:443 -tls1_3 -quiet 2>&1 <<EOF\nK\n${GET}EOF`);
    expect(out).not.toContain('KEYUPDATE');
    expect(out).toContain('400 Bad Request');
  });
});
