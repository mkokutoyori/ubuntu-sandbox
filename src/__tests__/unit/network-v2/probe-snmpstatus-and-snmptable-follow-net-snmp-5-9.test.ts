/*
 * Reference: net-snmp v5.9.1 apps/snmpstatus.c (the two requests, the retry that drops the failed variable, -Cf, "Error in packet.", "Reason:", "Failed object:", the
 * "[%s]=>[%s] Up: %s" line with the UDP peer format of snmplib/transports/ipv4fmt.c "UDP: [peer]:port->[local]:port", uptime_string of snmplib/mib.c, the GETNEXT walk of the five
 * ifTable columns that ends when a column leaves the table, "Interfaces: %d, Recv/Trans packets: %d/%d | IP: %d/%d", "%d interface%s down!", the "(null)" an unread sysDescr prints) and
 * apps/snmptable.c (the -C options and their refusals, "Must have exactly one table name", get_field_names: with no MIB loaded no column name is symbolic, so fields stays 0 and the tool
 * answers "Was that a table? <parent>" and exits 1 before it opens a session). The simulated machines carry no MIB files, as a stock Ubuntu does, so snmptable cannot list a table.
 * To make snmpstatus count packets the agent gained the IF-MIB counters ifInOctets..ifOutErrors (columns 10-14 and 16-20, read from the port counters) and the IP-MIB ipInReceives
 * and ipOutRequests (read from the host's protocol counters).
 * Before this change both commands answered "command not found" and a walk of the ifTable stopped at ifOperStatus.
 *
 * Measured against the commit before (git stash push -- src/network): 13 cases, 12 fall, 1 passes either way: the WITNESS (snmpget of sysDescr works).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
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

async function lab(config = 'rocommunity public\\n') {
  const manager = new LinuxPC('linux-pc', 'PC1');
  const agent = new LinuxPC('linux-pc', 'PC2');
  new Cable('c1').connect(manager.getPort('eth0')!, agent.getPort('eth0')!);
  await run(manager, 'sudo su -', 'sudo ip addr add 10.0.9.1/24 dev eth0', 'sudo ip link set eth0 up');
  await run(agent, 'sudo su -', 'sudo ip addr add 10.0.9.2/24 dev eth0', 'sudo ip link set eth0 up', 'mkdir -p /etc/snmp',
    `printf '${config}' > /etc/snmp/snmpd.conf`, 'systemctl start snmpd');
  return { manager, agent };
}

const LIMITED = 'view sys included .1.3.6.1.2.1.1\\nrocommunity public default -V sys\\n';

describe('witness', () => {
  it('WITNESS snmpget reads sysDescr from the agent', async () => {
    const { manager } = await lab();
    expect(await run(manager, 'snmpget -v2c -c public 10.0.9.2 1.3.6.1.2.1.1.1.0')).toMatch(/^iso\.3\.6\.1\.2\.1\.1\.1\.0 = STRING: "Linux PC2 /);
  });
});

describe('the counters snmpstatus reads', () => {
  it('the ifTable now carries the packet counters and the IP-MIB the two datagram counters', async () => {
    const { manager } = await lab();
    expect(await run(manager, 'snmpget -v2c -c public 10.0.9.2 1.3.6.1.2.1.2.2.1.11.1')).toMatch(/= Counter32: [1-9]\d*$/);
    expect(await run(manager, 'snmpget -v2c -c public 10.0.9.2 1.3.6.1.2.1.2.2.1.17.1')).toMatch(/= Counter32: [1-9]\d*$/);
    expect(await run(manager, 'snmpget -v2c -c public 10.0.9.2 1.3.6.1.2.1.4.3.0')).toMatch(/= Counter32: [1-9]\d*$/);
    expect(await run(manager, 'snmpget -v2c -c public 10.0.9.2 1.3.6.1.2.1.4.10.0')).toMatch(/= Counter32: [1-9]\d*$/);
  });
});

describe('snmpstatus', () => {
  it('prints the peer line with the UDP endpoints, the uptime and the sysDescr, then the interface summary', async () => {
    const { manager } = await lab();
    const text = await run(manager, 'snmpstatus -v2c -c public 10.0.9.2');
    expect(text).toMatch(/^\[UDP: \[10\.0\.9\.2\]:161->\[10\.0\.9\.1\]:\d+\]=>\[Linux PC2 .*\] Up: \d+:\d\d:\d\d\.\d\d\n/);
    expect(text).toMatch(/\nInterfaces: [1-9]\d*, Recv\/Trans packets: [1-9]\d*\/[1-9]\d* \| IP: \d+\/\d+\n[1-9]\d* interfaces are down!$/);
  });

  it('SNMPv1 gives the same report', async () => {
    const { manager } = await lab();
    expect(await run(manager, 'snmpstatus -v1 -c public 10.0.9.2')).toMatch(/\nInterfaces: [1-9]\d*, Recv\/Trans packets: [1-9]\d*\/[1-9]\d* \| IP: \d+\/\d+\n[1-9]\d* interfaces are down!$/);
  });

  it('a v1 agent that refuses variables is retried without them, one "Failed object" block each', async () => {
    const { manager } = await lab(LIMITED);
    const text = await run(manager, 'snmpstatus -v1 -c public 10.0.9.2');
    expect(text).toContain('Error in packet.\nReason: (noSuchName) There is no such variable name in this MIB.\nFailed object: iso.3.6.1.2.1.4.3.0');
    expect(text).toContain('Failed object: iso.3.6.1.2.1.4.10.0');
    expect(text).toMatch(/\[UDP: \[10\.0\.9\.2\]:161->.*=>\[Linux PC2 /);
    expect(text).toContain('Interfaces: 0, Recv/Trans packets: 0/0 | IP: 0/0');
  });

  it('-Cf does not retry: the description stays unread and prints as "(null)" with a zero uptime, and the walk that follows fails on its own', async () => {
    const { manager } = await lab(LIMITED);
    const text = await run(manager, 'snmpstatus -v1 -c public -Cf 10.0.9.2');
    expect(text).toContain('=>[(null)] Up: 0:00:00.00');
    expect(text.match(/Failed object:/g)).toHaveLength(2);
  });

  it('a wrong community times out with the wording of snmpstatus.c and no summary', async () => {
    const { manager } = await lab();
    expect(await run(manager, 'snmpstatus -v2c -c wrong -t 0.3 -r 0 10.0.9.2')).toBe('Timeout: No Response from 10.0.9.2');
  });

  it('without an agent it prints "No hostname specified." and the usage of snmpstatus', async () => {
    const { manager } = await lab();
    const text = await run(manager, 'snmpstatus');
    expect(text).toMatch(/^No hostname specified\.\nUSAGE: snmpstatus \[OPTIONS\] AGENT\n/);
    expect(text).toContain('\t\t\t  f:  do not fix errors and retry the request');
  });

  it('an unknown option letter after -C is refused', async () => {
    const { manager } = await lab();
    expect(await run(manager, 'snmpstatus -Cz 10.0.9.2')).toBe('Unknown flag passed to -C: z');
  });
});

describe('snmptable', () => {
  it('with no MIB loaded a numeric table is "Was that a table?" and the exit status is 1', async () => {
    const { manager } = await lab();
    expect(await run(manager, 'snmptable -v2c -c public 10.0.9.2 1.3.6.1.2.1.2.2; echo $?')).toBe('Was that a table? iso.3.6.1.2.1.2\n1');
  });

  it('a symbolic table name is an unknown object identifier', async () => {
    const { manager } = await lab();
    expect(await run(manager, 'snmptable -v2c -c public 10.0.9.2 ifTable')).toMatch(/^ifTable: Unknown Object Identifier/);
  });

  it('no table name prints "Must have exactly one table name" and the usage with its -C options', async () => {
    const { manager } = await lab();
    const text = await run(manager, 'snmptable -v2c -c public 10.0.9.2');
    expect(text).toMatch(/^Must have exactly one table name\nUSAGE: snmptable \[OPTIONS\] AGENT TABLE-OID\n/);
    expect(text).toContain('\t\t\t  b:       brief field names');
    expect(text).toContain('\t\t\t  w<NUM>:  print table in parts of <NUM> chars width');
  });

  it('-Cw takes the NEXT word and refuses a value atoi turns into zero, -Cz is a bad option', async () => {
    const { manager } = await lab();
    expect(await run(manager, 'snmptable -Cw -v2c 10.0.9.2 1.3.6.1.2.1.2.2')).toMatch(/\nBad -Cw option: -v2c$/);
    expect(await run(manager, 'snmptable -Cz -v2c 10.0.9.2 1.3.6.1.2.1.2.2')).toMatch(/^Bad option after -C: z\nUSAGE: snmptable /);
  });
});
