/*
 * Probe: nginx ignored the ADDRESS of a `listen` directive. Two server blocks on `198.51.100.20:80` and `198.51.100.30:80` both answered with the
 * first one when the Host header named neither, and the TLS port presented the first certificate; `listen 198.51.100.30;` (no port) was not read.
 * Authority: nginx 1.24.0, "How nginx processes a request" and src/http/ngx_http_core_module.c / ngx_http_request.c (ngx_http_init_connection picks the
 * address configuration of the local address, then ngx_http_find_virtual_server looks the name up among the servers of THAT address; an address
 * bound exactly wins over the wildcard).
 * Discriminated with git stash on src/network: 4 of 5 fall; the witness (the name alone still selects on a wildcard listen) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

const ONE = '198.51.100.20';
const TWO = '198.51.100.30';

async function lab(blocks: readonly { name: string; listen: readonly string[] }[]) {
  const pc = new LinuxPC('linux-pc', 'PC', 0, 0);
  const srv = new LinuxServer('linux-server', 'SRV', 0, 0);
  new Cable('c').connect(pc.getPort('eth0')!, srv.getPort('eth0')!);
  for (const line of ['sudo ip link set eth0 up', 'sudo ip addr add 198.51.100.9/24 dev eth0']) await pc.executeCommand(line);
  for (const line of ['sudo ip link set eth0 up', `sudo ip addr add ${ONE}/24 dev eth0`, `sudo ip addr add ${TWO}/24 dev eth0`, 'mkdir -p /etc/ssl/private /etc/ssl/certs']) await srv.executeCommand(line);
  const config = blocks.map(({ name, listen }) => {
    const ssl = listen.some(value => value.includes('ssl'))
      ? ` ssl_certificate /etc/ssl/certs/${name}.crt;\\n ssl_certificate_key /etc/ssl/private/${name}.key;\\n` : '';
    return `server {\\n${listen.map(value => ` listen ${value};\\n`).join('')} server_name ${name}.test;\\n root /var/www/${name};\\n${ssl}}\\n`;
  }).join('');
  for (const { name } of blocks) {
    await srv.executeCommand(`mkdir -p /var/www/${name}`);
    await srv.executeCommand(`printf 'page-${name}' > /var/www/${name}/index.html`);
    await srv.executeCommand(`openssl req -x509 -newkey rsa:1024 -keyout /etc/ssl/private/${name}.key -out /etc/ssl/certs/${name}.crt -days 9 -nodes -subj "/CN=${name}"`);
  }
  await srv.executeCommand(`sh -c 'printf "${config}" > /etc/nginx/sites-available/default'`);
  await srv.executeCommand('systemctl restart nginx');
  return (line: string) => pc.executeCommand(line);
}

describe('nginx picks the server of the address the client reached', () => {
  it('witness: on a wildcard listen the name selects, and the first block answers an unknown name', async () => {
    const run = await lab([{ name: 'un', listen: ['80'] }, { name: 'deux', listen: ['80'] }]);
    expect(await run(`curl -s -H "Host: deux.test" http://${ONE}/`)).toBe('page-deux');
    expect(await run(`curl -s http://${TWO}/`)).toBe('page-un');
  });

  it('two addresses on one port serve two sites', async () => {
    const run = await lab([{ name: 'un', listen: [`${ONE}:80`] }, { name: 'deux', listen: [`${TWO}:80`] }]);
    expect(await run(`curl -s http://${ONE}/`)).toBe('page-un');
    expect(await run(`curl -s http://${TWO}/`)).toBe('page-deux');
    expect(await run(`curl -s -H "Host: un.test" http://${TWO}/`)).toBe('page-deux');
  });

  it('an exact address wins over the wildcard, which keeps the others', async () => {
    const run = await lab([{ name: 'un', listen: ['80'] }, { name: 'deux', listen: [`${TWO}:80`] }]);
    expect(await run(`curl -s http://${ONE}/`)).toBe('page-un');
    expect(await run(`curl -s http://${TWO}/`)).toBe('page-deux');
  });

  it('an address without a port means port 80', async () => {
    const run = await lab([{ name: 'un', listen: ['80'] }, { name: 'deux', listen: [TWO] }]);
    expect(await run(`curl -s http://${TWO}/`)).toBe('page-deux');
  });

  it('without a server name in the handshake, the certificate is the one of the address', async () => {
    const run = await lab([{ name: 'un', listen: [`${ONE}:443 ssl`] }, { name: 'deux', listen: [`${TWO}:443 ssl`] }]);
    expect(await run(`curl -skv https://${ONE}/ 2>&1`)).toContain('subject: CN=un');
    const two = await run(`curl -skv https://${TWO}/ 2>&1`);
    expect(two).toContain('subject: CN=deux');
    expect(two).toContain('page-deux');
  });
});
