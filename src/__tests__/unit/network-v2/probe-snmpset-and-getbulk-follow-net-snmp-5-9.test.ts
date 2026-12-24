/*
 * Reference: net-snmp v5.9.1 apps/snmpset.c ("Missing object name" + usage, "Needs type and value", "Bad object type", "Error in packet.\nReason: ...\nFailed object: ...", exit 2, -Cq),
 * apps/snmpbulkget.c and apps/snmpbulkwalk.c (-Cn<NUM>, -Cr<NUM>, defaults 0 and 10, the walk stops when an OID leaves the root, "End of MIB", -Cp, -Ci, -Cc), snmplib/snmp_api.c ("Cannot send
 * V2 PDU on V1 session", "Bad value for max-repetitions"), agent/snmp_agent.c (SET on an object that does not exist is noCreation, on a read-only one notWritable, outside the write view
 * noAccess at the failing index, v1 maps those to noSuchName; GETBULK limits the repetitions to 100 / repeaters), agent/mibgroup/mibII/system_mib.c (sysContact, sysName, sysLocation are
 * writable unless set in snmpd.conf, wrongType, wrongLength above 255) and ucd-snmp/loadave.c (laConfig writable, wrongType, wrongLength above 8, wrongValue outside 0..65536, laErrorFlag
 * once the load reaches it) and RFC 3416 4.2.3 for the GETBULK repetitions.
 * Before this change `snmpset`, `snmpbulkget` and `snmpbulkwalk` answered "command not found" and no agent served SET or GETBULK.
 *
 * Measured against the commit before (git stash push -- src/network): 21 cases, 20 fall, 1 passes either way (the WITNESS: snmpd already answered GET on the commit before).
 */
import { describe, it, expect, beforeEach } from 'vitest';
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

async function lab(config = 'rocommunity public\\nrwcommunity private\\n') {
  const manager = new LinuxPC('linux-pc', 'PC1');
  const agent = new LinuxPC('linux-pc', 'PC2');
  new Cable('c1').connect(manager.getPort('eth0')!, agent.getPort('eth0')!);
  await run(manager, 'sudo su -', 'sudo ip addr add 10.0.9.1/24 dev eth0', 'sudo ip link set eth0 up');
  await run(agent, 'sudo su -', 'sudo ip addr add 10.0.9.2/24 dev eth0', 'sudo ip link set eth0 up', 'mkdir -p /etc/snmp', `printf '${config}' > /etc/snmp/snmpd.conf`, 'snmpd');
  return { manager, agent };
}

const SET = 'snmpset -v2c -c private -t 0.5 -r 0 10.0.9.2';
const GET = 'snmpget -v2c -c public -t 0.5 -r 0 10.0.9.2';
const CONTACT = '1.3.6.1.2.1.1.4.0';

describe('witness', () => {
  it('WITNESS the agent answers a GET with the read community and ignores nobody else', async () => {
    const { manager } = await lab();
    expect(await run(manager, `${GET} 1.3.6.1.2.1.1.5.0`)).toMatch(/STRING: "PC2"/);
  });
});

