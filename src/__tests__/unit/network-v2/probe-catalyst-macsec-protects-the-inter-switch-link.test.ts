/**
 * Cisco IOS XE 17.15 (Catalyst 9600) command reference: `key chain NAME macsec` / `key <CKN>` / `cryptographic-algorithm aes-128-cmac|aes-256-cmac` /
 * `key-string <CAK>`, `mka policy`, `macsec-cipher-suite`, `key-server priority`, `sak-rekey interval 30-65535`, and on the interface `macsec`,
 * `mka policy`, `mka pre-shared-key key-chain`, `macsec access-control must-secure|should-secure` (must-secure is the default: unprotected packets
 * other than MKA are dropped). None of it existed on the Catalyst: `show macsec summary` and `show mka sessions` answered
 * "Invalid input detected". The two switches now run MKA over the cable (EAPOL frames to 01:80:C2:00:00:03, ICV with the ICK derived from the
 * CAK/CKN), elect a key server, distribute a wrapped SAK, and every frame of the link crosses as a MACsec frame (SecTAG 0x88E5, GCM-AES).
 * The layouts of `show mka sessions`, `show mka summary`, `show macsec summary` and the statistics are recalled from IOS, not taken from the
 * reference (it has no page for those show commands).
 *
 * Measured on the base: the whole vocabulary is refused: 4 of 6 cases fall; the witness (an unprotected link carries a ping) and the should-secure case
 * (the refused commands leave the link unprotected, which is also what should-secure allows) pass either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { pingOnSimulatedClock } from '../../support/fastPing';

let clock: VirtualTimeScheduler;
beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset();
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

const cfg = async (device: CiscoSwitch, commands: string[]) => { for (const command of commands) await device.executeCommand(command); };
const CAK128 = '000102030405060708090a0b0c0d0e0f';
const CAK256 = `${CAK128}101112131415161718191a1b1c1d1e1f`;

const macsecLines = (cak: string, algorithm: string, suite: string, priority: number, extra: string[] = []) => [
  'enable', 'configure terminal', 'no spanning-tree vlan 1',
  'key chain KC macsec', 'key 01', `cryptographic-algorithm ${algorithm}`, `key-string ${cak}`, 'exit', 'exit',
  'mka policy P', `macsec-cipher-suite ${suite}`, `key-server priority ${priority}`, 'exit',
  'interface FastEthernet0/24', 'macsec', 'mka policy P', 'mka pre-shared-key key-chain KC', ...extra, 'end',
];

async function lab(left: string[] | null, right: string[] | null) {
  const sw1 = new CiscoSwitch('switch-cisco', 'SW1', 24, 0, 0);
  const sw2 = new CiscoSwitch('switch-cisco', 'SW2', 24, 200, 0);
  const pc1 = new LinuxPC('linux-pc', 'PC1', 0, 100);
  const pc2 = new LinuxPC('linux-pc', 'PC2', 200, 100);
  new Cable('l1').connect(pc1.getPort('eth0')!, sw1.getPort('FastEthernet0/1')!);
  new Cable('l2').connect(pc2.getPort('eth0')!, sw2.getPort('FastEthernet0/1')!);
  const trunk = new Cable('trunk');
  trunk.connect(sw1.getPort('FastEthernet0/24')!, sw2.getPort('FastEthernet0/24')!);
  if (left) await cfg(sw1, left);
  if (right) await cfg(sw2, right);
  for (const [pc, address] of [[pc1, '10.0.0.1/24'], [pc2, '10.0.0.2/24']] as const) {
    await pc.executeCommand('sudo ip link set eth0 up');
    await pc.executeCommand(`sudo ip addr add ${address} dev eth0`);
  }
  clock.advance(15_000);
  return { sw1, sw2, pc1, pc2, trunk };
}

const ping = (pc: LinuxPC) => pingOnSimulatedClock(pc, 'ping -c 1 10.0.0.2');
const plain = ['enable', 'configure terminal', 'no spanning-tree vlan 1', 'end'];

describe('Catalyst MACsec over an inter-switch link', () => {
  it('witness: without MACsec the link carries a ping', async () => {
    const { pc1 } = await lab(plain, plain);
    expect(await ping(pc1)).toMatch(/1 received/);
  });

  it('the two switches reach Secured and show it', async () => {
    const { sw1, sw2 } = await lab(macsecLines(CAK128, 'aes-128-cmac', 'gcm-aes-128', 10), macsecLines(CAK128, 'aes-128-cmac', 'gcm-aes-128', 20));
    const first = await sw1.executeCommand('show mka sessions');
    expect(first).toContain('Secured Sessions... 1');
    expect(first).toContain('FastEthernet0/24'.replace('FastEthernet', 'Fa'));
    expect(await sw2.executeCommand('show mka sessions')).toContain('Secured Sessions... 1');
    expect(await sw1.executeCommand('show macsec summary')).toContain('FastEthernet0/24');
  });

  it('traffic still crosses the link, and the cable only carries MACsec frames', async () => {
    const { pc1, trunk, sw1 } = await lab(macsecLines(CAK256, 'aes-256-cmac', 'gcm-aes-256', 10), macsecLines(CAK256, 'aes-256-cmac', 'gcm-aes-256', 20));
    const seen: number[] = [];
    const transmit = trunk.transmit.bind(trunk);
    trunk.transmit = (frame, from) => { seen.push(frame.etherType); return transmit(frame, from); };
    expect(await ping(pc1)).toMatch(/1 received/);
    expect(seen).toContain(0x88e5);
    expect(seen.filter((type) => type === 0x0800 || type === 0x0806)).toHaveLength(0);
    expect(await sw1.executeCommand('show macsec statistics interface FastEthernet0/24')).toMatch(/OutPktsProtected \.+ [1-9]/);
  });

  it('different CAKs: no session and must-secure drops the traffic', async () => {
    const { pc1, sw1 } = await lab(macsecLines(CAK128, 'aes-128-cmac', 'gcm-aes-128', 10), macsecLines('ffeeddccbbaa99887766554433221100', 'aes-128-cmac', 'gcm-aes-128', 20));
    expect(await sw1.executeCommand('show mka sessions')).toContain('Pending Sessions... 1');
    expect(await ping(pc1)).not.toMatch(/1 received/);
  });

  it('should-secure lets unprotected traffic through when the peer speaks no MACsec', async () => {
    const { pc1 } = await lab(macsecLines(CAK128, 'aes-128-cmac', 'gcm-aes-128', 10, []).map((line) => line).concat([]).flatMap((line) => (line === 'end' ? ['macsec access-control should-secure', 'end'] : [line])), plain);
    expect(await ping(pc1)).toMatch(/1 received/);
  });

  it('refuses a malformed CKN or CAK and renders the configuration', async () => {
    const sw = new CiscoSwitch('switch-cisco', 'SW9', 24, 0, 0);
    await cfg(sw, ['enable', 'configure terminal', 'key chain KC macsec']);
    expect(await sw.executeCommand('key 0g')).toContain('Invalid key identifier');
    await cfg(sw, ['key 01', 'cryptographic-algorithm aes-128-cmac']);
    expect(await sw.executeCommand('key-string 1234')).toContain('Invalid key string');
    await cfg(sw, [`key-string ${CAK128}`, 'exit', 'exit', 'mka policy P', 'key-server priority 5', 'end']);
    const running = await sw.executeCommand('show running-config');
    expect(running).toContain('key chain KC macsec');
    expect(running).toContain(`key-string ${CAK128}`);
    expect(running).toContain('mka policy P');
  });
});
