/*
 * Reference: net-snmp v5.9.1 apps/snmpdelta.c (main loop: the first poll only records a baseline, the next ones print "<descriptor> /<period> sec: <delta>" with the unsigned 32-bit
 * difference; -Ct reads sysUpTime in the same GET and prints "/sec: %.2f" scaled by the agent time; -Cm appends "\t(Max: …)"; -Cs prefixes " [hh:mm:ss m/d]" ("[hh:mm m/d]" when the period is
 * a whole number of minutes and -Ck is not given); wait_for_period waits (seconds to the next hour) % period, a full period when that is zero; "Missing variable in reply", "Failed object:",
 * "Timeout: No Response from <agent>", "Error in packet: …"; the usage text; sprint_descriptor, which with no MIB loaded leaves the whole numeric name). The loop never ends, so it runs as
 * a terminal stream plan (LinuxStreamPlans, like vmstat) and is probed through its engine: SnmpdeltaRun. The registry command only parses and says it needs a terminal.
 * Refused naming the option, not stored: -Cl, -CF, -CP, -CT, -CS, -CL (log files, variables from a file, peaks, table form, sum file).
 * Before this change `snmpdelta` answered "command not found".
 *
 * Measured against the commit before (git stash push -- src/network src/terminal): 8 cases, 8 fall (the engine does not exist: the witness is the snmpget that feeds each case, asserted inside it).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { MACAddress, resetCounters } from '@/network/core/types';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { Cable } from '@/network/hardware/Cable';
import { startSnmpdelta } from '@/network/snmp/netsnmp/Snmpdelta';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance(); Logger.clear();
});

async function run(d: { executeCommand(c: string): Promise<string> }, ...lines: string[]): Promise<string> {
  let last = '';
  for (const l of lines) last = await d.executeCommand(l);
  return last;
}

async function lab() {
  const manager = new LinuxPC('linux-pc', 'PC1');
  const agent = new LinuxPC('linux-pc', 'PC2');
  new Cable('c1').connect(manager.getPort('eth0')!, agent.getPort('eth0')!);
  await run(manager, 'sudo su -', 'sudo ip addr add 10.0.9.1/24 dev eth0', 'sudo ip link set eth0 up');
  await run(agent, 'sudo su -', 'sudo ip addr add 10.0.9.2/24 dev eth0', 'sudo ip link set eth0 up', 'mkdir -p /etc/snmp',
    "printf 'rocommunity public\\n' > /etc/snmp/snmpd.conf", 'systemctl start snmpd');
  expect(await manager.executeCommand('snmpget -v2c -c public 10.0.9.2 1.3.6.1.2.1.1.5.0')).toContain('PC2');
  return { manager, agent };
}

const OCTETS = '1.3.6.1.2.1.2.2.1.10.1';
const BASE = ['-v2c', '-c', 'public', '-t', '0.5', '-r', '0'];

async function started(manager: LinuxPC, ...rest: string[]) {
  const result = await startSnmpdelta(manager.netSnmpToolHost(), [...BASE, ...rest, '10.0.9.2', OCTETS]);
  if ('outcome' in result) throw new Error(result.outcome.stderr);
  return result.run;
}

const stamp = (): string => '[10:00:00 1/2]';

describe('polling', () => {
  it('the first poll is only a baseline, the second prints the delta under the numeric descriptor', async () => {
    const { manager } = await lab();
    const delta = await started(manager as LinuxPC);
    expect((await delta.poll(stamp)).lines).toEqual([]);
    const second = await delta.poll(stamp);
    expect(second.lines).toHaveLength(1);
    expect(second.lines[0]).toMatch(/^iso\.3\.6\.1\.2\.1\.2\.2\.1\.10\.1 \/1 sec: [1-9]\d*$/);
    delta.close();
  });

  it('-Cp sets the period shown, -Cm appends the maximum, -Cs prefixes the time', async () => {
    const { manager } = await lab();
    const delta = await started(manager as LinuxPC, '-Cm', '-Cs', '-Cp', '5');
    await delta.poll(stamp);
    expect((await delta.poll(stamp)).lines[0]).toMatch(/^\[10:00:00 1\/2\] iso\.3\.6\.1\.2\.1\.2\.2\.1\.10\.1 \/5 sec: [1-9]\d*\t\(Max: [1-9]\d*\)$/);
    delta.close();
  });

  it('-Ct scales by the agent clock and prints "/sec: x.xx"', async () => {
    const env = await lab();
    const { manager } = env;
    const advance = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 60); });
    await advance();
    const delta = await started(manager as LinuxPC, '-Ct');
    await delta.poll(stamp);
    await advance();
    expect((await delta.poll(stamp)).lines[0]).toMatch(/^iso\.3\.6\.1\.2\.1\.2\.2\.1\.10\.1 \/sec: \d+\.\d{2}$/);
    delta.close();
  });

  it('a wrong community ends the run with the net-snmp timeout text', async () => {
    const { manager } = await lab();
    const result = await startSnmpdelta((manager as LinuxPC).netSnmpToolHost(), ['-v2c', '-c', 'wrong', '-t', '0.3', '-r', '0', '10.0.9.2', OCTETS]);
    if ('outcome' in result) throw new Error('unexpected');
    const polled = await result.run.poll(stamp);
    expect(polled.stop).toBe(true);
    expect(polled.errors).toEqual(['Timeout: No Response from 10.0.9.2']);
    result.run.close();
  });

  it('the first wait is (seconds to the next hour) % period, a whole period when that is zero', async () => {
    const { manager } = await lab();
    const delta = await started(manager as LinuxPC, '-Cp', '60');
    expect(delta.firstWaitSeconds(3590)).toBe(10);
    expect(delta.firstWaitSeconds(0)).toBe(60);
    delta.close();
  });
});

describe('arguments', () => {
  it('no oid prints the net-snmp usage', async () => {
    const { manager } = await lab();
    const result = await startSnmpdelta((manager as LinuxPC).netSnmpToolHost(), [...BASE, '10.0.9.2']);
    if (!('outcome' in result)) throw new Error('unexpected');
    expect(result.outcome.stderr).toMatch(/^Usage: snmpdelta \[-Cf\] \[-CF commandFile\] \[-Cl\] \[-CL SumFileName\]\n\t\[-Cs\] \[-Ck\] \[-Ct\] \[-CS\] \[-Cv vars\/pkt\] \[-Cp period\]\n\t\[-CP peaks\] \[OPTIONS\] AGENT oid \[oid \.\.\.\]/);
    expect(result.outcome.stderr).toContain('snmpdelta specific options');
    expect(result.outcome.exitCode).toBe(1);
  });

  it('what the simulator cannot do is refused naming the option', async () => {
    const { manager } = await lab();
    const result = await startSnmpdelta((manager as LinuxPC).netSnmpToolHost(), [...BASE, '-CT', '10.0.9.2', OCTETS]);
    if (!('outcome' in result)) throw new Error('unexpected');
    expect(result.outcome.stderr).toBe('snmpdelta: -CT (the tabular form) is not simulated');
  });

  it('the registry command says it needs a terminal instead of running forever', async () => {
    const { manager } = await lab();
    expect(await manager.executeCommand(`snmpdelta -v2c -c public 10.0.9.2 ${OCTETS}`)).toContain('runs only as the foreground command of a terminal');
  });
});
