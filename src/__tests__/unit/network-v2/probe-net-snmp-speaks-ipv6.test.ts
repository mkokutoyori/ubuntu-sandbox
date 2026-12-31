/*
 * Reference: net-snmp v5.9.1 snmplib/transports/snmpIPBaseDomain.c (netsnmp_parse_ep_str: "[address]", "@interface", ":port", several colons = an IPv6 address without a port),
 * snmpIPv6BaseDomain.c (scope, the "UDP/IPv6: [address]:port" text without a local part), snmpUDPIPv6Domain.c (the prefixes udp6, ipv6, udpv6 and udpipv6, the V6ONLY listener, the source
 * messages of com2sec6), snmplib/snmp_transport.c (without a transport, udp then udp6), snmplib/vacm_conf.c (rocommunity is IPv4 only, rocommunity6 IPv6 only, authCommunity reads its source
 * with both parsers) and apps/snmptrapd_handlers.c (forward).
 * Measured before the change: `snmpget udp6:[...]` and `snmpget [...]` answered that SNMP over IPv6 is not simulated, `snmpd udp6:161` and `snmptrapd udp6:162` did not open a socket, and
 * rocommunity6 was an unknown token.
 *
 * Measured against the parent commit 40964bb82: 32 cases, 30 fall, 2 pass either way, both witnesses of the lab: the two hosts reach each other over IPv4 and IPv6, and snmpget, snmpd and
 * snmptrapd work over IPv4 as before.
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

async function run(device: LinuxPC, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
}

const PEER4 = '10.0.9.2';
const PEER6 = '2001:db8:9::2';
const SYS_NAME = '1.3.6.1.2.1.1.5.0';
const COLD_START = '1.3.6.1.6.3.1.1.5.1';
const SYSLOG = (daemon: string): string => `grep ${daemon} /var/log/syslog`;

interface UdpSeen { readonly family: 'ipv4' | 'ipv6'; readonly source: string; readonly destination: string; readonly port: number }

async function lab() {
  const manager = new LinuxPC('linux-pc', 'PC1');
  const agent = new LinuxPC('linux-pc', 'PC2');
  const cable = new Cable('c1');
  cable.connect(manager.getPort('eth0')!, agent.getPort('eth0')!);
  const wire: UdpSeen[] = [];
  const tapped = manager.getPort('eth0')!;
  const emit = tapped.sendFrame.bind(tapped);
  tapped.sendFrame = (frame) => {
    const packet = frame.payload as { type?: string; sourceIP?: unknown; destinationIP?: unknown; payload?: { type?: string; destinationPort?: number } };
    if (packet.payload?.type === 'udp') {
      wire.push({
        family: packet.type === 'ipv6' ? 'ipv6' : 'ipv4', source: String(packet.sourceIP), destination: String(packet.destinationIP),
        port: packet.payload.destinationPort ?? 0,
      });
    }
    return emit(frame);
  };
  const refusals: string[] = [];
  const answering = agent.getPort('eth0')!;
  const answer = answering.sendFrame.bind(answering);
  answering.sendFrame = (frame) => {
    const { payload } = frame.payload as { payload?: { type?: string; icmpType?: string; code?: number } };
    if (payload?.type === 'icmpv6' && payload.icmpType === 'destination-unreachable') refusals.push(`${payload.icmpType} ${payload.code}`);
    return answer(frame);
  };
  await run(manager, 'sudo su -', 'ip addr add 10.0.9.1/24 dev eth0', 'ip -6 addr add 2001:db8:9::1/64 dev eth0', 'ip link set eth0 up');
  await run(agent, 'sudo su -', `ip addr add ${PEER4}/24 dev eth0`, `ip -6 addr add ${PEER6}/64 dev eth0`, 'ip link set eth0 up', 'mkdir -p /etc/snmp');
  return { manager, agent, wire, refusals };
}

async function serve(agent: LinuxPC, config: string, ...addresses: string[]): Promise<void> {
  await run(agent, `printf '${config}' > /etc/snmp/snmpd.conf`, `snmpd ${addresses.join(' ')}`);
}

async function collect(receiver: LinuxPC, config: string, ...addresses: string[]): Promise<void> {
  await run(receiver, `printf '${config}' > /etc/snmp/snmptrapd.conf`, `snmptrapd -Lf /var/log/traps.log ${addresses.join(' ')}`);
}

const get = (peer: string, community = 'public'): string => `snmpget -v2c -c ${community} -t 0.3 -r 0 ${peer} ${SYS_NAME}`;
const trap = (peer: string): string => `snmptrap -v 2c -c public ${peer} 12345 ${COLD_START}`;
const TRAPS = 'cat /var/log/traps.log';

describe('witnesses', () => {
  it('WITNESS the lab carries both families', async () => {
    const { manager } = await lab();
    expect(await run(manager, `ping -c 1 ${PEER4}`)).toMatch(/1 received/);
    expect(await run(manager, `ping -6 -c 1 ${PEER6}`)).toMatch(/1 received/);
  });

  it('WITNESS IPv4 is served as before: snmpget, then a trap received on udp:162', async () => {
    const { manager, agent, wire } = await lab();
    await serve(agent, 'rocommunity public\\n');
    expect(await run(manager, get(PEER4))).toContain('iso.3.6.1.2.1.1.5.0 = STRING: "PC2"');
    expect(wire.filter((seen) => seen.port === 161)).toEqual([{ family: 'ipv4', source: '10.0.9.1', destination: PEER4, port: 161 }]);
    await collect(agent, 'authCommunity log public\\n');
    await run(manager, trap(PEER4));
    expect(await run(agent, TRAPS)).toMatch(/UDP: \[10\.0\.9\.1\]:\d+->\[10\.0\.9\.2\]:162/);
  });
});

describe('the clients reach an IPv6 agent', () => {
  const answered = 'iso.3.6.1.2.1.1.5.0 = STRING: "PC2"';

  it.each([
    ['udp6:[addr]', `udp6:[${PEER6}]`], ['udp6:[addr]:port', `udp6:[${PEER6}]:161`], ['the bare address, several colons and no port', PEER6],
    ['[addr]:port without a transport', `[${PEER6}]:161`], ['ipv6:', `ipv6:[${PEER6}]`], ['udpv6:', `udpv6:[${PEER6}]`], ['udpipv6:', `udpipv6:[${PEER6}]`],
    ['the transport is read without its case', `UDP6:[${PEER6}]`],
  ])('snmpget %s', async (_form, peer) => {
    const { manager, agent, wire } = await lab();
    await serve(agent, 'rocommunity6 public\\n', 'udp6:161');
    expect(await run(manager, get(peer))).toContain(answered);
    expect(wire.filter((seen) => seen.port === 161)).toEqual([{ family: 'ipv6', source: '2001:db8:9::1', destination: PEER6, port: 161 }]);
  });

  it('snmpwalk, snmpbulkget and snmpstatus share the same peer reading', async () => {
    const { manager, agent } = await lab();
    await serve(agent, 'rwcommunity6 public\\n', 'udp6:161');
    expect(await run(manager, `snmpwalk -v2c -c public udp6:[${PEER6}] 1.3.6.1.2.1.1.5`)).toContain(answered);
    expect(await run(manager, `snmpbulkget -v2c -c public udp6:[${PEER6}] 1.3.6.1.2.1.1.4`)).toContain(answered);
    expect(await run(manager, `snmpstatus -v2c -c public udp6:[${PEER6}]`)).toContain(`[UDP/IPv6: [${PEER6}]:161]`);
  });

  it('SNMPv3 authPriv crosses IPv6', async () => {
    const { manager, agent } = await lab();
    await serve(agent, 'createUser alice SHA authpass1 AES privpass1\\nrouser alice priv\\n', 'udp6:161');
    expect(await run(manager, `snmpget -v3 -l authPriv -u alice -a SHA -A authpass1 -x AES -X privpass1 udp6:[${PEER6}] ${SYS_NAME}`)).toContain(answered);
  });

  it('a name that only has an IPv6 address is reached without a transport, and through udp6:', async () => {
    const { manager, agent } = await lab();
    await run(manager, `echo '${PEER6} agent6' >> /etc/hosts`);
    await serve(agent, 'rocommunity6 public\\n', 'udp6:161');
    expect(await run(manager, get('agent6'))).toContain(answered);
    expect(await run(manager, get('udp6:agent6'))).toContain(answered);
    expect(await run(manager, get('udp:agent6'))).toContain('snmpget: Unknown host (udp:agent6)');
  });

  it('an address of the other family is an unknown host for a stated transport', async () => {
    const { manager } = await lab();
    expect(await run(manager, get(`udp6:${PEER4}`))).toContain(`snmpget: Unknown host (udp6:${PEER4})`);
    expect(await run(manager, get(`udp:[${PEER6}]`))).toContain(`snmpget: Unknown host (udp:[${PEER6}])`);
  });

  it('a link-local agent is reached through the interface of its scope', async () => {
    const { manager, agent } = await lab();
    await serve(agent, 'rocommunity6 public\\n', 'udp6:161');
    const linkLocal = agent.getPort('eth0')!.getLinkLocalIPv6()!.withScopeId(null).toString();
    expect(await run(manager, get(`udp6:[${linkLocal}%eth0]`))).toContain(answered);
  });

  it('@interface binds the socket: eth0 answers, an interface that does not exist is reported', async () => {
    const { manager, agent } = await lab();
    await serve(agent, 'rocommunity6 public\\n', 'udp6:161');
    expect(await run(manager, get(`udp6:[${PEER6}]@eth0:161`))).toContain(answered);
    expect(await run(manager, get(`udp6:[${PEER6}]@eth9:161`))).toContain('Binding socket to interface eth9 failed: No such device');
  });
});

describe('snmpd over IPv6', () => {
  it('rocommunity admits IPv4 senders only and rocommunity6 IPv6 senders only', async () => {
    const { manager, agent } = await lab();
    await serve(agent, 'rocommunity four\\nrocommunity6 six\\n', 'udp:161,udp6:161');
    expect(await run(manager, get(PEER4, 'four'))).toContain('PC2');
    expect(await run(manager, get(`udp6:[${PEER6}]`, 'six'))).toContain('PC2');
    expect(await run(manager, get(`udp6:[${PEER6}]`, 'four'))).toMatch(/^Timeout: No Response from udp6:/m);
    expect(await run(manager, get(PEER4, 'six'))).toMatch(/^Timeout: No Response from 10\.0\.9\.2/m);
  });

  it('the source of rocommunity6 decides', async () => {
    const { manager, agent } = await lab();
    await serve(agent, 'rocommunity6 near 2001:db8:9::/64\\nrocommunity6 far 2001:db8:77::/64\\nrocommunity6 host 2001:db8:9::1\\n', 'udp6:161');
    expect(await run(manager, get(PEER6, 'near'))).toContain('PC2');
    expect(await run(manager, get(PEER6, 'host'))).toContain('PC2');
    expect(await run(manager, get(PEER6, 'far'))).toMatch(/Timeout/);
  });

  it('a source rocommunity6 cannot read is reported as vacm_conf.c does and opens nothing', async () => {
    const { manager, agent } = await lab();
    await serve(agent, 'rocommunity6 a 2001:db8:9::1/64\\nrocommunity6 b 2001:db8:9::/129\\nrocommunity6 c 2001:db8:9::/zz\\nrocommunity d 2001:db8:9::1\\nrocommunity6 e nowhere.invalid\\n', 'udp6:161');
    const log = await run(agent, SYSLOG('snmpd'));
    expect(log).toContain('line 1: Error: source/mask mismatch');
    expect(log).toContain('line 2: Error: bad mask length');
    expect(log).toContain('line 3: Error: bad mask');
    expect(log).toContain('line 4: Error: cannot resolve IPv4 source hostname');
    expect(log).toContain('line 5: Error: Name or service not known');
    expect(await run(manager, get(PEER6, 'a'))).toMatch(/Timeout/);
  });

  it('a daemon on udp:161 alone does not hear IPv6: the datagram arrives and the port is closed', async () => {
    const { manager, agent, wire, refusals } = await lab();
    await serve(agent, 'rocommunity public\\nrocommunity6 public\\n');
    expect(await run(agent, 'ss -lun')).not.toMatch(/\[::\]:161\b/);
    expect(await run(manager, get(PEER6))).toMatch(/Timeout/);
    expect(wire.some((seen) => seen.family === 'ipv6' && seen.port === 161)).toBe(true);
    expect(refusals).toEqual(['destination-unreachable 4']);
    expect(await run(manager, get(PEER4))).toContain('PC2');
  });

  it('a daemon on udp6:161 alone does not hear IPv4: the socket is V6ONLY', async () => {
    const { manager, agent } = await lab();
    await serve(agent, 'rocommunity public\\nrocommunity6 public\\n', 'udp6:161');
    expect(await run(agent, 'ss -lunp')).toMatch(/\[::\]:161\b.*snmpd/);
    expect(await run(agent, 'ss -lun')).not.toMatch(/0\.0\.0\.0:161\b/);
    expect(await run(manager, get(PEER4))).toMatch(/Timeout/);
    expect(await run(manager, get(PEER6))).toContain('PC2');
  });

  it('a listener bound to an interface hears that interface only', async () => {
    const { manager, agent } = await lab();
    await serve(agent, 'rocommunity6 public\\n', 'udp6:@lo:161');
    expect(await run(agent, get('udp6:[::1]'))).toContain('PC2');
    expect(await run(manager, get(PEER6))).toMatch(/Timeout/);
    await run(agent, 'systemctl stop snmpd');
    await serve(agent, 'rocommunity6 public\\n', 'udp6:@eth9:161');
    expect(await run(agent, SYSLOG('snmpd'))).toContain('Binding socket to interface eth9 failed: No such device');
    expect(await run(agent, 'ss -lun')).not.toMatch(/:161\b/);
  });

  it('a reload keeps both sockets and applies the new sources', async () => {
    const { manager, agent } = await lab();
    await serve(agent, 'rocommunity public\\n', 'udp:161', 'udp6:161');
    expect(await run(manager, get(PEER6))).toMatch(/Timeout/);
    await run(agent, "printf 'rocommunity public\\nrocommunity6 public\\n' > /etc/snmp/snmpd.conf", 'pkill -HUP snmpd');
    expect(await run(manager, get(PEER6))).toContain('PC2');
    expect(await run(manager, get(PEER4))).toContain('PC2');
  });

  it('an IPv6 address that is not on the machine cannot be bound', async () => {
    const { agent } = await lab();
    await serve(agent, 'rocommunity6 public\\n', 'udp6:[2001:db8:9::77]:161');
    expect(await run(agent, SYSLOG('snmpd'))).toContain('couldn\'t open udp6:[2001:db8:9::77]:161 -- errno 99 ("Cannot assign requested address")');
  });

  it('a link-local listener needs the interface of its scope', async () => {
    const { manager, agent } = await lab();
    const linkLocal = agent.getPort('eth0')!.getLinkLocalIPv6()!.withScopeId(null).toString();
    await serve(agent, 'rocommunity6 public\\n', `udp6:[${linkLocal}]:161`);
    expect(await run(agent, SYSLOG('snmpd'))).toContain(`couldn't open udp6:[${linkLocal}]:161 -- errno 22 ("Invalid argument")`);
    await serve(agent, 'rocommunity6 public\\n', `udp6:[${linkLocal}%eth0]:161`);
    expect(await run(manager, get(`udp6:[${linkLocal}%eth0]`))).toContain('PC2');
    expect(await run(manager, get(PEER6))).toMatch(/Timeout/);
  });
});

describe('snmptrapd over IPv6', () => {
  it('udp:162 udp6:162 receive both families, and the IPv6 peer is written without the local address', async () => {
    const { manager, agent } = await lab();
    await collect(agent, 'authCommunity log public\\n', 'udp:162', 'udp6:162');
    await run(manager, trap(`udp6:[${PEER6}]`), trap(PEER4));
    const log = await run(agent, TRAPS);
    expect(log).toMatch(/UDP\/IPv6: \[2001:db8:9::1\]:\d+\]/);
    expect(log).not.toMatch(/UDP\/IPv6: \[2001:db8:9::1\]:\d+->/);
    expect(log).toMatch(/UDP: \[10\.0\.9\.1\]:\d+->\[10\.0\.9\.2\]:162/);
  });

  it('a daemon on udp:162 alone does not receive the IPv6 trap that reaches the machine', async () => {
    const { manager, agent, wire } = await lab();
    await collect(agent, 'authCommunity log public\\n');
    await run(manager, trap(`udp6:[${PEER6}]`));
    expect(wire.some((seen) => seen.family === 'ipv6' && seen.port === 162)).toBe(true);
    expect(await run(agent, TRAPS)).not.toContain('2001:db8:9::1');
    await run(manager, trap(PEER4));
    expect(await run(agent, TRAPS)).toContain('10.0.9.1');
  });

  it('an INFORM over IPv6 is acknowledged', async () => {
    const { manager, agent } = await lab();
    await collect(agent, 'authCommunity log public\\n', 'udp6:162');
    expect(await run(manager, `snmpinform -v 2c -c public -t 1 -r 0 udp6:[${PEER6}] 12345 ${COLD_START}`)).toBe('');
  });

  it('a negated source ends the search: the first line that matches the sender decides', async () => {
    const { manager, agent } = await lab();
    await serve(agent, 'rocommunity public !10.0.9.1\\nrocommunity public 10.0.9.0/24\\nrocommunity6 public !2001:db8:9::1\\nrocommunity6 public 2001:db8:9::/64\\nrocommunity open\\n', 'udp:161', 'udp6:161');
    expect(await run(manager, get(PEER4))).toContain('Timeout');
    expect(await run(manager, get(`udp6:[${PEER6}]`))).toContain('Timeout');
    expect(await run(manager, get(PEER4, 'open'))).toContain('STRING: "PC2"');
    await run(manager, 'ip addr del 10.0.9.1/24 dev eth0', 'ip addr add 10.0.9.7/24 dev eth0');
    expect(await run(manager, get(PEER4))).toContain('STRING: "PC2"');
  });

  it('a negated source of authCommunity refuses the sender that a later line would take', async () => {
    const { manager, agent } = await lab();
    await collect(agent, 'authCommunity log public !10.0.9.1\\nauthCommunity log public 10.0.9.0/24\\n', 'udp:162', 'udp6:162');
    await run(manager, trap(PEER4), trap(`udp6:[${PEER6}]`));
    expect(await run(agent, TRAPS)).not.toMatch(/UDP/);
    await run(manager, 'ip addr del 10.0.9.1/24 dev eth0', 'ip addr add 10.0.9.7/24 dev eth0', trap(PEER4));
    expect(await run(agent, TRAPS)).toContain('UDP: [10.0.9.7]');
  });

  it('the source of authCommunity is read by both parsers', async () => {
    const { manager, agent } = await lab();
    await collect(agent, 'authCommunity log public 2001:db8:77::/64\\n', 'udp:162', 'udp6:162');
    await run(manager, trap(`udp6:[${PEER6}]`));
    expect(await run(agent, TRAPS)).not.toContain('UDP/IPv6');
    await run(agent, 'systemctl stop snmptrapd');
    await collect(agent, 'authCommunity log public 2001:db8:9::/64\\n', 'udp:162', 'udp6:162');
    await run(manager, trap(`udp6:[${PEER6}]`), trap(PEER4));
    const log = await run(agent, TRAPS);
    expect(log).toContain('UDP/IPv6');
    expect(log).not.toContain('UDP: [10.0.9.1]');
  });

  it('forward sends the trap on to an IPv6 receiver', async () => {
    const { manager, agent } = await lab();
    await collect(manager, 'authCommunity log public\\n', 'udp6:162');
    await collect(agent, 'authCommunity net public\\nforward default udp6:[2001:db8:9::1]:162\\n', 'udp:162');
    await run(manager, trap(PEER4));
    expect(await run(manager, TRAPS)).toMatch(/UDP\/IPv6: \[2001:db8:9::2\]:\d+/);
  });
});
