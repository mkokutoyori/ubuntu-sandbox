/*
 * EAP inside IKEv2 between two IOS routers, the responder relaying it to a RADIUS server.
 *
 * Authority: Cisco IOS Security Command Reference (official_docs), pages `authentication (IKEv2 profile)`, `aaa authentication (IKEv2 profile)`,
 * `crypto eap credentials`; Cisco FlexVPN client guide for the credentials dialogue; FreeRADIUS 3.2.7 (rlm_eap, rlm_eap_md5, rlm_eap_gtc,
 * rlm_eap_mschapv2) for the server; RFC 3748 for the Nak, RFC 7296 section 2.16 for EAP in IKE_AUTH.
 *
 * Measured before the change: the EAP forms of `authentication` were refused or without effect, `crypto eap credentials` did not exist, a single remote
 * method was kept and none was compared, the keys written in the profile were ignored, the RADIUS server knew neither GTC nor bare MSCHAPv2.
 *
 * Discriminated on the commit before the change (without the RADIUS method setting, which did not exist): 16 of the 23 cases fall. The seven others pass
 * either way: "witness" proves that the certificate lab carries traffic; "needs the authentication list", "needs a certificate-based remote method",
 * "refused by a responder whose profile lists rsa-sig only", "is not started by the router that verifies with EAP", "after 46 seconds" and "a timeout out
 * of its range" are refusals, and nothing opened a tunnel with EAP before.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { MACAddress, resetCounters, type IPv4Packet, type UDPPacket } from '@/network/core/types';
import { VirtualTimeScheduler } from '@/events/Scheduler';
import { Logger } from '@/network/core/Logger';
import type { CiscoRouter } from '@/network/devices/CiscoRouter';
import type { LinuxPC } from '@/network/devices/LinuxPC';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { eapPacketFromWireHex, type EapPacket } from '@/network/radius/eap';
import { EVERY_PASSWORD_METHOD, type EapPasswordMethods } from '@/network/radius/EapPasswordMethod';
import { eapMessageHex, type RadiusPacket } from '@/network/radius/types';
import { pingOnSimulatedClock } from '../../support/fastPing';
import { iosDialogue } from './_helpers/iosDialogue';
import { buildCa, buildLab, configureBase, enrollTrustpoint, seedPcs } from './_helpers/pkiIpsecLab';

const R1 = '10.0.12.1';
const R2 = '10.0.12.2';
const RADIUS = '10.0.23.1';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance(); Logger.reset();
});

const type = async (router: CiscoRouter, ...lines: string[]): Promise<string> => {
  let last = '';
  for (const line of ['end', 'configure terminal', ...lines]) last = await router.executeCommand(line);
  await router.executeCommand('end');
  return last;
};

interface EapLab { r1: CiscoRouter; r2: CiscoRouter; pc1: LinuxPC; pc2: LinuxPC; relayed: EapPacket[] }

interface EapOptions { client?: string[]; server?: string[]; methods?: EapPasswordMethods; identity?: string }

const CLIENT = ['authentication local eap mschapv2 username alice password Gel-Miroir-31', 'authentication remote rsa-sig'];
const SERVER = ['authentication local rsa-sig', 'authentication remote eap query-identity', 'aaa authentication eap EAPLIST'];

async function eapLab({ client = CLIENT, server = SERVER, methods = EVERY_PASSWORD_METHOD, identity = 'identity local key-id alice' }: EapOptions = {}): Promise<EapLab> {
  const { r1, r2, pc1, pc2 } = await buildLab();
  await configureBase(r1, R1, R2, '192.168.1.1', '192.168.1.0', '192.168.2.0');
  await configureBase(r2, R2, R1, '192.168.2.1', '192.168.2.0', '192.168.1.0');
  const ca = await buildCa('CA', [
    { peer: r1, caIp: '10.0.13.1', peerIp: '10.0.13.2', caPort: 'GigabitEthernet0/0' },
    { peer: r2, caIp: RADIUS, peerIp: '10.0.23.2', caPort: 'GigabitEthernet0/1' },
  ]);
  await enrollTrustpoint(r2, `http://${RADIUS}`, 'CN=r2.moulin.example');
  await type(r1, 'crypto pki trustpoint TP', 'enrollment url http://10.0.13.1', 'revocation-check none', 'exit', 'crypto pki authenticate TP');
  const agent = ca.getRadiusServer();
  agent.start();
  agent.setSharedSecret('Sel-Gris');
  agent.authorizeClient('10.0.23.2');
  agent.addUser('alice', 'Gel-Miroir-31');
  agent.setEapPasswordMethods(methods);
  r2.getRadiusClient().start();
  await type(r2, 'aaa new-model', `radius-server host ${RADIUS} auth-port 1812 key Sel-Gris`, 'aaa authentication login EAPLIST group radius');
  for (const [router, peer, lines] of [[r1, R2, [identity, ...client]], [r2, R1, server]] as const) {
    await type(router, 'crypto ikev2 profile PROF', 'match identity remote any', ...lines.filter(Boolean), 'pki trustpoint TP', 'exit',
      'crypto map CMAP 10 ipsec-isakmp', `set peer ${peer}`, 'set ikev2-profile PROF', 'set transform-set TSET', 'match address VPN_ACL', 'exit',
      'interface GigabitEthernet0/1', 'crypto map CMAP');
  }
  await seedPcs(pc1, pc2);
  const relayed: EapPacket[] = [];
  ca.getPort('GigabitEthernet0/1')!.attachTap(({ frame }) => {
    const udp = (frame.payload as IPv4Packet | undefined)?.payload as UDPPacket | undefined;
    if (udp?.type !== 'udp' || (udp.destinationPort !== 1812 && udp.sourcePort !== 1812)) return;
    const eap = eapPacketFromWireHex(eapMessageHex((udp.payload as RadiusPacket).attributes) ?? '');
    if (eap !== null) relayed.push(eap);
  });
  return { r1, r2, pc1, pc2, relayed };
}

const reached = async (l: EapLab, from: LinuxPC = l.pc1, to = '192.168.2.10'): Promise<boolean> =>
  /[1-9] received/.test(await pingOnSimulatedClock(from, `ping -c 3 -W 2 ${to}`));

describe('EAP as the authentication of an IKEv2 initiator', () => {
  it('brings the tunnel up through real RADIUS exchanges and shows who proved what', async () => {
    const l = await eapLab();
    expect(await reached(l)).toBe(true);
    expect(l.relayed.map((eap) => `${eap.code}/${eap.eapType ?? '-'}`)).toEqual([
      'response/identity', 'request/md5-challenge', 'response/nak', 'request/mschapv2', 'response/mschapv2', 'request/mschapv2', 'response/mschapv2', 'success/-',
    ]);
    const server = await l.r2.executeCommand('show crypto ikev2 sa detailed');
    expect(server).toContain('Auth sign: RSA, Auth verify: EAP');
    expect(server).toContain('Remote id: alice\n      Remote EAP id: alice');
    expect(await l.r1.executeCommand('show crypto ikev2 sa')).toContain('Auth sign: EAP, Auth verify: RSA');
  });

  it.each([['md5', 'md5-challenge'], ['gtc', 'gtc']])('speaks %s when the profile asks for it', async (keyword, wire) => {
    const l = await eapLab({ client: [`authentication local eap ${keyword} username alice password Gel-Miroir-31`, 'authentication remote rsa-sig'] });
    expect(await reached(l)).toBe(true);
    expect(l.relayed.filter((eap) => eap.code === 'response').at(-1)?.eapType).toBe(wire);
  });

  it('refuses a wrong password', async () => {
    const l = await eapLab({ client: ['authentication local eap mschapv2 username alice password Faux', 'authentication remote rsa-sig'] });
    expect(await reached(l)).toBe(false);
    expect(l.relayed.at(-1)?.code).toBe('failure');
  });

  it('refuses a method the server does not offer', async () => {
    const l = await eapLab({ methods: { preferred: 'md5-challenge', offered: ['md5-challenge'] } });
    expect(await reached(l)).toBe(false);
    expect(l.relayed.map((eap) => eap.eapType)).toContain('nak');
  });

  it('uses the IKE identity as the user name without query-identity, and refuses an address', async () => {
    const server = SERVER.map((line) => line.replace(' query-identity', ''));
    const named = await eapLab({ server });
    expect(await reached(named)).toBe(true);
    const address = await eapLab({ server, identity: '' });
    expect(await reached(address)).toBe(false);
    expect(address.relayed).toEqual([]);
  });

  it('needs the authentication list of the profile', async () => {
    const l = await eapLab({ server: SERVER.slice(0, 2) });
    expect(await reached(l)).toBe(false);
    expect(l.relayed).toEqual([]);
  });

  it('needs a certificate-based remote method on the initiator', async () => {
    const l = await eapLab({ client: [CLIENT[0], 'authentication remote pre-share'] });
    expect(await reached(l)).toBe(false);
    expect(l.relayed).toEqual([]);
  });

  it('is refused by a responder whose profile lists rsa-sig only', async () => {
    const l = await eapLab({ server: ['authentication local rsa-sig', 'authentication remote rsa-sig'] });
    expect(await reached(l)).toBe(false);
  });

  it('is not started by the router that verifies with EAP', async () => {
    const l = await eapLab();
    expect(await reached(l, l.pc2, '192.168.1.10')).toBe(false);
  });
});

describe('crypto eap credentials', () => {
  const ASKING = ['authentication local eap', 'authentication remote rsa-sig'];

  it('asks for the user name and the password, then finishes the exchange', async () => {
    const l = await eapLab({ client: ASKING });
    expect(await reached(l)).toBe(false);
    expect(await l.r1.executeCommand('show logging')).toContain('Enter the command "crypto eap credentials PROF"');
    expect(await iosDialogue(l.r1, 'crypto eap credentials PROF', ['alice', 'Gel-Miroir-31'], 'privileged'))
      .toBe('Enter the Username for profile PROF: alice\nEnter the password for username alice');
    expect(await reached(l)).toBe(true);
    expect(l.relayed.at(-1)?.code).toBe('success');
  });

  it('asks for the password only when the responder did not query the identity', async () => {
    const l = await eapLab({ client: ASKING, server: SERVER.map((line) => line.replace(' query-identity', '')) });
    expect(await reached(l)).toBe(false);
    expect(await iosDialogue(l.r1, 'crypto eap credentials PROF', ['Gel-Miroir-31'], 'privileged')).toBe('Enter the password for username alice');
    expect(await reached(l)).toBe(true);
  });

  it.each([[44, true], [46, false]])('is given 45 seconds by a responder that says so: after %i seconds, %s', async (seconds, accepted) => {
    const l = await eapLab({ client: ASKING, server: [...SERVER, 'authentication remote eap timeout 45'] });
    const clock = new VirtualTimeScheduler();
    l.r2._getOrCreateIPSecEngine().setScheduler(clock);
    expect(await reached(l)).toBe(false);
    clock.advance(seconds * 1000);
    await iosDialogue(l.r1, 'crypto eap credentials PROF', ['alice', 'Gel-Miroir-31'], 'privileged');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect((await l.r1.executeCommand('show crypto ikev2 sa')).includes('READY')).toBe(accepted);
  });
});

describe('the profile and its views', () => {
  const profileLines = async (router: CiscoRouter): Promise<string[]> => {
    const config = await router.executeCommand('show running-config');
    const from = config.slice(config.indexOf('crypto ikev2 profile PROF')).split('\n').slice(1);
    return from.slice(0, from.findIndex((line) => !line.startsWith(' ')));
  };

  it('keeps every remote method and the EAP options in the running configuration', async () => {
    const { r2 } = await buildLab();
    await r2.executeCommand('enable');
    await type(r2, 'crypto ikev2 profile PROF', 'authentication local rsa-sig', 'authentication remote rsa-sig', 'authentication remote eap query-identity',
      'authentication remote eap timeout 60', 'aaa authentication eap EAPLIST');
    const typed = [' authentication local rsa-sig', ' authentication remote rsa-sig', ' authentication remote eap query-identity',
      ' authentication remote eap timeout 60', ' aaa authentication eap EAPLIST'];
    expect(await profileLines(r2)).toEqual(expect.arrayContaining(typed));
    const view = await r2.executeCommand('show crypto ikev2 profile');
    expect(view).toContain('Remote authentication method(s): rsa-sig, eap');
    expect(view).toContain('AAA EAP authentication mlist: EAPLIST');
    await type(r2, 'crypto ikev2 profile PROF', 'no authentication remote eap', 'no aaa authentication eap');
    expect(await profileLines(r2)).toEqual([' authentication local rsa-sig', ' authentication remote rsa-sig']);
  });

  it('comes back identical when its own running configuration is typed on another router', async () => {
    const l = await eapLab();
    const typed = await profileLines(l.r1);
    expect(typed).toContain(' authentication local eap mschapv2 username alice password Gel-Miroir-31');
    await type(l.r2, 'no crypto ikev2 profile PROF', 'crypto ikev2 profile PROF', ...typed.map((line) => line.trim()));
    expect(await profileLines(l.r2)).toEqual(typed);
  });

  it('explains its EAP words', async () => {
    const { r2 } = await buildLab();
    await r2.executeCommand('enable');
    await type(r2);
    for (const line of ['configure terminal', 'crypto ikev2 profile PROF']) await r2.executeCommand(line);
    expect(r2.cliHelp('authentication remote eap ')).toMatch(/query-identity\s+\S[\s\S]*timeout\s+\S/);
    expect(r2.cliHelp('authentication local eap ')).toMatch(/gtc\s+\S[\s\S]*md5\s+\S[\s\S]*mschapv2\s+\S/);
  });

  it('refuses a timeout out of its range', async () => {
    const { r2 } = await buildLab();
    await r2.executeCommand('enable');
    expect(await type(r2, 'crypto ikev2 profile PROF', 'authentication remote eap timeout 44')).toContain('% Invalid input');
  });

  it('seals the EAP password under the master key, and still opens the tunnel', async () => {
    const l = await eapLab();
    await type(l.r1, 'key config-key password-encrypt Maitre-des-Clefs', 'password encryption aes');
    expect((await profileLines(l.r1)).join('\n')).toMatch(/authentication local eap mschapv2 username alice password 6 \S+/);
    expect(await reached(l)).toBe(true);
  });
});

describe('authentication remote decides', () => {
  const RSA = 'authentication local rsa-sig';
  const pair = async (client: string[], server: string[]): Promise<EapLab> => {
    const l = await eapLab({ client, server, identity: '' });
    await type(l.r1, 'crypto pki enroll TP');
    return l;
  };

  it('witness: the same method on both sides opens the tunnel', async () => {
    expect(await reached(await pair([RSA, 'authentication remote rsa-sig'], [RSA, 'authentication remote rsa-sig']))).toBe(true);
  });

  it('accepts a certificate one way and a key the other way', async () => {
    const l = await pair([RSA, 'authentication remote pre-share key Bise-Noire-5'], ['authentication local pre-share key Bise-Noire-5', 'authentication remote rsa-sig']);
    expect(await reached(l)).toBe(true);
  });

  it('refuses a method that is not listed', async () => {
    const l = await pair([RSA, 'authentication remote rsa-sig'], [RSA, 'authentication remote pre-share key Bise-Noire-5']);
    expect(await reached(l)).toBe(false);
  });

  it('reads the keys written in the profile, and refuses two different ones', async () => {
    const side = (own: string, other: string) => [`authentication local pre-share key ${own}`, `authentication remote pre-share key ${other}`];
    expect(await reached(await pair(side('Un-Un', 'Deux-Deux'), side('Deux-Deux', 'Un-Un')))).toBe(true);
    expect(await reached(await pair(side('Un-Un', 'Deux-Deux'), side('Deux-Deux', 'Trois')))).toBe(false);
  });
});
