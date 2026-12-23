/*
 * Reference: net-snmp v5.9.1 apps/snmptrap.c (the parameters of -v 1 "enterprise-oid agent trap-type specific-type uptime" and -v 2c "uptime trapoid", the checks and their wording
 * "Missing up-time parameter", "Missing trap-oid parameter", "Cannot send INFORM as SNMPv1 PDU", "<oid>: Missing type/value for variable", the usage with its -v 1 / -v 2 lines, an
 * empty uptime meaning the uptime of the host, snmpinform = snmptrap -Ci, "snmpinform: Timeout"), snmplib/snmp_api.c snmp_add_var (the type letters i u c C t a o s x d n b, "Bad value
 * notation", "Value out of range", "Bad variable type", the detail in parentheses) and snmplib/tools.c (snmp_hex_to_binary, snmp_decimal_to_binary).
 * Before this change `snmptrap` and `snmpinform` answered "command not found", and the client session could neither send a notification nor an INFORM request.
 * The receiver of this lab is a UDP listener on port 162 of a second host that records the PDU and acknowledges an INFORM with a get-response, as snmptrapd does.
 *
 * Measured against the commit before (git stash of src/network): see the commit message for the count; the WITNESS (the lab's receiver is bound) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters, IPAddress } from '@/network/core/types';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import type { SnmpMessage, SnmpPacket } from '@/network/snmp/types';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance(); Logger.clear();
});

async function run(d: { executeCommand(c: string): Promise<string> }, ...lines: string[]): Promise<string> {
  let last = '';
  for (const l of lines) last = await d.executeCommand(l);
  return last;
}

async function lab(options: { acknowledge?: boolean } = {}) {
  const sender = new LinuxPC('linux-pc', 'PC1');
  const receiver = new LinuxPC('linux-pc', 'PC2');
  new Cable('c1').connect(sender.getPort('eth0')!, receiver.getPort('eth0')!);
  await run(sender, 'sudo ip addr add 10.0.9.1/24 dev eth0', 'sudo ip link set eth0 up');
  await run(receiver, 'sudo ip addr add 10.0.9.2/24 dev eth0', 'sudo ip link set eth0 up');
  const received: SnmpMessage[] = [];
  const host = receiver as unknown as {
    udpBind(port: number, listener: (event: { sourceIP: unknown; udp: { payload: unknown; sourcePort: number } }) => void, processName?: string): number | false;
    sendUdpDatagram(request: { destination: IPAddress; destinationPort: number; sourcePort: number; payload: unknown; payloadBytes: number }): boolean;
  };
  const bound = host.udpBind(162, ({ sourceIP, udp }) => {
    const message = udp.payload as SnmpMessage;
    received.push(message);
    if (message.pduType === 'inform-request' && options.acknowledge !== false) {
      const reply: SnmpPacket = { ...(message as SnmpPacket), pduType: 'get-response' };
      host.sendUdpDatagram({ destination: sourceIP as IPAddress, destinationPort: udp.sourcePort, sourcePort: 162, payload: reply, payloadBytes: 64 });
    }
  }, 'snmptrapd');
  return { sender, received, bound };
}

const SYS_UPTIME = '1.3.6.1.2.1.1.3.0';
const TRAP_OID = '1.3.6.1.6.3.1.1.4.1.0';
const COLD_START = '1.3.6.1.6.3.1.1.5.1';

describe('snmptrap', () => {
  it('WITNESS the receiver of the lab is bound to UDP 162', async () => {
    expect((await lab()).bound).toBe(162);
  });

  it('-v 2c sends a trap-v2 with sysUpTime.0 and snmpTrapOID.0 first, to UDP 162 by default', async () => {
    const { sender, received } = await lab();
    expect(await run(sender, `snmptrap -v 2c -c public 10.0.9.2 12345 ${COLD_START}`)).toBe('');
    expect(received).toHaveLength(1);
    const trap = received[0] as SnmpPacket;
    expect(trap).toMatchObject({ pduType: 'trap-v2', version: 'v2c', community: 'public' });
    expect(trap.varBindings[0]).toMatchObject({ oid: SYS_UPTIME, value: { type: 'timeticks', value: 12345 } });
    expect(trap.varBindings[1]).toMatchObject({ oid: TRAP_OID, value: { type: 'object-id', value: COLD_START } });
  });

  it('an empty uptime is the uptime of the host', async () => {
    const { sender, received } = await lab();
    await run(sender, `snmptrap -v 2c -c public 10.0.9.2 "" ${COLD_START}`);
    const ticks = (received[0] as SnmpPacket).varBindings[0].value.value as number;
    const uptime = Number.parseFloat((await run(sender, 'cat /proc/uptime')).split(' ')[0]);
    expect(Math.abs(ticks - Math.floor(uptime * 100))).toBeLessThan(500);
  });

  it('the OID TYPE VALUE triples are typed by the letter', async () => {
    const { sender, received } = await lab();
    await run(sender, `snmptrap -v 2c -c public 10.0.9.2 1 ${COLD_START} 1.3.6.1.2.1.1.5.0 s "edge" 1.3.6.1.2.1.2.2.1.1.1 i 7 1.3.6.1.2.1.2.2.1.1.2 u 8 1.3.6.1.2.1.4.20.1.1.1 a 10.1.2.3 1.3.6.1.2.1.1.2.0 o 1.3.6.1.4.1.9 1.3.6.1.2.1.1.9.0 x "0a ff" 1.3.6.1.2.1.1.9.1 n ""`);
    const bindings = (received[0] as SnmpPacket).varBindings.slice(2);
    expect(bindings.map((b) => b.value.type)).toEqual(['octet-string', 'integer', 'gauge32', 'ipv4', 'object-id', 'octet-string', 'null']);
    expect(Array.from(bindings[5].value.value as Uint8Array)).toEqual([0x0a, 0xff]);
    expect(bindings[3].value.value).toBe('10.1.2.3');
  });

  it('-v 1 sends a trap-v1 with the enterprise, the agent address, the generic and specific types', async () => {
    const { sender, received } = await lab();
    expect(await run(sender, 'snmptrap -v 1 -c public 10.0.9.2 1.3.6.1.4.1.8072 10.0.9.1 6 17 4242')).toBe('');
    expect(received[0]).toMatchObject({ pduType: 'trap-v1', enterprise: '1.3.6.1.4.1.8072', genericTrap: 6, specificTrap: 17, timestamp: 4242, community: 'public' });
    expect((received[0] as unknown as { agentAddress: IPAddress }).agentAddress.toString()).toBe('10.0.9.1');
  });

  it('-v 1 with empty enterprise and agent uses the default enterprise and the address of the host', async () => {
    const { sender, received } = await lab();
    await run(sender, 'snmptrap -v 1 -c public 10.0.9.2 "" "" 0 0 ""');
    expect(received[0]).toMatchObject({ enterprise: '1.3.6.1.4.1.3.1.1', genericTrap: 0, specificTrap: 0 });
    expect((received[0] as unknown as { agentAddress: IPAddress }).agentAddress.toString()).toBe('10.0.9.1');
  });

  it('a port in the agent name is honoured', async () => {
    const { sender, received } = await lab();
    await run(sender, `snmptrap -v 2c -c public 10.0.9.2:162 1 ${COLD_START}`);
    expect(received).toHaveLength(1);
  });

  it.each([
    ['snmptrap -v 2c -c public 10.0.9.2', 'Missing up-time parameter'],
    ['snmptrap -v 2c -c public 10.0.9.2 1', 'Missing trap-oid parameter'],
    ['snmptrap -v 1 -c public 10.0.9.2', 'No enterprise oid'],
    ['snmptrap -v 1 -c public 10.0.9.2 1.3.6.1.4.1.8072', 'Missing agent parameter'],
    ['snmptrap -v 1 -c public 10.0.9.2 1.3.6.1.4.1.8072 10.0.9.1', 'Missing generic-trap parameter'],
    ['snmptrap -v 1 -c public 10.0.9.2 1.3.6.1.4.1.8072 10.0.9.1 6', 'Missing specific-trap parameter'],
    ['snmptrap -v 1 -c public 10.0.9.2 1.3.6.1.4.1.8072 10.0.9.1 6 1', 'Missing uptime parameter'],
  ])('%s: "%s" and the usage', async (line, message) => {
    const { sender, received } = await lab();
    const out = await run(sender, line);
    expect(out.split('\n')[0]).toBe(message);
    expect(out).toContain('USAGE: snmptrap ');
    expect(out).toContain('-v 2 TRAP-PARAMETERS:');
    expect(received).toEqual([]);
  });

  it('a variable without its type and value is refused, and nothing is sent', async () => {
    const { sender, received } = await lab();
    expect(await run(sender, `snmptrap -v 2c -c public 10.0.9.2 1 ${COLD_START} 1.3.6.1.2.1.1.5.0 s`)).toBe('1.3.6.1.2.1.1.5.0: Missing type/value for variable');
    expect(received).toEqual([]);
  });

  it.each([
    ['i abc', '1.3.6.1.2.1.1.5.0: Value out of range (abc)'],
    ['u abc', '1.3.6.1.2.1.1.5.0: Bad value notation (abc)'],
    ['a 999.1.1.1', '1.3.6.1.2.1.1.5.0: Bad value notation (999.1.1.1)'],
    ['x zz', '1.3.6.1.2.1.1.5.0: Bad value notation (zz)'],
    ['q 1', '1.3.6.1.2.1.1.5.0: Bad variable type ("q")'],
  ])('the variable "%s" is refused: %s', async (typed, message) => {
    const { sender, received } = await lab();
    expect(await run(sender, `snmptrap -v 2c -c public 10.0.9.2 1 ${COLD_START} 1.3.6.1.2.1.1.5.0 ${typed}`)).toBe(message);
    expect(received).toEqual([]);
  });

  it('an unknown trap OID is refused', async () => {
    const { sender } = await lab();
    expect(await run(sender, 'snmptrap -v 2c -c public 10.0.9.2 1 nosuch-trap')).toContain('nosuch-trap: Unknown Object Identifier');
  });

  it('an unknown host is named, with the name of snmptrap', async () => {
    const { sender } = await lab();
    expect(await run(sender, `snmptrap -v 2c -c public nobody.invalid 1 ${COLD_START}`)).toContain('snmptrap: Unknown host (nobody.invalid)');
  });

  it('-Ci turns the trap into an INFORM', async () => {
    const { sender, received } = await lab();
    expect(await run(sender, `snmptrap -v 2c -c public -Ci 10.0.9.2 1 ${COLD_START}`)).toBe('');
    expect(received[0]).toMatchObject({ pduType: 'inform-request' });
  });

  it('an unknown -C flag is refused', async () => {
    const { sender } = await lab();
    expect(await run(sender, 'snmptrap -v 2c -c public -Cz 10.0.9.2 1 1.3.6')).toContain('Unknown flag passed to -C: z');
  });
});

describe('snmpinform', () => {
  it('sends an inform-request and succeeds once the receiver acknowledges it', async () => {
    const { sender, received } = await lab();
    expect(await run(sender, `snmpinform -v 2c -c public 10.0.9.2 7 ${COLD_START}; echo status=$?`)).toBe('status=0');
    expect(received).toHaveLength(1);
    const inform = received[0] as SnmpPacket;
    expect(inform).toMatchObject({ pduType: 'inform-request', version: 'v2c' });
    expect(inform.varBindings[0].oid).toBe(SYS_UPTIME);
    expect(inform.varBindings[1].oid).toBe(TRAP_OID);
  });

  it('without an acknowledgement it answers "snmpinform: Timeout", exit status 1, after the retries', async () => {
    const { sender, received } = await lab({ acknowledge: false });
    const out = await run(sender, `snmpinform -v 2c -c public -t 0.2 -r 2 10.0.9.2 7 ${COLD_START}; echo status=$?`);
    expect(out).toBe('snmpinform: Timeout\nstatus=1');
    expect(received).toHaveLength(3);
  });

  it('cannot be sent as SNMPv1', async () => {
    const { sender, received } = await lab();
    expect(await run(sender, 'snmpinform -v 1 -c public 10.0.9.2 1.3.6.1.4.1.8072 10.0.9.1 6 1 1')).toBe('Cannot send INFORM as SNMPv1 PDU');
    expect(received).toEqual([]);
  });

  it('prints its own name in the usage', async () => {
    const { sender } = await lab();
    expect(await run(sender, 'snmpinform -v 2c -c public 10.0.9.2')).toContain('USAGE: snmpinform ');
  });
});