describe('snmpset', () => {
  it('writes sysContact and prints the value it set', async () => {
    const { manager } = await lab();
    expect(await run(manager, `${SET} ${CONTACT} s noc@example.org`)).toBe(`iso.3.6.1.2.1.1.4.0 = STRING: "noc@example.org"`);
    expect(await run(manager, `${GET} ${CONTACT}`)).toContain('"noc@example.org"');
  });

  it('-Cq prints nothing on success', async () => {
    const { manager } = await lab();
    expect(await run(manager, `snmpset -v2c -c private -Cq 10.0.9.2 ${CONTACT} s x`)).toBe('');
  });

  it('a read-only community is refused with noAccess at the first varbind', async () => {
    const { manager } = await lab();
    const text = await run(manager, `snmpset -v2c -c public -t 0.5 -r 0 10.0.9.2 ${CONTACT} s x`);
    expect(text).toContain('Error in packet.\nReason: noAccess');
    expect(text).toContain('Failed object: iso.3.6.1.2.1.1.4.0');
  });

  it('a read-only object is notWritable and an unknown one is noCreation', async () => {
    const { manager } = await lab();
    expect(await run(manager, `${SET} 1.3.6.1.2.1.1.1.0 s x`)).toContain('Reason: notWritable (That object does not support modification)');
    expect(await run(manager, `${SET} 1.3.6.1.2.1.1.99.0 s x`)).toContain('Reason: noCreation');
  });

  it('a wrong type is wrongType and a value above 255 bytes is wrongLength', async () => {
    const { manager } = await lab();
    expect(await run(manager, `${SET} ${CONTACT} i 5`)).toContain('Reason: wrongType');
    expect(await run(manager, `${SET} ${CONTACT} s ${'a'.repeat(256)}`)).toContain('Reason: wrongLength');
  });

  it('an object set in snmpd.conf is not writable any more', async () => {
    const { manager } = await lab('rwcommunity private\\nsysContact fixed@example.org\\n');
    expect(await run(manager, `${SET} ${CONTACT} s x`)).toContain('Reason: notWritable');
    expect(await run(manager, `${SET} 1.3.6.1.2.1.1.5.0 s renamed`)).toContain('"renamed"');
  });

  it('the set is atomic: a failing second varbind leaves the first untouched', async () => {
    const { manager } = await lab();
    const text = await run(manager, `${SET} ${CONTACT} s changed 1.3.6.1.2.1.1.1.0 s x`);
    expect(text).toContain('Reason: notWritable');
    expect(text).toContain('Failed object: iso.3.6.1.2.1.1.1.0');
    expect(await run(manager, `${GET} ${CONTACT}`)).not.toContain('changed');
  });

  it('SNMPv1 maps the v2 errors to noSuchName', async () => {
    const { manager } = await lab();
    expect(await run(manager, `snmpset -v1 -c private -t 0.5 -r 0 10.0.9.2 1.3.6.1.2.1.1.1.0 s x`)).toContain('Reason: (noSuchName) There is no such variable name in this MIB.');
  });

  it('laConfig takes a number and refuses the rest', async () => {
    const { manager } = await lab();
    expect(await run(manager, `${SET} 1.3.6.1.4.1.2021.10.1.4.1 s 2.50`)).toContain('"2.50"');
    expect(await run(manager, `${GET} 1.3.6.1.4.1.2021.10.1.4.1`)).toContain('"2.50"');
    expect(await run(manager, `${SET} 1.3.6.1.4.1.2021.10.1.4.1 s abc`)).toContain('Reason: wrongValue');
    expect(await run(manager, `${SET} 1.3.6.1.4.1.2021.10.1.4.1 s 123456789`)).toContain('Reason: wrongLength');
    expect(await run(manager, `${SET} 1.3.6.1.4.1.2021.10.1.4.1 i 3`)).toContain('Reason: wrongType');
  });

  it('missing arguments get the diagnostics and the usage of snmpset.c', async () => {
    const { manager } = await lab();
    expect(await run(manager, 'snmpset -v2c -c private 10.0.9.2')).toMatch(/^Missing object name\nUSAGE: snmpset/);
    expect(await run(manager, `snmpset -v2c -c private 10.0.9.2 ${CONTACT}`)).toBe(`${CONTACT}: Needs type and value`);
    expect(await run(manager, `snmpset -v2c -c private 10.0.9.2 ${CONTACT} s`)).toBe(`${CONTACT}: Needs value`);
    expect(await run(manager, `snmpset -v2c -c private 10.0.9.2 ${CONTACT} z x`)).toBe(`${CONTACT}: Bad object type: z`);
  });
});

