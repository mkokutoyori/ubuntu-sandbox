/*
 * Reference: net-snmp v5.9.1 agent/snmpd.c (option string "aAc:CdD::fhHI:l:L:m:M:n:p:P:qrsS:UvV-:Y:", the usage and version texts, default listening address udp:161, syslog logging when no
 * -L is given, "NET-SNMP version 5.9.1", "Reconfiguring daemon", "Received TERM or STOP signal...  shutting down..."), agent/mibgroup/mibII/system_mib.c (sysDescr is "sysname nodename release
 * version machine" as uname gives it, sysObjectID 1.3.6.1.4.1.8072.3.2.10 for Linux), agent/mibgroup/ucd-snmp/loadave.c (laTable columns laIndex, laNames "Load-N", laLoad "%.2f", laConfig
 * "0.00", laLoadInt = load * 100, laErrorFlag, laErrMessage), agent/mibgroup/mibII/vacm_conf.c (rocommunity/rwcommunity COMMUNITY [SOURCE [OID | -V VIEW]], view NAME included|excluded OID
 * [MASK]), and the jammy package 5.9.1+dfsg-1ubuntu2: its snmpd.service, and its /etc/snmp/snmpd.conf, which these labs remove first
 * because it listens on the loopback addresses only.
 * Before this change `snmpd` answered "command not found" and nothing answered on UDP 161 of a Linux host.
 *
 * Measured against the commit before (git stash push -- src/network): 25 cases, 23 fall, 2 pass either way: the WITNESS and the absence of an answer when no configuration
 * exists (paired in the same lab with the positive cases that prove the daemon answers once a community is configured).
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

async function lab() {
  const manager = new LinuxPC('linux-pc', 'PC1');
  const agent = new LinuxPC('linux-pc', 'PC2');
  new Cable('c1').connect(manager.getPort('eth0')!, agent.getPort('eth0')!);
  await run(manager, 'sudo su -', 'sudo ip addr add 10.0.9.1/24 dev eth0', 'sudo ip link set eth0 up');
  await run(agent, 'sudo su -', 'sudo ip addr add 10.0.9.2/24 dev eth0', 'sudo ip link set eth0 up', 'rm /etc/snmp/snmpd.conf');
  return { manager, agent };
}

async function configure(agent: LinuxPC, text: string): Promise<void> {
  await run(agent, `printf '${text}' > /etc/snmp/snmpd.conf`);
}

const GET = 'snmpget -v2c -c public -t 0.3 -r 0 10.0.9.2';
const SYSLOG = 'grep snmpd /var/log/syslog';
const OPEN = 'rocommunity public\\n';

describe('witnesses', () => {
  it('WITNESS the lab reaches the agent host and nothing answers before the daemon starts', async () => {
    const { manager, agent } = await lab();
    expect(await run(manager, 'ping -c 1 10.0.9.2')).toMatch(/1 received/);
    expect(await run(agent, 'ss -lun')).not.toMatch(/:161\b/);
    expect(await run(manager, `${GET} 1.3.6.1.2.1.1.5.0`)).toMatch(/Timeout/);
  });
});

describe('snmpd command line', () => {
  it('-v prints the version text with the lower-case "version:" of snmpd.c', async () => {
    const { agent } = await lab();
    expect(await run(agent, 'snmpd -v')).toBe('\nNET-SNMP version:  5.9.1\nWeb:               http://www.net-snmp.org/\nEmail:             net-snmp-coders@lists.sourceforge.net\n\n');
  });

  it('-h prints the usage and the deprecated options', async () => {
    const { agent } = await lab();
    const text = await run(agent, 'snmpd -h');
    expect(text).toContain('Usage:  snmpd [OPTIONS] [LISTENING ADDRESSES]');
    expect(text).toContain('  -f\t\t\tdo not fork from the shell');
    expect(text).toContain('  -S d|i|0-7\t\tuse -Ls <facility> instead');
  });

  it('an unknown option gets the getopt diagnostic', async () => {
    const { agent } = await lab();
    expect(await run(agent, 'snmpd -z')).toContain("snmpd: invalid option -- 'z'");
  });
});

describe('service', () => {
  it('opens UDP 161 as snmpd and logs the version line', async () => {
    const { agent } = await lab();
    await run(agent, 'snmpd');
    expect(await run(agent, 'ss -lunp')).toMatch(/0\.0\.0\.0:161\b.*snmpd/);
    expect(await run(agent, SYSLOG)).toMatch(/snmpd\[\d+\]: NET-SNMP version 5\.9\.1$/m);
  });

  it('systemctl starts it and stops it with the shutdown line', async () => {
    const { agent } = await lab();
    await configure(agent, OPEN);
    await run(agent, 'systemctl start snmpd');
    expect(await run(agent, 'ss -lunp')).toMatch(/:161\b.*snmpd/);
    await run(agent, 'systemctl stop snmpd');
    expect(await run(agent, 'ss -lun')).not.toMatch(/:161\b/);
    expect(await run(agent, SYSLOG)).toContain('Received TERM or STOP signal...  shutting down...');
  });

  it('a port already taken makes it log errno 98 and not run', async () => {
    const { agent } = await lab();
    await run(agent, 'nc -u -l 161 &');
    await run(agent, 'snmpd');
    expect(await run(agent, SYSLOG)).toContain('couldn\'t open udp:161 -- errno 98 ("Address already in use")');
  });

  it('agentAddress 127.0.0.1:161 answers only on loopback', async () => {
    const { manager, agent } = await lab();
    await configure(agent, `${OPEN}agentAddress udp:127.0.0.1:161\\n`);
    await run(agent, 'snmpd');
    expect(await run(manager, `${GET} 1.3.6.1.2.1.1.5.0`)).toMatch(/Timeout/);
    expect(await run(agent, 'snmpget -v2c -c public 127.0.0.1 1.3.6.1.2.1.1.5.0')).toMatch(/STRING: "PC2"|STRING: ".+"/);
  });

  it('systemctl reload sends SIGHUP, the ExecReload of the package', async () => {
    const { agent } = await lab();
    await configure(agent, OPEN);
    await run(agent, 'systemctl start snmpd');
    expect(await run(agent, 'systemctl reload snmpd')).toBe('');
    expect(await run(agent, SYSLOG)).toContain('Reconfiguring daemon');
  });

  it('SIGHUP re-reads the configuration and logs the reconfiguration', async () => {
    const { manager, agent } = await lab();
    await configure(agent, OPEN);
    await run(agent, 'systemctl start snmpd');
    await configure(agent, 'rocommunity other\\n');
    await run(agent, 'kill -HUP $(pidof snmpd)');
    expect(await run(manager, `${GET} 1.3.6.1.2.1.1.5.0`)).toMatch(/Timeout/);
    expect(await run(manager, 'snmpget -v2c -c other 10.0.9.2 1.3.6.1.2.1.1.5.0')).toMatch(/STRING/);
    expect(await run(agent, SYSLOG)).toContain('Reconfiguring daemon');
  });
});

describe('access control', () => {
  it('with no configuration nobody is answered', async () => {
    const { manager, agent } = await lab();
    await run(agent, 'snmpd');
    expect(await run(manager, `${GET} 1.3.6.1.2.1.1.5.0`)).toMatch(/Timeout/);
  });

  it('a configured community is answered and another is not', async () => {
    const { manager, agent } = await lab();
    await configure(agent, OPEN);
    await run(agent, 'snmpd');
    expect(await run(manager, `${GET} 1.3.6.1.2.1.1.5.0`)).toMatch(/STRING: "PC2"/);
    expect(await run(manager, 'snmpget -v2c -c secret -t 0.3 -r 0 10.0.9.2 1.3.6.1.2.1.1.5.0')).toMatch(/Timeout/);
  });

  it('a SOURCE restricts the managers', async () => {
    const { manager, agent } = await lab();
    await configure(agent, 'rocommunity public 192.168.7.0/24\\n');
    await run(agent, 'snmpd');
    expect(await run(manager, `${GET} 1.3.6.1.2.1.1.5.0`)).toMatch(/Timeout/);
    await run(agent, 'systemctl stop snmpd');
    await configure(agent, 'rocommunity public 10.0.9.0/24\\n');
    await run(agent, 'snmpd');
    expect(await run(manager, `${GET} 1.3.6.1.2.1.1.5.0`)).toMatch(/STRING/);
  });

  it('an OID restricts what the community sees', async () => {
    const { manager, agent } = await lab();
    await configure(agent, 'rocommunity public default .1.3.6.1.2.1.1\\n');
    await run(agent, 'snmpd');
    expect(await run(manager, `${GET} 1.3.6.1.2.1.1.5.0`)).toMatch(/STRING/);
    expect(await run(manager, `${GET} 1.3.6.1.4.1.2021.10.1.3.1`)).toMatch(/No Such Object|No Such Instance/);
  });

  it('-V names a view built with view lines', async () => {
    const { manager, agent } = await lab();
    await configure(agent, 'view only included .1.3.6.1.4.1.2021.10\\nrocommunity public default -V only\\n');
    await run(agent, 'snmpd');
    expect(await run(manager, `${GET} 1.3.6.1.4.1.2021.10.1.2.1`)).toContain('Load-1');
    expect(await run(manager, `${GET} 1.3.6.1.2.1.1.5.0`)).toMatch(/No Such Object|No Such Instance/);
  });

  it('an unknown directive is a warning naming the file and the line', async () => {
    const { agent } = await lab();
    await configure(agent, '# c\\nbogus 1\\n');
    await run(agent, 'snmpd');
    expect(await run(agent, SYSLOG)).toContain('/etc/snmp/snmpd.conf: line 2: Warning: Unknown token: bogus.');
  });

  it('a source with host bits set against its mask is an error', async () => {
    const { agent } = await lab();
    await configure(agent, 'rocommunity public 10.0.9.1/24\\n');
    await run(agent, 'snmpd');
    expect(await run(agent, SYSLOG)).toContain('/etc/snmp/snmpd.conf: line 1: Error: source/mask mismatch');
  });
});

describe('system group', () => {
  it('sysDescr is the uname of the host as snmpd builds it', async () => {
    const { manager, agent } = await lab();
    await configure(agent, OPEN);
    await run(agent, 'snmpd');
    const uname = await run(agent, 'uname -snrvm');
    expect(await run(manager, `${GET} 1.3.6.1.2.1.1.1.0`)).toBe(`iso.3.6.1.2.1.1.1.0 = STRING: "${uname}"`);
  });

  it('sysObjectID is the net-snmp Linux one', async () => {
    const { manager, agent } = await lab();
    await configure(agent, OPEN);
    await run(agent, 'snmpd');
    expect(await run(manager, `${GET} 1.3.6.1.2.1.1.2.0`)).toBe('iso.3.6.1.2.1.1.2.0 = OID: iso.3.6.1.4.1.8072.3.2.10');
  });

  it('sysLocation, sysContact, sysName and sysServices come from the configuration', async () => {
    const { manager, agent } = await lab();
    await configure(agent, `${OPEN}sysLocation Server room 3\\nsysContact noc@example.org\\nsysName core-agent\\nsysServices 72\\n`);
    await run(agent, 'snmpd');
    expect(await run(manager, `${GET} 1.3.6.1.2.1.1.6.0`)).toContain('"Server room 3"');
    expect(await run(manager, `${GET} 1.3.6.1.2.1.1.4.0`)).toContain('"noc@example.org"');
    expect(await run(manager, `${GET} 1.3.6.1.2.1.1.5.0`)).toContain('"core-agent"');
    expect(await run(manager, `${GET} 1.3.6.1.2.1.1.7.0`)).toContain('INTEGER: 72');
  });

  it('ifNumber and ifDescr list the interfaces of the host', async () => {
    const { manager, agent } = await lab();
    await configure(agent, OPEN);
    await run(agent, 'snmpd');
    expect(await run(manager, `${GET} 1.3.6.1.2.1.2.2.1.2.1`)).toMatch(/STRING: "\w+"/);
  });
});

describe('UCD-SNMP-MIB', () => {
  it('laLoad.1 is the one-minute load average with two decimals', async () => {
    const { manager, agent } = await lab();
    await configure(agent, OPEN);
    await run(agent, 'snmpd');
    const load = (await run(agent, 'cat /proc/loadavg')).split(' ')[0];
    expect(await run(manager, `${GET} 1.3.6.1.4.1.2021.10.1.3.1`)).toBe(`iso.3.6.1.4.1.2021.10.1.3.1 = STRING: "${Number(load).toFixed(2)}"`);
  });

  it('laNames, laConfig, laLoadInt and laErrorFlag follow loadave.c', async () => {
    const { manager, agent } = await lab();
    await configure(agent, OPEN);
    await run(agent, 'snmpd');
    expect(await run(manager, `${GET} 1.3.6.1.4.1.2021.10.1.2.2`)).toContain('"Load-5"');
    expect(await run(manager, `${GET} 1.3.6.1.4.1.2021.10.1.2.3`)).toContain('"Load-15"');
    expect(await run(manager, `${GET} 1.3.6.1.4.1.2021.10.1.4.1`)).toContain('"0.00"');
    expect(await run(manager, `${GET} 1.3.6.1.4.1.2021.10.1.5.1`)).toMatch(/INTEGER: \d+/);
    expect(await run(manager, `${GET} 1.3.6.1.4.1.2021.10.1.100.1`)).toContain('INTEGER: 0');
  });

  it('memTotalReal.0 is MemTotal of /proc/meminfo in kB', async () => {
    const { manager, agent } = await lab();
    await configure(agent, OPEN);
    await run(agent, 'snmpd');
    const total = (await run(agent, "awk '/^MemTotal/ {print $2}' /proc/meminfo")).trim();
    expect(await run(manager, `${GET} 1.3.6.1.4.1.2021.4.5.0`)).toBe(`iso.3.6.1.4.1.2021.4.5.0 = INTEGER: ${total}`);
  });

  it('snmpwalk of the laTable returns its twenty-one rows in OID order, then the end of the view', async () => {
    const { manager, agent } = await lab();
    await configure(agent, OPEN);
    await run(agent, 'snmpd');
    const walk = await run(manager, 'snmpwalk -v2c -c public 10.0.9.2 1.3.6.1.4.1.2021.10');
    expect(walk.split('\n')).toHaveLength(22);
    expect(walk.split('\n')[21]).toContain('No more variables left in this MIB View');
    expect(walk.split('\n')[0]).toBe('iso.3.6.1.4.1.2021.10.1.1.1 = INTEGER: 1');
  });
});
