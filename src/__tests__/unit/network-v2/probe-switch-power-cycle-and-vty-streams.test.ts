/*
 * Probe: a Cisco switch logs each event once, however many times it was powered on, and a VTY session of a switch reads the
 * stores of the device and receives its messages after `terminal monitor`, as one of a router does.
 *
 * Authority: Cisco IOS, one logging buffer and one logging configuration per device (official_docs, System Message Logging:
 * `terminal monitor` copies the system messages to the current terminal line; `show logging` reads the buffer whatever the
 * line).
 *
 * Measured before the change: each power-on left the logging buffer of the previous shell attached to the bus, so an
 * interface change reached the syslog server twice after one power cycle, and a switch VTY had neither the device's buffer
 * nor an asynchronous stream. Discrimination (this probe alone on the parent tree): 4 of 5 cases fall. One passes
 * either way: a VTY that receives nothing without `terminal monitor` is a NON-REGRESSION, vacuous on a base with no stream.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask, MACAddress, resetCounters } from '@/network/core/types';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

let sw: CiscoSwitch;
let collector: LinuxServer;

const configure = async (...lines: string[]): Promise<void> => {
  for (const line of ['enable', 'configure terminal', ...lines, 'end']) await sw.executeCommand(line);
};
const powerCycle = (): void => { sw.powerOff(); sw.powerOn(); };
const received = async (): Promise<string[]> =>
  (await collector.executeCommand("grep -h 'LINK-3-UPDOWN: Interface FastEthernet0/3\\|LINK-5-CHANGED: Interface FastEthernet0/3' /var/log/syslog")).split('\n').filter((line) => line !== '');

beforeEach(async () => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  EquipmentRegistry.resetInstance();
  Logger.reset();
  sw = new CiscoSwitch('switch-cisco', 'SW1', 24, 0, 0);
  collector = new LinuxServer('linux-server', 'collector', 0, 0);
  new Cable('c0').connect(collector.getPorts()[0], sw.getPorts()[0]);
  collector.getPorts()[0].configureIP(new IPAddress('10.0.0.50'), new SubnetMask('255.255.255.0'));
  collector.powerOn();
  sw.powerOn();
  await collector.executeCommand("sed -i 's/^#module(load=\"imudp\")/module(load=\"imudp\")/;s/^#input(type=\"imudp\" port=\"514\")/input(type=\"imudp\" port=\"514\")/' /etc/rsyslog.conf");
  await collector.executeCommand('systemctl restart rsyslog');
  await configure('interface Vlan1', 'ip address 10.0.0.2 255.255.255.0', 'no shutdown', 'exit', 'logging host 10.0.0.50');
  await sw.executeCommand('copy running-config startup-config');
});

describe('one message per event', () => {
  it('sends a shutdown once on a switch powered on once', async () => {
    await configure('interface FastEthernet0/3', 'shutdown');
    expect(await received()).toHaveLength(1);
  });

  it('still sends it once after three power cycles', async () => {
    for (let cycle = 0; cycle < 3; cycle++) powerCycle();
    await configure('interface Vlan1', 'ip address 10.0.0.2 255.255.255.0', 'no shutdown', 'exit', 'logging host 10.0.0.50');
    await configure('interface FastEthernet0/3', 'shutdown');
    expect(await received()).toHaveLength(1);
  });
});

describe('a VTY session of a switch', () => {
  const vty = (user?: string) => sw.createVtyShell(user) as ReturnType<CiscoSwitch['createVtyShell']> & {
    execute(line: string): string | Promise<string>;
    subscribeAsyncOutput?(sink: (line: string) => void): () => void;
  };

  it('receives the messages of the device after terminal monitor', async () => {
    const session = vty();
    const seen: string[] = [];
    session.subscribeAsyncOutput?.((line) => seen.push(line));
    await session.execute('terminal monitor');
    await configure('interface FastEthernet0/3', 'shutdown');
    expect(seen.join('\n')).toContain('Interface FastEthernet0/3, changed state to administratively down');
  });

  it('receives nothing without terminal monitor, nor once unsubscribed', async () => {
    const silent: string[] = [];
    vty().subscribeAsyncOutput?.((line) => silent.push(line));
    const session = vty();
    const seen: string[] = [];
    const unsubscribe = session.subscribeAsyncOutput?.((line) => seen.push(line));
    await session.execute('terminal monitor');
    unsubscribe?.();
    await configure('interface FastEthernet0/3', 'shutdown');
    expect([...silent, ...seen]).toEqual([]);
  });

  it('shows the logging buffer of the device', async () => {
    await configure('username net privilege 15 secret Net-1234', 'interface FastEthernet0/3', 'shutdown');
    const session = vty('net');
    expect(await session.execute('show logging')).toContain('Interface FastEthernet0/3, changed state to administratively down');
  });
});
