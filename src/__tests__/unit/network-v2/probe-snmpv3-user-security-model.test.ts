/*
 * Probe: SNMPv3 with the user-based security model, on the wire. Before this change no machine spoke it: net-snmp's clients answered
 * "SNMPv3 is not simulated", snmpd and snmptrapd set `createUser`, `rouser` and `authUser` aside, and a FortiGate refused
 * `set security-level auth-priv`.
 * Authority: net-snmp v5.9.1, snmplib/snmpusm.c (order of the checks, the six reports, the 150 s window), keytools.c (Ku, Kul, both key
 * extensions), snmpv3.c and snmp_parse_args.c (options and their messages), snmp_api.c (error texts); RFC 3414 appendix A.3 for the key
 * vectors; FortiOS 7.6.7 CLI reference, config system snmp user; the FortiGate engine ID (8000304404 and the serial number in ASCII)
 * as Fortinet's technical tip 206871 gives it.
 *
 * On e75895920 the whole file fails to load, the modules under src/network/snmp/v3 being new. The assertions that would hold there
 * are the witness (echo, and SNMPv2c silent without a community).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { bytesToHex } from '@/crypto/encoding';
import { localizeCredentials, localizeKey, passphraseToKey, type UsmCredentials, type UsmPrivProtocol } from '@/network/snmp/v3/UsmKeys';
import { decodeScopedPdu, encodeScopedPdu } from '@/network/snmp/v3/SnmpV3Message';
import { isAuthentic, protect, readScopedPdu } from '@/network/snmp/v3/UsmSecurity';
import { v, vb, type SnmpPacket } from '@/network/snmp/types';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

interface Device { executeCommand(command: string): Promise<string> }

let clock: VirtualTimeScheduler;

beforeEach(() => {
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

async function type(device: Device, lines: readonly string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
}

async function on(device: Device, command: string): Promise<string> {
  let settled = false;
  const answer = device.executeCommand(command);
  void answer.finally(() => { settled = true; });
  while (!settled) {
    clock.advance(200);
    await new Promise(resolve => setImmediate(resolve));
  }
  return answer;
}

const AUTH = 'Audit-Auth-2026';
const PRIV = 'Audit-Priv-2026';
const SYS_NAME = '1.3.6.1.2.1.1.5.0';
const LOCATION = '1.3.6.1.2.1.1.6.0';

const user = (level: string, ...extra: readonly string[]): string[] => ['config system snmp user', 'edit auditor', `set security-level ${level}`,
  ...(level === 'no-auth-no-priv' ? [] : ['set auth-proto sha256', `set auth-pwd ${AUTH}`]),
  ...(level === 'auth-priv' ? ['set priv-proto aes256', `set priv-pwd ${PRIV}`] : []), ...extra, 'next', 'end'];

async function lab(...configuration: readonly string[]) {
  const fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const nms = new LinuxServer('linux-server', 'NMS', 0, 0);
  nms.powerOn();
  new Cable('c').connect(fw.getPort('port1')!, nms.getPorts()[0]);
  await type(nms, ['sudo ip addr add 10.9.0.10/24 dev eth0', 'sudo ip link set eth0 up']);
  await type(fw, ['config system interface', 'edit port1', 'set mode static', 'set ip 10.9.0.1 255.255.255.0', 'set allowaccess ping snmp', 'next', 'end',
    'config system snmp sysinfo', 'set status enable', 'set location "Room 12"', 'end', ...(configuration.length > 0 ? configuration : user('auth-priv'))]);
  return { fw, nms };
}

const FULL = `-v3 -l authPriv -u auditor -a SHA-256 -A ${AUTH} -x AES-256 -X ${PRIV}`;

const request = (requestId = 7): SnmpPacket => ({
  type: 'snmp', version: 'v2c', community: '', pduType: 'get-request', requestId, errorStatus: 'no-error', errorIndex: 0,
  varBindings: [vb(SYS_NAME, v('null', null))],
});

describe('keys and messages', () => {
  const ENGINE = Uint8Array.from([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2]);

  it('derives the MD5 and SHA keys of RFC 3414 appendix A.3', () => {
    expect(bytesToHex(passphraseToKey('md5', 'maplesyrup'))).toBe('9faf3283884e92834ebc9847d8edd963');
    expect(bytesToHex(localizeKey('md5', passphraseToKey('md5', 'maplesyrup'), ENGINE))).toBe('526f5eed9fcce26f8964c2930787d82b');
    expect(bytesToHex(passphraseToKey('sha1', 'maplesyrup'))).toBe('9fb5cc0381497b3793528939ff788d5d79145211');
    expect(bytesToHex(localizeKey('sha1', passphraseToKey('sha1', 'maplesyrup'), ENGINE))).toBe('6695febc9288e36282235fc7151f128497b38f3f');
  });

  it('a scoped PDU survives its encoding', () => {
    const pdu: SnmpPacket = { ...request(), pduType: 'get-response', varBindings: [
      vb(SYS_NAME, v('octet-string', 'FGT')), vb('1.3.6.1.2.1.1.3.0', v('timeticks', 4_294_967_295)), vb('1.3.6.1.2.1.1.7.0', v('integer', -129)),
      vb('1.3.6.1.2.1.31.1.1.1.6.1', v('counter64', '18446744073709551615')), vb('1.3.6.1.2.1.1.2.0', v('object-id', '1.3.6.1.4.1.12356.101.1.30')),
      vb('1.3.6.1.2.1.4.20.1.1.10.9.0.1', v('ipv4', '10.9.0.1')), vb('1.3.6.1.9', v('no-such-object', null))] };
    expect(decodeScopedPdu(encodeScopedPdu({ contextEngineId: ENGINE, contextName: 'ctx', pdu }))).toEqual({ contextEngineId: ENGINE, contextName: 'ctx', pdu });
  });

  it.each<UsmPrivProtocol>(['des', 'aes128', 'aes192', 'aes256', 'aes256-cisco'])('%s hides the PDU and gives it back', (protocol) => {
    const credentials: UsmCredentials = { auth: { protocol: 'sha1', passphrase: AUTH }, priv: { protocol, passphrase: PRIV } };
    const keys = localizeCredentials(credentials, ENGINE);
    const message = protect({ messageId: 7, level: 'auth-priv', reportable: true, engineId: ENGINE, clock: { boots: 1, time: 90 }, userName: 'auditor',
      scoped: { contextEngineId: ENGINE, contextName: '', pdu: request() } }, keys)!;
    expect(message.data.kind).toBe('encrypted');
    expect(isAuthentic(message, keys)).toBe(true);
    const reading = readScopedPdu(message, keys);
    expect(reading.kind === 'read' && reading.scoped.pdu).toEqual(request());
  });

  it('one changed octet breaks the authentication', () => {
    const keys = localizeCredentials({ auth: { protocol: 'sha512', passphrase: AUTH } }, ENGINE);
    const message = protect({ messageId: 7, level: 'auth-no-priv', reportable: true, engineId: ENGINE, clock: { boots: 1, time: 90 }, userName: 'auditor',
      scoped: { contextEngineId: ENGINE, contextName: '', pdu: request() } }, keys)!;
    expect(isAuthentic(message, keys)).toBe(true);
    expect(isAuthentic({ ...message, messageId: 8 }, keys)).toBe(false);
  });
});

describe('a FortiGate queried with SNMPv3', () => {
  it('witness: the station reaches the firewall, and SNMPv2c gets no answer without a community', async () => {
    const { nms } = await lab();
    expect(await on(nms, 'ping -c 1 10.9.0.1')).toContain('1 received');
    expect(await on(nms, `snmpget -v2c -r 0 -c public 10.9.0.1 ${SYS_NAME}`)).toContain('Timeout');
  });

  it('answers the user who holds both keys', async () => {
    const { nms } = await lab();
    expect(await on(nms, `snmpget ${FULL} 10.9.0.1 ${LOCATION}`)).toBe('iso.3.6.1.2.1.1.6.0 = STRING: "Room 12"');
  });

  it('net-snmp names each refusal', async () => {
    const { nms } = await lab();
    expect(await on(nms, `snmpget ${FULL.replace(AUTH, 'wrong-password')} 10.9.0.1 ${SYS_NAME}`))
      .toBe('snmpget: Authentication failure (incorrect password, community or key)');
    expect(await on(nms, `snmpget ${FULL.replace('auditor', 'nobody')} 10.9.0.1 ${SYS_NAME}`)).toBe('snmpget: Unknown user name');
    expect(await on(nms, `snmpget ${FULL.replace(AUTH, 'short')} 10.9.0.1 ${SYS_NAME}`)).toContain('below the length requirements of the USM (min=8)');
  });

  it('a wrong privacy key leaves the agent silent', async () => {
    const { nms } = await lab();
    expect(await on(nms, `snmpget -r 0 ${FULL.replace(PRIV, 'wrong-password')} 10.9.0.1 ${SYS_NAME}`)).toContain('Timeout: No Response');
  });

  it('refuses a level under the one of the user, and a level the user has no key for', async () => {
    const strict = await lab();
    expect(await on(strict.nms, `snmpget -v3 -l authNoPriv -u auditor -a SHA-256 -A ${AUTH} 10.9.0.1 ${SYS_NAME}`)).toContain('authorizationError');
    const loose = await lab(...user('auth-no-priv'));
    expect(await on(loose.nms, `snmpget ${FULL} 10.9.0.1 ${SYS_NAME}`)).toBe('snmpget: Unsupported security level');
  });

  it('`queries disable` and `status disable` silence the agent for that user', async () => {
    for (const setting of ['set queries disable', 'set status disable']) {
      const { nms } = await lab(...user('auth-priv', setting));
      expect(await on(nms, `snmpget -r 0 ${FULL} 10.9.0.1 ${SYS_NAME}`)).toBe('snmpget: Timeout');
    }
  });

  it('refuses a protected user without its password', async () => {
    const { fw } = await lab();
    expect(await type(fw, ['config system snmp user', 'edit other', 'set security-level auth-priv', 'set auth-pwd Another-2026', 'next']))
      .toContain("Attribute 'priv-pwd' MUST be set.");
  });
});

describe('SNMPv3 notifications', () => {
  it('snmptrapd logs an encrypted linkDown once it knows the engine and the user', async () => {
    const { fw, nms } = await lab(...user('auth-priv', 'set notify-hosts 10.9.0.10'));
    const serial = /Serial-Number: (\S+)/.exec(await type(fw, ['get system status']))![1];
    const engine = `8000304404${[...serial].map(letter => letter.charCodeAt(0).toString(16)).join('')}`;
    const shut = ['config system interface', 'edit port2', 'set status down', 'next', 'end'];
    const open = ['config system interface', 'edit port2', 'set status up', 'next', 'end'];
    await type(nms, [`echo 'createUser -e 0x${engine} auditor SHA-256 ${AUTH} AES-256 ${PRIV}' | sudo tee /etc/snmp/snmptrapd.conf`,
      "echo 'authUser log auditor priv' | sudo tee -a /etc/snmp/snmptrapd.conf", 'sudo systemctl start snmptrapd']);
    await type(fw, shut);
    expect(await type(nms, ['sudo grep "Trap" /var/log/syslog'])).toContain('OID: iso.3.6.1.6.3.1.1.5.3');
    await type(nms, [`echo 'createUser -e 0x${engine} auditor SHA-256 other-password AES-256 ${PRIV}' | sudo tee /etc/snmp/snmptrapd.conf`,
      "echo 'authUser log auditor priv' | sudo tee -a /etc/snmp/snmptrapd.conf", 'sudo systemctl restart snmptrapd']);
    await type(fw, open);
    expect(await type(nms, ['sudo grep "Trap" /var/log/syslog'])).not.toContain('OID: iso.3.6.1.6.3.1.1.5.4');
  });
});

describe('net-snmp agent', () => {
  it('snmpd serves the users of createUser with the rights of rouser', async () => {
    const { nms } = await lab();
    await type(nms, [`echo 'createUser reader SHA-256 ${AUTH} AES ${PRIV}' | sudo tee -a /etc/snmp/snmpd.conf`,
      "echo 'rouser reader priv' | sudo tee -a /etc/snmp/snmpd.conf", "echo 'agentAddress udp:161' | sudo tee -a /etc/snmp/snmpd.conf",
      `echo 'createUser stranger SHA-256 ${AUTH}' | sudo tee -a /etc/snmp/snmpd.conf`, 'sudo systemctl restart snmpd']);
    const reader = `-v3 -u reader -a SHA-256 -A ${AUTH} -x AES -X ${PRIV}`;
    expect(await on(nms, `snmpget -l authPriv ${reader} 10.9.0.10 ${SYS_NAME}`)).toContain('STRING:');
    expect(await on(nms, `snmpget -l authNoPriv ${reader} 10.9.0.10 ${SYS_NAME}`)).toContain('authorizationError');
    expect(await on(nms, `snmpget -v3 -l authNoPriv -u stranger -a SHA-256 -A ${AUTH} 10.9.0.10 ${SYS_NAME}`)).not.toContain('STRING:');
  });
});
