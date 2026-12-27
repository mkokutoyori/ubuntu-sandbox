/*
 * A topology only kept what an operator configured: logs, clock, dates and the state of the audit system were lost, so
 * a lab could not hand over "the server as it was that evening". `exportTopology(…, { moment: 'frozen' })` keeps the
 * instant, the files of /var/log with their dates (binary journals as runs of zeros), and the audit rules held by the
 * kernel even when auditd is stopped. A timer armed before the clock jumped also kept rsyslog from ever reconnecting.
 *
 * Measured against the commit before (e986026e2, in a worktree): 4 of the 7 cases fall. Pass either way: an ordinary export
 * carries neither the instant nor the logs (witness), and the forwarding, which only broke once the instant was restored
 * (regression of the feature itself). The file with a very long hole came later and falls before its own fix (a regular
 * expression overflowed the stack).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import type { Equipment } from '@/network/equipment/Equipment';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { simulationNowMs } from '@/network/core/SystemClock';
import { exportTopology, importTopology, type TopologyExport } from '@/store/topologySerializer';

const MINUTE = 60_000;
let scheduler: VirtualTimeScheduler;
let source: LinuxServer;
let vault: LinuxServer;
let cable: Cable;

beforeEach(async () => {
  scheduler = new VirtualTimeScheduler();
  __setDefaultScheduler(scheduler);
  source = new LinuxServer('linux-server', 'SOURCE', 0, 0);
  vault = new LinuxServer('linux-server', 'COFFRE', 200, 0);
  source.powerOn();
  vault.powerOn();
  cable = new Cable('c');
  cable.connect(source.getPort('eth0')!, vault.getPort('eth0')!);
  await source.executeCommand('ifconfig eth0 10.0.0.1');
  await vault.executeCommand('ifconfig eth0 10.0.0.2');
});

const topology = (moment: boolean): TopologyExport => JSON.parse(JSON.stringify(exportTopology(
  'moment', new Map<string, Equipment>([[source.getId(), source], [vault.getId(), vault]]),
  [{ id: 'c', type: 'ethernet', sourceDeviceId: source.getId(), sourceInterfaceId: 'eth0', targetDeviceId: vault.getId(), targetInterfaceId: 'eth0', cable }],
  moment ? { moment: 'frozen' } : {},
))) as TopologyExport;

const reopened = async (moment = true): Promise<{ source: LinuxServer; vault: LinuxServer; text: string }> => {
  const exported = topology(moment);
  __setDefaultScheduler(scheduler = new VirtualTimeScheduler());
  const { deviceInstances } = await importTopology(exported);
  const named = (name: string): LinuxServer => [...deviceInstances.values()].find((device) => device.getName() === name) as LinuxServer;
  return { source: named('SOURCE'), vault: named('COFFRE'), text: JSON.stringify(exported) };
};

describe('the instant', () => {
  it('is the one of the export, for the clock and for the files', async () => {
    await source.executeCommand('echo trace > /srv/trace');
    scheduler.advance(90 * MINUTE);
    const before = simulationNowMs();
    const back = await reopened();
    expect(Math.abs(simulationNowMs() - before)).toBeLessThan(2 * MINUTE);
    const [written, now] = (await back.source.executeCommand('stat -c %Y /srv/trace; date +%s')).split('\n').map(Number);
    expect(now - written).toBeGreaterThanOrEqual(90 * 60);
  });
  it('is written in the file as a date', () => {
    expect(topology(true).clock).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });
  it('witness: an ordinary export carries no instant', () => {
    expect(topology(false).clock).toBeUndefined();
  });
});

describe('the logs', () => {
  it('come back, text and binary, without filling the file with zeros', async () => {
    await source.executeCommand('logger -t essai avant');
    const back = await reopened();
    expect(await back.source.executeCommand('grep -c "essai: avant" /var/log/syslog')).toBe('1');
    expect(await back.source.executeCommand('journalctl -t essai -o cat --no-pager')).toContain('avant');
    expect(back.text.length).toBeLessThan(3_000_000);
  });
  it('witness: an ordinary export leaves them out', async () => {
    await source.executeCommand('logger -t essai avant');
    const back = await reopened(false);
    expect(await back.source.executeCommand('grep -c "essai: avant" /var/log/syslog')).toBe('0');
  });
  it('are still forwarded by the reopened machine', async () => {
    await vault.executeCommand("printf 'module(load=\"imtcp\")\\ninput(type=\"imtcp\" port=\"514\")\\n:programname, isequal, \"essai\" /var/log/recu.log\\n' > /etc/rsyslog.d/10-in.conf; systemctl restart rsyslog");
    await source.executeCommand("printf '*.* action(type=\"omfwd\" target=\"10.0.0.2\" port=\"514\" protocol=\"tcp\" action.resumeRetryCount=\"-1\")\\n' > /etc/rsyslog.d/90-out.conf; systemctl restart rsyslog");
    scheduler.advance(120 * MINUTE);
    const back = await reopened();
    await back.source.executeCommand('logger -t essai apres');
    scheduler.advance(2 * MINUTE);
    expect(await back.vault.executeCommand('cat /var/log/recu.log')).toContain('essai: apres');
  });
});

describe('the audit rules of the kernel', () => {
  it('survive a stopped auditd, lock included', async () => {
    await source.executeCommand("printf -- '-w /etc/shadow -p wa -k comptes\\n-w /srv -p rwa -k srv\\n-e 2\\n' > /etc/audit/rules.d/50.rules; augenrules --load; systemctl disable --now auditd");
    const status = 'systemctl is-active auditd; auditctl -s | head -1; auditctl -l';
    const before = await source.executeCommand(status);
    expect(before).toBe('inactive\nenabled 2\n-w /etc/shadow -p wa -k comptes\n-w /srv -p rwa -k srv');
    expect(await (await reopened()).source.executeCommand(status)).toBe(before);
  });

  it('leave the pid of a running auditd in the kernel (added later: `auditctl -s` said pid 0)', async () => {
    const { source: back } = await reopened();
    const pid = (await back.executeCommand('pidof auditd')).trim();
    expect(pid).toMatch(/^\d+$/);
    expect((await back.executeCommand('auditctl -s')).split('\n')).toContain(`pid ${pid}`);
  });
});

describe('a file with a very long hole', () => {
  it('is exported without exhausting the stack, and comes back at its size', async () => {
    await source.executeCommand('truncate -s 64M /srv/hole.img');
    const back = await reopened();
    expect(back.text.length).toBeLessThan(20_000_000);
    expect((await back.source.executeCommand('stat -c %s /srv/hole.img')).trim()).toBe(String(64 * 1024 * 1024));
  }, 60_000);
});
