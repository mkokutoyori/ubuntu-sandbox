/*
 * `update-ca-certificates` left no link in /etc/ssl/certs, neither under the name of the certificate nor under its hash:
 * the trust of the machine was a private list beside the files. The trust store now IS these files.
 *
 * Authority: ca-certificates 20230311ubuntu0.22.04.1, sbin/update-ca-certificates, and `openssl rehash` 3.0.
 *
 * Measured against the commit before (e986026e2, in a worktree): 1 of the 5 cases falls, the links. The messages, the bundle
 * and the trust of the machine were already right (non-regression).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = (command: string): Promise<string> => server.executeCommand(command);
const LOCAL = '/usr/local/share/ca-certificates/maison.crt';

beforeAll(() => {
  server = new LinuxServer('linux-server', 'S', 0, 0);
  server.powerOn();
});

describe('one authority of our own', () => {
  it('is linked under its name and under its hash, and joins the bundle', async () => {
    await run(`openssl req -x509 -newkey rsa:2048 -nodes -keyout /root/k -out ${LOCAL} -subj /CN=Maison -days 30`);
    expect(await run('openssl verify -CAfile /dev/null ' + LOCAL)).toContain('error');
    expect(await run('update-ca-certificates 2>/dev/null')).toBe(
      'Updating certificates in /etc/ssl/certs...\n1 added, 0 removed; done.\nRunning hooks in /etc/ca-certificates/update.d...\ndone.');
    const hash = (await run(`openssl x509 -in ${LOCAL} -noout -hash`)).trim();
    expect(await run(`readlink /etc/ssl/certs/maison.pem /etc/ssl/certs/${hash}.0`)).toBe(`${LOCAL}\nmaison.pem`);
    expect(await run(`diff ${LOCAL} /etc/ssl/certs/ca-certificates.crt && echo pareil`)).toBe('pareil');
  });
  it('is trusted by the programs of the machine', async () => {
    expect(await run(`openssl verify ${LOCAL}`)).toContain(': OK');
  });
  it('a second run adds nothing', async () => {
    expect(await run('update-ca-certificates 2>/dev/null')).toContain('0 added, 0 removed; done.');
  });
  it('--fresh drops the links whose file is gone', async () => {
    await run(`rm ${LOCAL}`);
    expect(await run('update-ca-certificates --fresh > /dev/null 2>&1; ls /etc/ssl/certs')).toBe('ca-certificates.crt');
  });
  it('witness: the bundle was there from the start', async () => {
    expect(await run('test -e /etc/ssl/certs/ca-certificates.crt && echo oui')).toBe('oui');
  });
});
