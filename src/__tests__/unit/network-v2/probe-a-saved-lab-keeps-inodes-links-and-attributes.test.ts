/*
 * Probe — a machine reopened from an exported lab has the inodes it was saved with: number, dates, hard links, access lists,
 * file capabilities.
 *
 * Measured first with AIDE, the tool whose whole job is to notice: a lab exported right after `aideinit` and reopened reported
 * 997 changed entries, because every inode number and every ctime was new; `setfacl` and `setcap` were lost, a hard link came
 * back as two files, and a log owned by `syslog` in /var/log (root:syslog 775) was not written at all, the restore creating it
 * with the rights of its owner.
 *
 * Authority: inode(7) for the fields, acl(5) and capabilities(7) for what is stored with the file.
 *
 * Discrimination (the probe run on commit 1a619634e): 6 of the 7 cases fall. The one that passes either way is the WITNESS:
 * content and mode were already restored.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import type { Equipment } from '@/network';
import { exportTopology, importTopology } from '@/store/topologySerializer';

const PREPARE = [
  'mkdir -p /srv/essai',
  'echo un > /srv/essai/a',
  'ln /srv/essai/a /srv/essai/b',
  'echo prive > /srv/essai/acl; chmod 600 /srv/essai/acl; setfacl -m u:bob:r /srv/essai/acl',
  'cp /usr/bin/ping /srv/essai/ping; setcap cap_net_raw+ep /srv/essai/ping',
  'echo ligne > /var/log/essai.log; chown syslog:adm /var/log/essai.log; chmod 640 /var/log/essai.log',
  'touch -d "2024-01-02 03:04:05" /srv/essai/vieux',
  'chmod 711 /etc/ufw',
].join('\n');

const STATE = "stat -c '%n %i %a %U %G %Y %Z' /srv/essai /srv/essai/* /etc/ufw /etc /var/log/essai.log /usr/bin/ls";

async function reopened(server: LinuxServer, moment: boolean): Promise<LinuxServer> {
  const text = JSON.stringify(exportTopology('essai', new Map<string, Equipment>([[server.id, server]]), [], moment ? { moment: 'frozen' } : {}));
  const { deviceInstances } = await importTopology(JSON.parse(text));
  return [...deviceInstances.values()][0] as LinuxServer;
}

describe('a saved lab, reopened', () => {
  let before = '';
  let copy: LinuxServer;
  let plain: LinuxServer;

  beforeAll(async () => {
    const server = new LinuxServer('linux-server', 'SRV', 0, 0);
    server.powerOn();
    await server.executeCommand('useradd -m bob');
    for (const line of PREPARE.split('\n')) expect(await server.executeCommand(line), line).toBe('');
    before = await server.executeCommand(STATE);
    plain = await reopened(server, false);
    copy = await reopened(server, true);
  }, 120_000);

  it('WITNESS: the files are there with their content and mode', async () => {
    expect(await copy.executeCommand("cat /srv/essai/a; stat -c %a /srv/essai/acl")).toMatch(/^un\n6[04]0$/);
  });

  it('keeps the inode number and the two dates of every file and directory', async () => {
    expect(await copy.executeCommand(STATE)).toBe(before);
  });

  it.each([['with', true], ['without', false]])('keeps hard links, %s the moment of the export', async (_, moment) => {
    const machine = moment ? copy : plain;
    await machine.executeCommand('echo deux >> /srv/essai/b');
    expect(await machine.executeCommand('cat /srv/essai/a; stat -c %h /srv/essai/a')).toBe('un\ndeux\n2');
  });

  it.each([['with', true], ['without', false]])('keeps access lists and file capabilities, %s the moment of the export', async (_, moment) => {
    const machine = moment ? copy : plain;
    expect(await machine.executeCommand('getfacl -c /srv/essai/acl 2>/dev/null')).toContain('user:bob:r--');
    expect(await machine.executeCommand('getcap /srv/essai/ping')).toBe('/srv/essai/ping cap_net_raw=ep');
  });

  it('keeps a log written by an account that cannot create files in /var/log', async () => {
    expect(await copy.executeCommand('cat /var/log/essai.log')).toBe('ligne');
  });
});
