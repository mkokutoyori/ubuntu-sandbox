/**
 * nginx 1.24.0 `listen 443 ssl http2;` (ngx_http_v2_module: ALPN h2 on that port) and curl `--http2` (libcurl with nghttp2: ALPN
 * offers h2 then http/1.1, `%{http_version}` is 2, `-i` prints `HTTP/2 200 ` with no reason phrase).
 * The HTTP/2 framing, HPACK and the TLS ALPN already existed (Http2ServerSession, HttpsClientSession); nothing selected them from nginx or curl.
 *
 * Measured on the base: the `http2` parameter of `listen` was refused ("not supported by this simulator") and `--http2` was refused
 * ("libcurl doesn't support this"): 3 of 4 cases fall. The witness (without --http2 the same server answers over HTTP/1.1) passes either way
 * once the server starts, so it is expressed on a server without the parameter.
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

async function lab(listen: string) {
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
    `printf 'server {\\n listen ${listen};\\n ssl_certificate /etc/ssl/lab/s.crt;\\n ssl_certificate_key /etc/ssl/lab/s.key;\\n location / { return 200 "ok"; }\\n}\\n' > /etc/nginx/conf.d/tls.conf`,
    'systemctl restart nginx',
  ]) await server.executeCommand(line);
  return client;
}

describe('nginx http2 and curl --http2', () => {
  it('witness: a server without the parameter answers HTTP/1.1', async () => {
    const client = await lab('443 ssl');
    expect(await client.executeCommand('curl -sk -o /dev/null -w "%{http_version}" https://10.0.0.1/')).toBe('1.1');
  });

  it('negotiates h2 for openssl s_client -alpn h2', async () => {
    const client = await lab('443 ssl http2');
    expect(await client.executeCommand('openssl s_client -connect 10.0.0.1:443 -alpn h2 </dev/null 2>&1')).toContain('ALPN protocol: h2');
  });

  it('serves the request over HTTP/2 when curl asks for it', async () => {
    const client = await lab('443 ssl http2');
    expect(await client.executeCommand('curl -sk --http2 -o /dev/null -w "%{http_version}" https://10.0.0.1/')).toBe('2');
    const shown = await client.executeCommand('curl -sk --http2 -i https://10.0.0.1/');
    expect(shown.split('\n')[0]).toBe('HTTP/2 200 ');
    expect(shown).toContain('ok');
  });

  it('falls back to HTTP/1.1 when the server does not offer h2', async () => {
    const client = await lab('443 ssl');
    expect(await client.executeCommand('curl -sk --http2 -o /dev/null -w "%{http_version}" https://10.0.0.1/')).toBe('1.1');
  });
});