describe('snmpbulkget', () => {
  it('returns the non-repeaters once and the repeaters row by row', async () => {
    const { manager } = await lab();
    const text = await run(manager, 'snmpbulkget -v2c -c public -Cn1 -Cr2 10.0.9.2 1.3.6.1.2.1.1.1 1.3.6.1.4.1.2021.10.1.2');
    expect(text.split('\n').map((line) => line.split(' = ')[0])).toEqual([
      'iso.3.6.1.2.1.1.1.0', 'iso.3.6.1.4.1.2021.10.1.2.1', 'iso.3.6.1.4.1.2021.10.1.2.2',
    ]);
  });

  it('the default is ten repetitions', async () => {
    const { manager } = await lab();
    const text = await run(manager, 'snmpbulkget -v2c -c public 10.0.9.2 1.3.6.1.4.1.2021.10.1.1');
    expect(text.split('\n')).toHaveLength(10);
  });

  it('more non-repeaters than objects is refused with the message of snmpbulkget.c', async () => {
    const { manager } = await lab();
    expect(await run(manager, 'snmpbulkget -v2c -c public -Cn3 10.0.9.2 1.3.6.1.2.1.1.1')).toBe('snmpbulkget: need more objects than <nonrep>');
  });

  it('SNMPv1 cannot carry a GETBULK', async () => {
    const { manager } = await lab();
    expect(await run(manager, 'snmpbulkget -v1 -c public 10.0.9.2 1.3.6.1.2.1.1.1')).toBe('snmpbulkget: Cannot send V2 PDU on V1 session');
  });

  it('an unknown flag is refused', async () => {
    const { manager } = await lab();
    expect(await run(manager, 'snmpbulkget -v2c -c public -Cz 10.0.9.2 1.3.6.1.2.1.1.1')).toBe('Unknown flag passed to -C: z');
  });
});

describe('snmpbulkwalk', () => {
  it('walks a subtree to the same rows as snmpwalk and stops at the end of the subtree', async () => {
    const { manager } = await lab();
    const bulk = await run(manager, 'snmpbulkwalk -v2c -c public 10.0.9.2 1.3.6.1.2.1.1');
    const plain = await run(manager, 'snmpwalk -v2c -c public 10.0.9.2 1.3.6.1.2.1.1');
    const withoutClock = (text: string): string[] => text.split('\n').filter((line) => !line.startsWith('iso.3.6.1.2.1.1.3.0'));
    expect(withoutClock(bulk)).toEqual(withoutClock(plain));
    expect(bulk.split('\n').length).toBeGreaterThanOrEqual(7);
  });

  it('-Cr1 asks one row per request and still reaches the same rows', async () => {
    const { manager } = await lab();
    const one = await run(manager, 'snmpbulkwalk -v2c -c public -Cr1 10.0.9.2 1.3.6.1.4.1.2021.10');
    const many = await run(manager, 'snmpbulkwalk -v2c -c public -Cr25 10.0.9.2 1.3.6.1.4.1.2021.10');
    expect(one).toBe(many);
    expect(one.split('\n')).toHaveLength(22);
  });

  it('-Cp counts the end-of-view row too, as numprinted is incremented before the exception test', async () => {
    const { manager } = await lab();
    expect(await run(manager, 'snmpbulkwalk -v2c -c public -Cp 10.0.9.2 1.3.6.1.4.1.2021.10')).toMatch(/Variables found: 22$/);
  });

  it('a walk on a single instance falls back to a GET', async () => {
    const { manager } = await lab();
    expect(await run(manager, 'snmpbulkwalk -v2c -c public 10.0.9.2 1.3.6.1.2.1.1.5.0')).toMatch(/STRING: "PC2"/);
  });

  it('a wrong community times out', async () => {
    const { manager } = await lab();
    expect(await run(manager, 'snmpbulkwalk -v2c -c nope -t 0.3 -r 0 10.0.9.2 1.3.6.1.2.1.1')).toMatch(/Timeout: No Response from 10\.0\.9\.2/);
  });
});
