/*
 * What /var/spool/rsyslog holds after rsyslogd restarts, is killed, or loses its power supply.
 * Source: rsyslog v8.2610.0. runtime/rsconf.c activate() calls dropPrivileges() before activateActions() and
 * activateMainQueue(), and qqueueStart() (runtime/queue.c) is what selects the disk engine and opens the store: a
 * restarted daemon therefore writes the engine marker and the next segment as the user syslog. Only an orderly
 * shutdown runs qqueueDestruct() and its queue.saveOnShutdown; SIGKILL and a power cut leave no one to write the queue.
 * Seen in the Syslog book, chapter 9 « Quand SRV-LOGS tombe ».
 * Measured on the parent commit (git stash of src/network): 3 of the 5 cases fall (owner after a restart, power cut,
 * SIGKILL). The two that pass either way are the WITNESSES: an orderly stop and a reboot command do save the queue.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

let clock: VirtualTimeScheduler;
let sender: LinuxServer;
let collector: LinuxServer;

beforeEach(async () => {
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
  const sw = new GenericSwitch('switch-generic', 'sw', 8, 0, 0);
  sender = new LinuxServer('linux-server', 'sender', 0, 0);
  collector = new LinuxServer('linux-server', 'collector', 0, 0);
  [sender, collector].forEach((device, index) => { new Cable(`c${index}`).connect(device.getPorts()[0], sw.getPorts()[index]); });
  sender.getPorts()[0].configureIP(new IPAddress('192.168.100.10'), new SubnetMask('255.255.255.0'));
  collector.getPorts()[0].configureIP(new IPAddress('192.168.100.50'), new SubnetMask('255.255.255.0'));
  [sender, collector, sw].forEach((device) => device.powerOn());
  await collector.executeCommand(`sed -i '/load="imtcp"\\|type="imtcp"/s/^#//' /etc/rsyslog.conf`);
  await collector.executeCommand('systemctl restart rsyslog');
  await sender.executeCommand('echo \'user.* action(type="omfwd" target="192.168.100.50" port="514" protocol="tcp" queue.type="LinkedList" '
    + 'queue.filename="waiting" queue.saveOnShutdown="on" action.resumeRetryCount="-1")\' > /etc/rsyslog.d/90-forward.conf');
  await sender.executeCommand('systemctl restart rsyslog');
  await collector.executeCommand('systemctl stop rsyslog');
  for (const text of ['one', 'two']) await sender.executeCommand(`logger -t probe ${text}`);
  clock.advance(2_000);
});

const spool = (): Promise<string> => sender.executeCommand('ls -A /var/spool/rsyslog');
const segments = (): Promise<string> => sender.executeCommand('cat /var/spool/rsyslog/waiting.segq/*');
const filed = async (): Promise<string[]> => {
  await collector.executeCommand('systemctl start rsyslog');
  clock.advance(65_000);
  return (await collector.executeCommand("grep -o 'sender probe: .*' /var/log/syslog")).split('\n').filter(Boolean).map((line) => line.slice('sender probe: '.length));
};

describe('the spool of rsyslog', () => {
  it('WITNESS: an orderly stop writes the waiting messages and the next start sends them', async () => {
    expect(await spool()).toBe('');
    await sender.executeCommand('systemctl stop rsyslog');
    expect(await spool()).toContain('waiting.segq');
    expect(await segments()).toContain('two');
    await sender.executeCommand('systemctl start rsyslog');
    expect([...new Set(await filed())]).toEqual(['one', 'two']);
  });

  it('every file belongs to syslog, also after a restart with messages waiting', async () => {
    await sender.executeCommand('systemctl restart rsyslog');
    clock.advance(2_000);
    await sender.executeCommand('systemctl restart rsyslog');
    expect((await sender.executeCommand("find /var/spool/rsyslog -mindepth 1 -printf '%u %f\\n'")).split('\n').filter(Boolean).length).toBeGreaterThan(3);
    expect(await sender.executeCommand('find /var/spool/rsyslog -mindepth 1 ! -user syslog')).toBe('');
  });

  it('WITNESS: reboot stops the service first, the messages survive', async () => {
    await sender.executeCommand('reboot');
    clock.advance(5_000);
    expect(await segments()).toContain('two');
    expect([...new Set(await filed())]).toEqual(['one', 'two']);
  });

  it('a power cut loses what was in memory', async () => {
    sender.powerOff();
    sender.powerOn();
    clock.advance(2_000);
    expect(await spool()).toBe('');
    await sender.executeCommand('logger -t probe three');
    expect([...new Set(await filed())]).toEqual(['three']);
  });

  it('SIGKILL loses what was in memory', async () => {
    await sender.executeCommand('kill -9 $(pidof rsyslogd)');
    clock.advance(5_000);
    expect(await spool()).toBe('');
    await sender.executeCommand('systemctl start rsyslog');
    expect(await filed()).toEqual([]);
  });
});
