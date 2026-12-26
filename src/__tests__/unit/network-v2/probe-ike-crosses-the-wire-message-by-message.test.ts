/*
 * IKE crosses the wire message by message. Measured before the fix, on two Cisco routers: a whole negotiation was one "offer" and one
 * "accept" object in two 64-byte datagrams, so tcpdump printed "isakmp:" and nothing after it, a refused transform set also refused the
 * IKE SA, a wrong key and a wrong policy both showed MM_NO_STATE, only the first line of a crypto list was ever negotiated, and the ESP
 * length was "inner + 8" whatever the cipher.
 *
 * Authorities: RFC 2408/2409 (six Main Mode messages, three Quick Mode messages), RFC 7296 (IKE_SA_INIT, IKE_AUTH), RFC 4303 section 2
 * (ESP layout: IV, padding to the block, two trailer bytes, ICV), tcpdump 4.99.1 print-isakmp.c for the text, and the IOS troubleshooting
 * guide for MM_KEY_EXCH, IKMP_BAD_MESSAGE and "proxy identities not supported".
 *
 * Discriminated on the previous commit: 9 of the first 10 cases fall, the witness (the tunnel carries a ping) passes
 * either way; the 4 cases of the third block fall on the commit that introduced the staged exchange, the last two on the commits that follow them.
 * The IKEv2 debug lines follow the captures of Cisco tech note 115934 and of the Cisco community, not a command reference.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress, type EthernetFrame, type IPv4Packet, type UDPPacket } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { Logger } from '@/network/core/Logger';
import type { CiscoRouter } from '@/network/devices/CiscoRouter';
import { isIkeExchange, type IkeExchangeMessage } from '@/network/ipsec/exchange/IkeExchange';
import { ikeDatagramBytes } from '@/network/ipsec/exchange/IkeWire';
import { IsakmpCookies, isakmpText } from '@/network/devices/linux/network/tcpdump/TcpdumpIsakmp';
import { pingOnSimulatedClock } from '../../support/fastPing';
import { ipsecLab, type IpsecLab } from './_helpers/ipsecLab';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  EquipmentRegistry.resetInstance();
  Logger.reset();
});

interface SeenDatagram { readonly from: string; readonly to: string; readonly message: IkeExchangeMessage; readonly length: number }

function watchIke(router: CiscoRouter): SeenDatagram[] {
  const seen: SeenDatagram[] = [];
  router.getPort('GigabitEthernet0/1')!.attachTap(({ frame }: { frame: EthernetFrame }) => {
    const packet = frame.payload as IPv4Packet | undefined;
    const udp = packet?.type === 'ipv4' ? packet.payload as UDPPacket | undefined : undefined;
    if (udp?.type !== 'udp' || !isIkeExchange(udp.payload)) return;
    seen.push({ from: packet!.sourceIP.toString(), to: packet!.destinationIP.toString(), message: udp.payload, length: udp.length - 8 });
  });
  return seen;
}

function printed(seen: readonly SeenDatagram[]): string[] {
  const cookies = new IsakmpCookies();
  return seen.map(({ from, to, message, length }) => isakmpText(ikeDatagramBytes(message), length, {
    verbose: 0, numeric: 1, cookies, ipVersion: 4, source: from, destination: to,
  } as unknown as Parameters<typeof isakmpText>[2]));
}

const configure = async (router: CiscoRouter, ...lines: string[]): Promise<void> => {
  for (const line of ['enable', 'configure terminal', ...lines, 'end']) await router.executeCommand(line);
};

const ping = (lab: IpsecLab, target = '192.168.2.10') => pingOnSimulatedClock(lab.pc1, `ping -c 2 -W 1 ${target}`);

const IKEV2 = (peer: string): string[] => [
  'crypto ikev2 proposal PROP', 'encryption aes-cbc-256', 'integrity sha256', 'group 14', 'exit',
  'crypto ikev2 policy POL', 'proposal PROP', 'exit',
  'crypto ikev2 keyring KR', 'peer P', `address ${peer}`, 'pre-shared-key VpnSecret!2', 'exit', 'exit',
  'crypto ikev2 profile PROF', `match identity remote address ${peer} 255.255.255.255`,
  'authentication remote pre-share', 'authentication local pre-share', 'keyring local KR', 'exit',
  'crypto map CMAP 10 ipsec-isakmp', 'set ikev2-profile PROF', 'exit',
];

describe('IKEv1', () => {
  it('WITNESS: the tunnel carries a ping', async () => {
    expect(await ping(await ipsecLab())).toContain('2 received');
  });

  it('six Main Mode messages then three Quick Mode messages, printed by tcpdump like the real ones', async () => {
    const lab = await ipsecLab();
    const seen = watchIke(lab.r1);
    await ping(lab);
    expect(printed(seen)).toEqual([
      'isakmp: phase 1 I ident', 'isakmp: phase 1 R ident', 'isakmp: phase 1 I ident', 'isakmp: phase 1 R ident',
      'isakmp: phase 1 I ident[E]', 'isakmp: phase 1 R ident[E]',
      'isakmp: phase 2/others I oakley-quick[E]', 'isakmp: phase 2/others R oakley-quick[E]', 'isakmp: phase 2/others I oakley-quick[E]',
    ]);
    for (const { message, length } of seen) expect(ikeDatagramBytes(message)).toHaveLength(length);
  });

  it('a wrong pre-shared key stops at MM_KEY_EXCH, a wrong policy at MM_NO_STATE', async () => {
    const wrongKey = await ipsecLab();
    await configure(wrongKey.r2, 'no crypto isakmp key VpnSecret!1 address 10.0.12.1', 'crypto isakmp key AnotherOne! address 10.0.12.1');
    expect(await ping(wrongKey)).toContain('0 received');
    expect(await wrongKey.r1.executeCommand('show crypto isakmp sa')).toMatch(/10\.0\.12\.2 .*MM_KEY_EXCH/);
    expect(await wrongKey.r2.executeCommand('show logging')).toContain('IKE message from 10.0.12.1 failed its sanity check or is malformed');

    const wrongPolicy = await ipsecLab();
    await configure(wrongPolicy.r2, 'crypto isakmp policy 10', 'hash md5');
    expect(await ping(wrongPolicy)).toContain('0 received');
    expect(await wrongPolicy.r1.executeCommand('show crypto isakmp sa')).toMatch(/10\.0\.12\.2 .*MM_NO_STATE/);
  });

  it('a transform set mismatch leaves the IKE SA up, and the next packet only retries the Quick Mode', async () => {
    const lab = await ipsecLab();
    await configure(lab.r2, 'crypto ipsec transform-set TSET esp-3des esp-md5-hmac');
    expect(await ping(lab)).toContain('0 received');
    expect(await lab.r1.executeCommand('show crypto isakmp sa')).toMatch(/10\.0\.12\.2 .*QM_IDLE/);
    const seen = watchIke(lab.r1);
    await ping(lab);
    expect(new Set(seen.map(({ message }) => message.kind))).toEqual(new Set(['quick']));
  });

  it('crypto lists that do not mirror each other are refused in the Quick Mode, in the words of IOS', async () => {
    const lab = await ipsecLab();
    await configure(lab.r2, 'no ip access-list extended VPN_TRAFFIC', 'ip access-list extended VPN_TRAFFIC',
      'permit ip 192.168.2.0 0.0.0.255 172.16.0.0 0.0.0.255');
    await lab.r2.executeCommand('debug crypto ipsec');
    await configure(lab.r2, 'logging buffered debugging');
    expect(await ping(lab)).toContain('0 received');
    expect(await lab.r2.executeCommand('show logging')).toContain('IPSEC(ipsec_process_proposal): proxy identities not supported');
    expect(await lab.r1.executeCommand('show crypto isakmp sa')).toContain('QM_IDLE');
  });

  it('two lines of the crypto list are two pairs of SAs', async () => {
    const lab = await ipsecLab();
    await configure(lab.r2, 'interface Loopback0', 'ip address 192.168.22.1 255.255.255.0', 'exit',
      'ip access-list extended VPN_TRAFFIC', 'permit ip 192.168.22.0 0.0.0.255 192.168.1.0 0.0.0.255');
    await configure(lab.r1, 'ip route 192.168.22.0 255.255.255.0 10.0.12.2',
      'ip access-list extended VPN_TRAFFIC', 'permit ip 192.168.1.0 0.0.0.255 192.168.22.0 0.0.0.255');
    expect(await ping(lab)).toContain('2 received');
    expect(await ping(lab, '192.168.22.1')).toContain('2 received');
    const selectors = await lab.r1.executeCommand('show crypto ipsec sa');
    expect(selectors).toContain('(192.168.2.0/255.255.255.0/0/0)');
    expect(selectors).toContain('(192.168.22.0/255.255.255.0/0/0)');
  });
});

describe('IKEv2', () => {
  it('IKE_SA_INIT and IKE_AUTH, two round trips', async () => {
    const lab = await ipsecLab();
    await configure(lab.r1, ...IKEV2('10.0.12.2'));
    await configure(lab.r2, ...IKEV2('10.0.12.1'));
    const seen = watchIke(lab.r1);
    expect(await ping(lab)).toContain('2 received');
    expect(printed(seen)).toEqual([
      'isakmp: parent_sa ikev2_init[I]', 'isakmp: parent_sa ikev2_init[R]',
      'isakmp: child_sa  ikev2_auth[I]', 'isakmp: child_sa  ikev2_auth[R]',
    ]);
  });

  it('a responder that wants another group says so, and the initiator starts again with it', async () => {
    const lab = await ipsecLab();
    await configure(lab.r1, ...IKEV2('10.0.12.2'), 'crypto ikev2 proposal PROP', 'no group', 'group 14 19');
    await configure(lab.r2, ...IKEV2('10.0.12.1'), 'crypto ikev2 proposal PROP', 'no group', 'group 19');
    const seen = watchIke(lab.r1);
    expect(await ping(lab)).toContain('2 received');
    expect(seen.slice(0, 4).map(({ message }) => message.kind)).toEqual(['sa-init', 'sa-init', 'sa-init', 'sa-init']);
    expect(seen[1].message.invalidKeGroup).toBe(19);
    expect(seen[2].message.offer?.keyExchange?.group).toBe(19);
  });

  it('a crypto map entry without an IKEv2 profile stays in IKEv1 beside one that has it', async () => {
    const lab = await ipsecLab();
    await configure(lab.r1, ...IKEV2('10.0.12.2').slice(0, -3));
    const seen = watchIke(lab.r1);
    expect(await ping(lab)).toContain('2 received');
    expect(seen[0].message.header.version).toBe(1);
  });
});

describe('what the first version of the exchange left behind', () => {
  it('IKEv2 with AES-GCM agrees on a pseudo-random function instead of an integrity algorithm (RFC 5282)', async () => {
    const lab = await ipsecLab();
    const combined = ['crypto ikev2 proposal PROP', 'no integrity', 'encryption aes-gcm-256', 'prf sha384', 'group 19'];
    await configure(lab.r1, ...IKEV2('10.0.12.2'), ...combined);
    await configure(lab.r2, ...IKEV2('10.0.12.1'), ...combined);
    expect(await ping(lab)).toContain('2 received');
    expect(await lab.r1.executeCommand('show crypto ikev2 sa')).toMatch(/PRF: SHA384, Hash: None/);
    expect(await lab.r1.executeCommand('show running-config')).toContain(' prf sha384');
  });

  it('crypto isakmp aggressive-mode disable refuses the Aggressive Mode of a peer', async () => {
    const lab = await ipsecLab();
    await configure(lab.r2, 'crypto isakmp aggressive-mode disable');
    (lab.r1 as unknown as { _getIPSecEngineInternal(): { setAggressiveMode(on: boolean): void } })._getIPSecEngineInternal().setAggressiveMode(true);
    const seen = watchIke(lab.r1);
    expect(await ping(lab)).toContain('0 received');
    expect(seen.map(({ message }) => message.kind)).toContain('aggressive');
    expect(await lab.r2.executeCommand('show running-config')).toContain('crypto isakmp aggressive-mode disable');
  });

  it('fragments cut by the sender are encrypted one by one and the datagram arrives', async () => {
    const lab = await ipsecLab();
    await ping(lab);
    expect(await pingOnSimulatedClock(lab.pc1, 'ping -c 2 -s 3000 -M dont 192.168.2.10')).toContain('2 received');
  });

  it('an IKEv2 SA lives a day by default', async () => {
    const lab = await ipsecLab();
    await configure(lab.r1, ...IKEV2('10.0.12.2'));
    await configure(lab.r2, ...IKEV2('10.0.12.1'));
    await ping(lab);
    expect(await lab.r1.executeCommand('show crypto ikev2 sa')).toContain('Life/Active Time: 86400/');
  });
});

describe('ESP (RFC 4303)', () => {
  it('AES-CBC-256 with HMAC-SHA2-256-128 turns 84 bytes into 156, and 1438 is the largest packet under an MTU of 1500', async () => {
    const lab = await ipsecLab();
    await ping(lab);
    expect(lab.wire[0].totalLength).toBe(20 + 8 + 16 + 96 + 16);
    expect(await lab.r1.executeCommand('show crypto ipsec sa')).toContain('plaintext mtu 1438');
  });
});

describe('show crypto isakmp sa names the responder first', () => {
  it('prints the same row on both routers, and an address in both columns when the keys differ', async () => {
    const lab = await ipsecLab();
    await ping(lab);
    const row = /^10\.0\.12\.2 {7}10\.0\.12\.1 {7}QM_IDLE/m;
    expect(await lab.r1.executeCommand('show crypto isakmp sa')).toMatch(row);
    expect(await lab.r2.executeCommand('show crypto isakmp sa')).toMatch(row);
    await configure(lab.r2, 'no crypto isakmp key VpnSecret!1 address 10.0.12.1', 'crypto isakmp key AutreCle!9 address 10.0.12.1');
    await lab.r1.executeCommand('clear crypto session');
    await ping(lab);
    expect(await lab.r2.executeCommand('show crypto isakmp sa')).toMatch(/^10\.0\.12\.2 {7}10\.0\.12\.1 {7}MM_KEY_EXCH/m);
  });
});

describe('debug crypto ikev2', () => {
  it('prints each message with its two SPIs, its number and its payloads, and leaves ISAKMP silent', async () => {
    const lab = await ipsecLab();
    await configure(lab.r1, ...IKEV2('10.0.12.2'));
    await configure(lab.r2, ...IKEV2('10.0.12.1'));
    await lab.r1.executeCommand('debug crypto ikev2');
    await lab.r1.executeCommand('debug crypto isakmp');
    await ping(lab);
    const log = await lab.r1.executeCommand('show logging');
    expect(log).toMatch(/IKEv2:Sending Packet \[To 10\.0\.12\.2:500\/From 10\.0\.12\.1:500\/VRF i0:f0\]/);
    expect(log).toMatch(/Initiator SPI : [0-9A-F]{16} - Responder SPI : 0{16} Message id: 0\s[^]*?IKEv2 IKE_SA_INIT Exchange REQUEST/);
    expect(log).toMatch(/SA KE N .*NOTIFY\(NAT_DETECTION_SOURCE_IP\)/);
    expect(log).toMatch(/IKEv2 IKE_AUTH Exchange RESPONSE\s[^]*?ENCR/);
    expect(log).not.toMatch(/ISAKMP:?\s?\(0\): (sending|received) packet/);
  });
});
