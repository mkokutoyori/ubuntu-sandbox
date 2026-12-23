/*
 * Probe — a lab saved when `syslog` was UID 100 still logs after the image gave it UID 104.
 *
 * Measured first: an export keeps /etc/passwd as it was, but not the files a fresh machine already has. Imported on a machine whose
 * image numbers its accounts otherwise, /var/log/syslog belonged to 104, a number nobody held, rsyslogd (UID 100) could not open it
 * and the labs of the syslog and FortiGate books stopped logging.
 *
 * Discrimination (the probe run without followSavedAccountNumbers): 1 of the 2 cases falls. The other is the WITNESS: a lab saved
 * today comes back with the numbers of the image.
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import type { LinuxMachine } from '@/network/devices/LinuxMachine';
import { exportTopology, importTopology } from '@/store/topologySerializer';

async function reopened(prepare: string): Promise<LinuxMachine> {
  const server = new LinuxServer('linux-server', 'SRV', 0, 0);
  server.powerOn();
  await server.executeCommand(prepare);
  const saved = JSON.parse(JSON.stringify(exportTopology('lab', new Map([[server.getId(), server]]), [])));
  const { deviceInstances, warnings } = await importTopology(saved);
  expect(warnings).toEqual([]);
  return [...deviceInstances.values()][0] as LinuxMachine;
}

const OWNERS = "stat -c '%U:%G %n' /var/log/syslog /var/log/auth.log /usr/bin/crontab";
const EXPECTED = 'syslog:adm /var/log/syslog\nsyslog:adm /var/log/auth.log\nroot:crontab /usr/bin/crontab';

describe('importing a lab', () => {
  it('saved with other account numbers: its files follow, and rsyslog writes', async () => {
    const machine = await reopened("sed -i -e 's/^syslog:x:104:111:/syslog:x:100:101:/' -e '/^systemd-/d' /etc/passwd; sed -i -e 's/^syslog:x:111:/syslog:x:101:/' -e 's/^crontab:x:104:/crontab:x:102:/' -e '/^systemd-/d' /etc/group");
    expect(await machine.executeCommand('id syslog')).toContain('uid=100(syslog) gid=101(syslog)');
    expect(await machine.executeCommand(OWNERS)).toBe(EXPECTED);
    await machine.executeCommand('logger bonjour');
    expect(await machine.executeCommand('grep -c bonjour /var/log/syslog')).toBe('1');
  });

  it('WITNESS: saved today, it keeps the numbers of the image', async () => {
    const machine = await reopened('true');
    expect(await machine.executeCommand('id syslog')).toContain('uid=104(syslog) gid=111(syslog)');
    expect(await machine.executeCommand(OWNERS)).toBe(EXPECTED);
  });
});
