/*
 * Reference: RFC 1157 / RFC 3416 traps and the IF-MIB (RFC 2863): a notification linkDown (1.3.6.1.6.3.1.1.5.3) or linkUp (…5.4) carries ifIndex, ifAdminStatus and ifOperStatus, and is sent
 * when the OPERATIONAL status of an interface changes, so an administrative shutdown of a port that was already down (no cable) changes nothing and notifies nothing. IOS sends it only to
 * the hosts of `snmp-server host` and only when `snmp-server enable traps` (or `snmp-server enable traps snmp linkdown linkup`) is set. The collector is the ported snmptrapd, so the line
 * is what net-snmp 5.9.1 prints for a machine with no MIB files: numeric OIDs. The switch agent is the one SnmpAgent the routers use, bound to the management SVI: it answers GET on UDP
 * 161 and the IF-MIB reads the port counters. sysObjectID 1.3.6.1.4.1.9.1.716 is not sourced (no page in official_docs/): TODO.md says so, and that sysUpTime counts from the creation of the
 * agent, not from the boot of the switch.
 * Before this change a CiscoSwitch had no SNMP agent: `snmp-server host` configured nothing that could send, an snmpget to its SVI timed out and battery 04 case 175 shut an UNCABLED port
 * and expected a trap that no switch sends.
 *
 * Measured against the commit before (git stash push -- src/network): 5 cases, 3 fall, 2 pass either way: the WITNESS (an uncabled port shut down notifies nothing) and the refusal
 * without `enable traps`, each paired with a positive twin of the same lab (linkDown, linkUp) that falls.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { MACAddress, resetCounters } from '@/network/core/types';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { Cable } from '@/network/hardware/Cable';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance(); Logger.clear();
});

async function run(d: { executeCommand(c: string): Promise<string> }, ...lines: string[]): Promise<string> {
  let last = '';
  for (const l of lines) last = await d.executeCommand(l);
  return last;
}

async function lab(snmpLines: string[]) {
  const pc = new LinuxPC('linux-pc', 'PC1');
  const collector = new LinuxServer('linux-server', 'SIEM');
  const sw = new CiscoSwitch('switch-cisco', 'SW1', 24, 0, 0);
  pc.powerOn(); collector.powerOn(); sw.powerOn();
  new Cable('c1').connect(pc.getPort('eth0')!, sw.getPort('FastEthernet0/2')!);
  new Cable('c2').connect(collector.getPort('eth0')!, sw.getPort('FastEthernet0/3')!);
  await run(pc, 'sudo ip link set eth0 up', 'sudo ip addr add 192.168.1.10/24 dev eth0');
  await run(collector, 'sudo ip link set eth0 up', 'sudo ip addr add 192.168.1.50/24 dev eth0', 'mkdir -p /etc/snmp',
    "echo 'authCommunity log,execute,net public' > /etc/snmp/snmptrapd.conf", 'snmptrapd -Lf /var/log/snmptraps.log');
  await run(sw, 'enable', 'configure terminal', 'interface Vlan1', 'ip address 192.168.1.2 255.255.255.0', 'no shutdown', 'exit', ...snmpLines, 'end');
  return { pc, collector, sw };
}

const TRAPS = ['snmp-server community public RO', 'snmp-server enable traps', 'snmp-server host 192.168.1.50 traps version 2c public'];
const log = (collector: LinuxServer) => collector.executeCommand('cat /var/log/snmptraps.log');

describe('witness', () => {
  it('WITNESS shutting down a port that has no cable notifies nothing', async () => {
    const { collector, sw } = await lab(TRAPS);
    await run(sw, 'configure terminal', 'interface FastEthernet0/9', 'shutdown', 'end');
    expect(await log(collector as LinuxServer)).not.toContain('1.3.6.1.6.3.1.1.5.3');
  });
});

describe('link traps', () => {
  it('a cabled port going down sends linkDown with ifIndex, admin and oper status', async () => {
    const { collector, sw } = await lab(TRAPS);
    await run(sw, 'configure terminal', 'interface FastEthernet0/2', 'shutdown', 'end');
    const text = await log(collector as LinuxServer);
    expect(text).toMatch(/\[UDP: \[192\.168\.1\.2\]:161->\[192\.168\.1\.50\]:162\]:/);
    expect(text).toContain('iso.3.6.1.6.3.1.1.4.1.0 = OID: iso.3.6.1.6.3.1.1.5.3');
    expect(text).toMatch(/iso\.3\.6\.1\.2\.1\.2\.2\.1\.1\.2 = INTEGER: 2\tiso\.3\.6\.1\.2\.1\.2\.2\.1\.7\.2 = INTEGER: 2\tiso\.3\.6\.1\.2\.1\.2\.2\.1\.8\.2 = INTEGER: 2/);
  });

  it('bringing it back sends linkUp', async () => {
    const { collector, sw } = await lab(TRAPS);
    await run(sw, 'configure terminal', 'interface FastEthernet0/2', 'shutdown', 'no shutdown', 'end');
    expect(await log(collector as LinuxServer)).toContain('iso.3.6.1.6.3.1.1.4.1.0 = OID: iso.3.6.1.6.3.1.1.5.4');
  });

  it('without `snmp-server enable traps` nothing is sent', async () => {
    const { collector, sw } = await lab(['snmp-server community public RO', 'snmp-server host 192.168.1.50 traps version 2c public']);
    await run(sw, 'configure terminal', 'interface FastEthernet0/2', 'shutdown', 'end');
    expect(await log(collector as LinuxServer)).not.toContain('1.3.6.1.6.3.1.1.5.3');
  });
});

describe('the agent', () => {
  it('answers GET on its management address with the hostname and reads the port counters', async () => {
    const { pc } = await lab(TRAPS);
    expect(await pc.executeCommand('snmpget -v2c -c public -t 0.5 -r 0 192.168.1.2 1.3.6.1.2.1.1.5.0')).toBe('iso.3.6.1.2.1.1.5.0 = STRING: "SW1"');
    expect(await pc.executeCommand('snmpget -v2c -c public -t 0.5 -r 0 192.168.1.2 1.3.6.1.2.1.2.1.0')).toMatch(/= INTEGER: 24$/);
    expect(await pc.executeCommand('snmpget -v2c -c public -t 0.5 -r 0 192.168.1.2 1.3.6.1.2.1.2.2.1.8.2')).toBe('iso.3.6.1.2.1.2.2.1.8.2 = INTEGER: 1');
  });
});
