/*
 * Reference: macchanger 1.7.0 (github.com/alobbs/macchanger, tag 1.7.0) src/main.c (the help, usage and version texts, the option string "VasAbrephlm:" and the long options, the
 * "Current MAC:" / "Permanent MAC:" / "New MAC:" lines, "[wireless]", "(unknown)", "It's the same MAC!!", the --bia warning, the order of the modes -m, -r, -e, -a, -A, -p, the
 * exit status), src/mac.c (the random bytes `random()%255`, the first byte masked with 0xFC for a full random MAC, the locally-administered bit set unless --bia, the format errors
 * "[ERROR] Incorrect format: MAC length should be 17. X(n)" and "[ERROR] Incorrect format: X"), src/maclist.c (OUI.list and wireless.list under the data directory, the list layout
 * "%04i - %02x:%02x:%02x - %s", "[ERROR] Could not read data file: <path>") and src/netinfo.c ("[ERROR] Set device name", "[ERROR] Could not change MAC: interface up or insufficient
 * permissions"). The vendor lists are SHORT here (three IEEE assignments and one wireless vendor): the real files of the Debian package are unreachable, and TODO.md records it.
 * Before this change `macchanger` answered "command not found" and a port had no permanent address distinct from its current one.
 *
 * Measured against the commit before (git stash push -- src/network): 21 cases, 19 fall, 2 pass either way: the WITNESS (ip link set address already worked) and the -r -b bit test, which
 * held vacuously on a missing command and now first asserts that a New MAC line exists.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { MACAddress, resetCounters } from '@/network/core/types';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance(); Logger.clear();
});

async function root() {
  const pc = new LinuxPC('linux-pc', 'PC1');
  await pc.executeCommand('sudo su -');
  return pc;
}

const mac = (text: string): string => /(?:[0-9a-f]{2}:){5}[0-9a-f]{2}/.exec(text)?.[0] ?? '';

describe('witness', () => {
  it('WITNESS ip link set address changes the MAC the same ip link shows', async () => {
    const pc = await root();
    await pc.executeCommand('sudo ip link set eth0 address 02:aa:bb:cc:dd:ee');
    expect(await pc.executeCommand('ip link show eth0')).toContain('02:aa:bb:cc:dd:ee');
  });
});

describe('texts', () => {
  it('--version, --help and the usage without a device', async () => {
    const pc = await root();
    expect(await pc.executeCommand('macchanger -V')).toMatch(/^GNU MAC changer 1\.7\.0\nWritten by Alvaro Lopez Ortega <alvaro@gnu\.org>\n\nCopyright \(C\) 2003,2013/);
    expect(await pc.executeCommand('macchanger --help')).toContain('  -m,  --mac=XX:XX:XX:XX:XX:XX  Set the MAC XX:XX:XX:XX:XX:XX');
    expect(await pc.executeCommand('macchanger')).toBe("GNU MAC Changer\nUsage: macchanger [options] device\n\nTry `macchanger --help' for more options.");
  });

  it('an unknown option prints the getopt diagnostic then the help and exits 0', async () => {
    const pc = await root();
    const text = await pc.executeCommand('macchanger -z eth0');
    expect(text).toContain("macchanger: invalid option -- 'z'");
    expect(text).toContain('GNU MAC Changer\nUsage: macchanger [options] device');
  });

  it('an unknown device is "[ERROR] Set device name: No such device"', async () => {
    const pc = await root();
    expect(await pc.executeCommand('macchanger -s nosuch0')).toBe('[ERROR] Set device name: No such device');
  });
});

describe('show', () => {
  it('-s prints the current and the permanent MAC with their vendor or (unknown)', async () => {
    const pc = await root();
    const text = await pc.executeCommand('macchanger -s eth0');
    expect(text).toMatch(/^Current MAC:   02:00:00:[0-9a-f:]{8} \(unknown\)\nPermanent MAC: 02:00:00:[0-9a-f:]{8} \(unknown\)$/);
  });

  it('a MAC from the vendor list is shown with its vendor', async () => {
    const pc = await root();
    await pc.executeCommand('macchanger -m 00:50:56:aa:bb:cc eth0');
    expect(await pc.executeCommand('macchanger -s eth0')).toContain('Current MAC:   00:50:56:aa:bb:cc (VMware, Inc.)');
  });

  it('a MAC from the wireless list is tagged [wireless]', async () => {
    const pc = await root();
    await pc.executeCommand('macchanger -m 00:02:2d:aa:bb:cc eth0');
    expect(await pc.executeCommand('macchanger -s eth0')).toContain('Current MAC:   00:02:2d:aa:bb:cc [wireless] (Agere Systems)');
  });
});

describe('changing', () => {
  it('-m sets the address and ip link agrees', async () => {
    const pc = await root();
    const text = await pc.executeCommand('macchanger -m 00:11:22:33:44:55 eth0');
    expect(text).toMatch(/\nNew MAC:       00:11:22:33:44:55 \(unknown\)$/);
    expect(await pc.executeCommand('ip link show eth0')).toContain('00:11:22:33:44:55');
  });

  it('the permanent address survives the change and -p restores it', async () => {
    const pc = await root();
    const before = mac(await pc.executeCommand('macchanger -s eth0'));
    await pc.executeCommand('macchanger -m 00:11:22:33:44:55 eth0');
    expect(await pc.executeCommand('macchanger -s eth0')).toContain(`Permanent MAC: ${before}`);
    const restored = await pc.executeCommand('macchanger -p eth0');
    expect(restored).toContain(`New MAC:       ${before}`);
    expect(await pc.executeCommand('ip link show eth0')).toContain(before);
  });

  it('setting the same address says so', async () => {
    const pc = await root();
    const current = mac(await pc.executeCommand('macchanger -s eth0'));
    expect(await pc.executeCommand(`macchanger -m ${current} eth0`)).toMatch(/It's the same MAC!!$/);
  });

  it('-m refuses a wrong length and a wrong separator with the messages of mac.c', async () => {
    const pc = await root();
    expect(await pc.executeCommand('macchanger -m 00:11:22 eth0')).toContain('[ERROR] Incorrect format: MAC length should be 17. 00:11:22(8)');
    expect(await pc.executeCommand('macchanger -m 00-11-22-33-44-55 eth0')).toContain('[ERROR] Incorrect format: 00-11-22-33-44-55');
  });

  it('-r makes a unicast locally-administered address', async () => {
    const pc = await root();
    const first = Number.parseInt(mac(await pc.executeCommand('macchanger -r eth0').then((text) => text.split('New MAC:')[1] ?? '')).slice(0, 2), 16);
    expect(first & 1).toBe(0);
    expect(first & 2).toBe(2);
  });

  it('-r -b clears the locally-administered bit (pretends to be a burned-in address)', async () => {
    const pc = await root();
    const text = await pc.executeCommand('macchanger -r -b eth0');
    expect(text).toContain('New MAC:');
    expect(Number.parseInt(mac(text.split('New MAC:')[1] ?? '').slice(0, 2), 16) & 2).toBe(0);
  });

  it('-b without -r only warns', async () => {
    const pc = await root();
    expect(await pc.executeCommand('macchanger -b -s eth0')).toContain('[WARNING] Ignoring --bia option that can only be used with --random');
  });

  it('-e keeps the vendor bytes and randomises the last three', async () => {
    const pc = await root();
    await pc.executeCommand('macchanger -m 00:50:56:01:02:03 eth0');
    const after = mac((await pc.executeCommand('macchanger -e eth0')).split('New MAC:')[1] ?? '');
    expect(after.slice(0, 8)).toBe('00:50:56');
    expect(after.slice(9)).not.toBe('01:02:03');
  });

  it('-a takes a vendor of the same kind and -A of any kind from the lists', async () => {
    const pc = await root();
    const same = mac((await pc.executeCommand('macchanger -a eth0')).split('New MAC:')[1] ?? '');
    expect(['00:00:0c', '00:0c:29', '00:50:56']).toContain(same.slice(0, 8).replace(/^.{2}/, (first) => (Number.parseInt(first, 16) & ~2).toString(16).padStart(2, '0')));
    const any = mac((await pc.executeCommand('macchanger -A eth0')).split('New MAC:')[1] ?? '');
    expect(['00:00:0c', '00:0c:29', '00:50:56', '00:02:2d']).toContain(any.slice(0, 8).replace(/^.{2}/, (first) => (Number.parseInt(first, 16) & ~2).toString(16).padStart(2, '0')));
  });

  it('a multicast address is refused by the kernel', async () => {
    const pc = await root();
    expect(await pc.executeCommand('macchanger -m 01:00:5e:00:00:01 eth0')).toContain('[ERROR] Could not change MAC: interface up or insufficient permissions: Cannot assign requested address');
  });

  it('a non-root user cannot change the address', async () => {
    const pc = new LinuxPC('linux-pc', 'PC1');
    expect(await pc.executeCommand('macchanger -m 00:11:22:33:44:55 eth0')).toContain('[ERROR] Could not change MAC: interface up or insufficient permissions: Operation not permitted');
    expect(await pc.executeCommand('macchanger -s eth0')).toContain('Current MAC:');
  });
});

describe('lists', () => {
  it('-l prints both lists with the layout of maclist.c', async () => {
    const pc = await root();
    expect(await pc.executeCommand('macchanger -l')).toBe([
      'Misc MACs:', 'Num    MAC        Vendor', '---    ---        ------',
      '0000 - 00:00:0c - Cisco Systems, Inc', '0001 - 00:0c:29 - VMware, Inc.', '0002 - 00:50:56 - VMware, Inc.',
      '', 'Wireless MACs:', 'Num    MAC        Vendor', '---    ---        ------',
      '0000 - 00:02:2d - Agere Systems',
    ].join('\n'));
  });

  it('--list=keyword keeps the numbering and filters on the vendor', async () => {
    const pc = await root();
    const text = await pc.executeCommand('macchanger --list=Cisco');
    expect(text).toContain('0000 - 00:00:0c - Cisco Systems, Inc');
    expect(text).not.toContain('VMware');
  });

  it('a missing data file is the error of maclist.c and nothing is changed', async () => {
    const pc = await root();
    await pc.executeCommand('rm /usr/share/macchanger/OUI.list');
    expect(await pc.executeCommand('macchanger -s eth0')).toBe('[ERROR] Could not read data file: /usr/share/macchanger/OUI.list');
  });
});
