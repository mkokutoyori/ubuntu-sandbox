/*
 * Reference: nginx release-1.24.0 src/http/modules/ngx_http_limit_req_module.c (limit_req_zone: key, zone=name:size with the 8-page minimum, rate=Nr/s or Nr/m stored in thousandths,
 * the "invalid rate", "invalid zone size", "zone ... is too small", "invalid burst value", "invalid delay value", "must have "zone" parameter" refusals, "zero size shared memory zone"
 * for a zone limit_req names and nobody defines; limit_req: burst= and nodelay/delay= scaled by 1000; limit_req_status bounded to 400..599, default 503; limit_req_log_level
 * info|notice|warn|error with the delay level one step below; limit_req_dry_run; the leaky bucket of ngx_http_limit_req_lookup: excess = previous - rate*elapsed/1000 + 1000,
 * rejected when it exceeds the burst, delayed by (excess - delay) * 1000 / rate when it exceeds delay; the error-log text "limiting requests[, dry run], excess: N.NNN by zone "z""),
 * run in the preaccess phase, before auth_basic. $binary_remote_addr is the four address bytes. Delays advance the simulated clock (PathClock.wait). Mesure: the
 * excess is computed from the simulated clock, so a test that needs "within one second" and "after one second" uses `sleep`, which advances it.
 * Before this change limit_req and limit_req_zone were refused as "known but unsupported", so battery 03 case 136 started an invented unit "nginx-ratelimited".
 *
 * Measured against the commit before (git stash push -- src/network): 11 cases, 11 fall, 0 pass either way: a limit that is refused at configuration time leaves nothing to witness;
 * the in-lab witness is the first request of each case, asserted as 200 inside the same case.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { MACAddress, resetCounters } from '@/network/core/types';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { Cable } from '@/network/hardware/Cable';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance(); Logger.clear();
});

async function lab(zone: string, location: string) {
  const client = new LinuxPC('linux-pc', 'PC1');
  const server = new LinuxServer('linux-server', 'WEB1');
  client.powerOn();
  server.powerOn();
  new Cable('c1').connect(client.getPort('eth0')!, server.getPort('eth0')!);
  await client.executeCommand('sudo ip link set eth0 up');
  await client.executeCommand('sudo ip addr add 10.0.9.1/24 dev eth0');
  await server.executeCommand('sudo ip link set eth0 up');
  await server.executeCommand('sudo ip addr add 10.0.9.2/24 dev eth0');
  await server.executeCommand('mkdir -p /var/www/html/login');
  await server.executeCommand('echo ok > /var/www/html/login/index.html');
  await server.executeCommand(`printf '${zone}\\n' > /etc/nginx/conf.d/limit.conf`);
  await server.executeCommand(`printf 'server {\\n  listen 80 default_server;\\n  location /login/ {\\n${location}\\n  }\\n}\\n' > /etc/nginx/sites-enabled/default`);
  const started = await server.executeCommand('systemctl start nginx; journalctl -u nginx --no-pager');
  const hit = (headers = ''): Promise<string> => client.executeCommand(`curl -s -o /dev/null -w "%{http_code}" ${headers} http://10.0.9.2/login/`);
  return { client, server, started, hit };
}

const ZONE = 'limit_req_zone $binary_remote_addr zone=one:10m rate=1r/s;';

describe('the bucket', () => {
  it('the first request passes and a second one inside the same second is 503, logged with its excess', async () => {
    const { server, hit } = await lab(ZONE, '    limit_req zone=one;');
    expect(await hit()).toBe('200');
    expect(await hit()).toBe('503');
    expect(await server.executeCommand('cat /var/log/nginx/error.log')).toMatch(/\[error\] \d+#\d+: \*\d+ limiting requests, excess: [01]\.\d{3} by zone "one", client: 10\.0\.9\.1, server: , request: "GET \/login\/ HTTP\/1\.1"/);
  });

  it('limit_req_status 429 is the status of the rejection', async () => {
    const { hit } = await lab(ZONE, '    limit_req zone=one;\n    limit_req_status 429;');
    expect(await hit()).toBe('200');
    expect(await hit()).toBe('429');
  });

  it('after a second the bucket has drained', async () => {
    const { client, hit } = await lab(ZONE, '    limit_req zone=one;');
    expect(await hit()).toBe('200');
    expect(await hit()).toBe('503');
    await client.executeCommand('sleep 1.1');
    expect(await hit()).toBe('200');
  });

  it('burst=2 nodelay lets three requests in and rejects the fourth', async () => {
    const { hit } = await lab(ZONE, '    limit_req zone=one burst=2 nodelay;');
    expect([await hit(), await hit(), await hit(), await hit()]).toEqual(['200', '200', '200', '503']);
  });

  it('burst without nodelay delays the excess instead of rejecting it, and logs nothing at the default level', async () => {
    const { server, hit } = await lab(ZONE, '    limit_req zone=one burst=2;');
    expect([await hit(), await hit(), await hit()]).toEqual(['200', '200', '200']);
    expect(await server.executeCommand('cat /var/log/nginx/error.log')).not.toContain('delaying request');
  });

  it('limit_req_dry_run answers 200 and logs the rejection it would have made', async () => {
    const { server, hit } = await lab(ZONE, '    limit_req zone=one;\n    limit_req_dry_run on;');
    expect(await hit()).toBe('200');
    expect(await hit()).toBe('200');
    expect(await server.executeCommand('cat /var/log/nginx/error.log')).toContain('limiting requests, dry run, excess:');
  });

  it('each key has its own bucket and an empty key is not limited', async () => {
    const { hit } = await lab('limit_req_zone $http_x_key zone=one:10m rate=1r/s;', '    limit_req zone=one;');
    expect(await hit('-H "X-Key: a"')).toBe('200');
    expect(await hit('-H "X-Key: b"')).toBe('200');
    expect(await hit('-H "X-Key: a"')).toBe('503');
    expect([await hit(), await hit(), await hit()]).toEqual(['200', '200', '200']);
  });

  it('rate=1r/m is 16 thousandths per second in nginx integer arithmetic, so the bucket drains after 62.5 s, not 60', async () => {
    const { client, hit } = await lab('limit_req_zone $binary_remote_addr zone=one:10m rate=1r/m;', '    limit_req zone=one;');
    expect(await hit()).toBe('200');
    await client.executeCommand('sleep 30');
    expect(await hit()).toBe('503');
    await client.executeCommand('sleep 31');
    expect(await hit()).toBe('503');
    await client.executeCommand('sleep 2');
    expect(await hit()).toBe('200');
  });
});

describe('configuration errors', () => {
  it('a zone nobody defines is "zero size shared memory zone"', async () => {
    const { started } = await lab('', '    limit_req zone=nope;');
    expect(started).toContain('zero size shared memory zone "nope"');
  });

  it('a bad rate, a tiny zone and a bad burst are refused with the nginx wording', async () => {
    expect((await lab('limit_req_zone $binary_remote_addr zone=one:10m rate=0r/s;', '    limit_req zone=one;')).started).toContain('invalid rate "rate=0r/s"');
    expect((await lab('limit_req_zone $binary_remote_addr zone=one:1k rate=1r/s;', '    limit_req zone=one;')).started).toContain('zone "zone=one:1k" is too small');
    expect((await lab(ZONE, '    limit_req zone=one burst=0;')).started).toContain('invalid burst value "burst=0"');
  });

  it('limit_req_status outside 400..599 and limit_req_zone outside http are refused', async () => {
    expect((await lab(ZONE, '    limit_req zone=one;\n    limit_req_status 200;')).started).toContain('value must be between 400 and 599');
    expect((await lab(ZONE, '    limit_req_zone $binary_remote_addr zone=two:10m rate=1r/s;')).started).toContain('"limit_req_zone" directive is not allowed here');
  });
});
