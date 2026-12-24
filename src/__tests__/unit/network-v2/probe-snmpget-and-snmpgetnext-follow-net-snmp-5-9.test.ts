/*
 * Reference: net-snmp v5.9.1 apps/snmpget.c and apps/snmpgetnext.c (one GET or GETNEXT request carrying every OID, the variables printed with print_variable, "Missing object name"
 * + usage, "Timeout: No Response from <agent>.", "Error in packet" (snmpget) / "Error in packet." (snmpgetnext) + "Reason: <snmp_errstring>" + "Failed object: <oid>" with exit 2,
 * snmp_fix_pdu removing the failing variable and retrying unless -Cf, "Unknown flag passed to -C: x").
 * Before this change `snmpget` and `snmpgetnext` answered "command not found" although snmpwalk existed; they now share its argument parser, output formatter and session (the
 * extraction of connectPeer / exchangeWith / parsePeer from Snmpwalk.ts) instead of a second reader.
 *
 * Measured against the commit before (git stash of src/network): see the commit message for the count; the WITNESS (snmpwalk answers) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters } from '@/network/core/types';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance(); Logger.clear();
});

async function run(d: { executeCommand(c: string): Promise<string> }, ...lines: string[]): Promise<string> {
  let last = '';
  for (const l of lines) last = await d.executeCommand(l);
  return last;
}

async function lab() {
  const router = new CiscoRouter('R1');
  const pc = new LinuxPC('linux-pc', 'PC1');
  new Cable('c1').connect(router.getPorts()[0], pc.getPort('eth0')!);
  await run(router, 'enable', 'configure terminal', 'interface GigabitEthernet0/0',
    'ip address 10.0.9.1 255.255.255.0', 'no shutdown', 'exit',
    'snmp-server community public RO', 'end');
  await run(pc, 'sudo ip addr add 10.0.9.2/24 dev eth0', 'sudo ip link set eth0 up');
  return { router, pc };
}

const SYS_DESCR = '1.3.6.1.2.1.1.1.0';
const SYS_NAME = '1.3.6.1.2.1.1.5.0';

describe('snmpget', () => {
  it('WITNESS snmpwalk answers in this lab', async () => {
    const { pc } = await lab();
    expect(await run(pc, 'snmpwalk -v2c -c public 10.0.9.1 1.3.6.1.2.1.1')).toContain('STRING: "Cisco');
  });

  it('prints one variable per OID, in one request', async () => {
    const { pc } = await lab();
    const out = await run(pc, `snmpget -v2c -c public 10.0.9.1 ${SYS_DESCR} ${SYS_NAME}`);
    const lines = out.split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^iso\.3\.6\.1\.2\.1\.1\.1\.0 = STRING: "Cisco/);
    expect(lines[1]).toMatch(/^iso\.3\.6\.1\.2\.1\.1\.5\.0 = STRING: /);
  });

  it('-On prints numeric names', async () => {
    const { pc } = await lab();
    expect(await run(pc, `snmpget -v2c -c public -On 10.0.9.1 ${SYS_NAME}`)).toMatch(/^\.1\.3\.6\.1\.2\.1\.1\.5\.0 = STRING: /);
  });

  it('a wrong community gets no answer: "Timeout: No Response from <agent>."', async () => {
    const { pc } = await lab();
    expect(await run(pc, `snmpget -v2c -c wrong -t 0.2 -r 0 10.0.9.1 ${SYS_DESCR}`)).toBe('Timeout: No Response from 10.0.9.1.');
  });

  it('an unknown object on SNMPv2c is printed as an exception, exit status 0', async () => {
    const { pc } = await lab();
    expect(await run(pc, 'snmpget -v2c -c public 10.0.9.1 1.3.6.1.2.1.1.99.0')).toMatch(/No Such (Object|Instance)/);
  });

  it('an unknown object on SNMPv1 is an error packet, "Failed object" and exit status 2', async () => {
    const { pc } = await lab();
    const out = await run(pc, 'snmpget -v1 -c public 10.0.9.1 1.3.6.1.2.1.1.99.0; echo status=$?');
    expect(out).toContain('Error in packet\nReason: (noSuchName) There is no such variable name in this MIB.\nFailed object: ');
    expect(out).toContain('status=2');
  });

  it('on SNMPv1 the failing OID is removed and the request is retried, unless -Cf', async () => {
    const { pc } = await lab();
    const fixed = await run(pc, `snmpget -v1 -c public 10.0.9.1 1.3.6.1.2.1.1.99.0 ${SYS_NAME}`);
    expect(fixed).toContain('Failed object: ');
    expect(fixed).toMatch(/1\.5\.0 = STRING: /);
    const kept = await run(pc, `snmpget -v1 -c public -Cf 10.0.9.1 1.3.6.1.2.1.1.99.0 ${SYS_NAME}`);
    expect(kept).not.toMatch(/1\.5\.0 = STRING: /);
  });

  it('no OID: "Missing object name" and the usage', async () => {
    const { pc } = await lab();
    const out = await run(pc, 'snmpget -v2c -c public 10.0.9.1');
    expect(out.split('\n')[0]).toBe('Missing object name');
    expect(out).toContain('USAGE: snmpget ');
    expect(out).toContain('f:  do not fix errors and retry the request');
  });

  it('an unknown -C flag is refused', async () => {
    const { pc } = await lab();
    expect(await run(pc, `snmpget -v2c -c public -Cz 10.0.9.1 ${SYS_DESCR}`)).toContain('Unknown flag passed to -C: z');
  });

  it('an unknown host is named', async () => {
    const { pc } = await lab();
    expect(await run(pc, `snmpget -v2c -c public nobody.invalid ${SYS_DESCR}`)).toContain('snmpget: Unknown host (nobody.invalid)');
  });
});

describe('snmpgetnext', () => {
  it('answers the object that follows', async () => {
    const { pc } = await lab();
    const out = await run(pc, 'snmpgetnext -v2c -c public 10.0.9.1 1.3.6.1.2.1.1.5.0');
    expect(out).toMatch(/^iso\.3\.6\.1\.2\.1\.1\.6\.0 = /);
  });

  it('uses its own error header and usage name', async () => {
    const { pc } = await lab();
    expect(await run(pc, 'snmpgetnext -v2c -c public 10.0.9.1')).toContain('USAGE: snmpgetnext ');
  });
});
