/*
 * Each RSA pair of a Cisco device is a key of its own, and `ip ssh rsa keypair-name` picks the one of the SSH server.
 *
 * Authority: Cisco IOS Security Command Reference, `ip ssh rsa keypair-name` (D to L) and
 * `crypto key generate rsa` (A to C, a named pair needs neither hostname nor domain name).
 * `SSH Disabled`: `show ip ssh` captures of a c841 (ICTSC 2025) and of the Network Automation Cookbook.
 *
 * Measured before: every pair was derived from the hostname alone, so two labels showed one
 * key, a new hostname changed the keys in place, a regenerated pair was the old one, the SSH server
 * presented a derived key although an imported one was shown, and `ip ssh rsa keypair-name` was refused.
 *
 * Discriminated on the commit before the change: 7 of the 9 cases fall. Two pass either way: the witness
 * (one pair, shown and presented alike) and the saved topology (non-regression).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { MACAddress, resetCounters } from '@/network/core/types';
import { Logger } from '@/network/core/Logger';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { Cable } from '@/network/hardware/Cable';
import { exportTopology, importTopology, type TopologyExport } from '@/store/topologySerializer';
import { iosDialogue } from './_helpers/iosDialogue';

let router: CiscoRouter;
let pc: LinuxPC;

const type = async (...lines: string[]): Promise<string> => {
  let last = '';
  for (const line of ['end', 'configure terminal', ...lines]) last = await router.executeCommand(line);
  await router.executeCommand('end');
  return last;
};

async function shownKey(label: string, device = router): Promise<string> {
  const shown = await device.executeCommand('show crypto key mypubkey rsa');
  const block = shown.split('% Key pair was generated at').find((part) => part.includes(`Key name: ${label}\n`));
  return (block?.split(/Key Data:?/)[1] ?? '').replace(/[^0-9A-F]/g, '');
}

async function wireKey(): Promise<string> {
  await pc.executeCommand('rm -f /root/.ssh/known_hosts ~/.ssh/known_hosts');
  await pc.executeCommand(`ssh -o StrictHostKeyChecking=accept-new -o BatchMode=yes -o HostKeyAlgorithms=+ssh-rsa -o KexAlgorithms=+diffie-hellman-group14-sha1 admin@10.0.0.1 "show clock"`);
  return (await pc.executeCommand('cat ~/.ssh/known_hosts')).match(/ ssh-rsa (\S+)/)?.[1] ?? '';
}

const modulusOf = (blob: string): string => {
  const bytes = Buffer.from(blob, 'base64');
  const e = bytes.readUInt32BE(11);
  const at = 15 + e;
  return bytes.subarray(at + 4, at + 4 + bytes.readUInt32BE(at)).toString('hex').toUpperCase();
};

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance(); Logger.reset();
  router = new CiscoRouter('R1');
  pc = new LinuxPC('linux-pc', 'PC');
  new Cable('lan').connect(router.getPort('GigabitEthernet0/0')!, pc.getPort('eth0')!);
  await router.executeCommand('enable');
  await type('hostname R1', 'ip domain-name lab.example', 'interface GigabitEthernet0/0', 'ip address 10.0.0.1 255.255.255.0', 'no shutdown');
  await pc.executeCommand('sudo ip addr add 10.0.0.2/24 dev eth0');
});

describe('RSA pairs', () => {
  it('differ from one label to another', async () => {
    await type('crypto key generate rsa label ALPHA modulus 1024', 'crypto key generate rsa label BETA modulus 1024');
    expect(await shownKey('ALPHA')).toMatch(/^30819F30/);
    expect(await shownKey('BETA')).not.toBe(await shownKey('ALPHA'));
  });

  it('keep their value when the router changes its name', async () => {
    await type('crypto key generate rsa label ALPHA modulus 1024');
    const before = await shownKey('ALPHA');
    await type('hostname R9');
    expect(await shownKey('ALPHA')).toBe(before);
  });

  it('are new ones when they are generated again', async () => {
    await type('crypto key generate rsa label ALPHA modulus 1024');
    const before = await shownKey('ALPHA');
    await type('crypto key generate rsa label ALPHA modulus 1024');
    expect(await shownKey('ALPHA')).not.toBe(before);
  });

  it('come back the same from a saved topology', async () => {
    await type('crypto key generate rsa label ALPHA modulus 1024');
    const before = await shownKey('ALPHA');
    const saved = JSON.parse(JSON.stringify(exportTopology('lab', new Map([[router.id, router]]) as never, [], { moment: 'timePasses' }))) as TopologyExport;
    const back = [...(await importTopology(saved)).deviceInstances.values()][0] as CiscoRouter;
    await back.executeCommand('enable');
    expect(await shownKey('ALPHA', back)).toBe(before);
  });

  it('need no domain name when they are named', async () => {
    await type('no ip domain-name lab.example');
    expect(await type('crypto key generate rsa modulus 1024')).toContain('% Please define a domain-name first.');
    expect(await type('crypto key generate rsa label ALPHA modulus 1024')).toContain('The name for the keys will be: ALPHA');
  });
});

describe('the host key of the SSH server', () => {
  it('witness: is the first pair, the very key that is shown', async () => {
    await type('crypto key generate rsa modulus 1024');
    const modulus = modulusOf(await wireKey());
    expect(modulus).toHaveLength(258);
    expect(await shownKey('R1.lab.example')).toContain(modulus);
  });

  it('is the named pair, on the wire and in the configuration', async () => {
    await type('crypto key generate rsa modulus 1024', 'crypto key generate rsa label SSHKEYS modulus 1024');
    expect(await type('ip ssh rsa keypair-name SSHKEYS')).toBe('');
    expect(await shownKey('SSHKEYS')).toContain(modulusOf(await wireKey()));
    expect(await router.executeCommand('show running-config')).toContain('\nip ssh rsa keypair-name SSHKEYS\n');
    await type('no ip ssh rsa keypair-name SSHKEYS');
    expect(await shownKey('R1.lab.example')).toContain(modulusOf(await wireKey()));
  });

  it('waits for the named pair to exist', async () => {
    await type('crypto key generate rsa modulus 1024', 'ip ssh rsa keypair-name LATER');
    expect(await router.executeCommand('show ip ssh')).toContain('SSH Disabled - version 1.99\n%Please create RSA keys to enable SSH');
    expect(await wireKey()).toBe('');
    await type('crypto key generate rsa label LATER modulus 1024');
    expect(await shownKey('LATER')).toContain(modulusOf(await wireKey()));
  });

  it('is an imported pair as it was imported', async () => {
    await type('crypto key generate rsa label ORIGIN modulus 1024 exportable');
    const shown = await shownKey('ORIGIN');
    await router.executeCommand('configure terminal');
    await iosDialogue(router, 'crypto key export rsa ORIGIN pem url nvram: 3des phrase-passe', ['', '']);
    await iosDialogue(router, 'crypto key import rsa COPIE pem url nvram:ORIGIN phrase-passe', ['', '']);
    await type('crypto key zeroize rsa ORIGIN', 'hostname R9');
    expect(await shownKey('COPIE')).toBe(shown);
    expect(shown).toContain(modulusOf(await wireKey()));
  });
});
