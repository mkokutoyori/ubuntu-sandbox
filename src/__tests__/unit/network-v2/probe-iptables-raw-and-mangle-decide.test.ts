/*
 * The raw and mangle tables decide, and marks travel between them.
 *
 * Authority: iptables 1.8.7 (Ubuntu source package): extensions/libxt_MARK.c, libxt_CONNMARK.c, libxt_connmark.c (save and print
 * functions), iptables/iptables-restore.c (every command of iptables is accepted, -I and -D included), iptables/iptables.c
 * `make_delete_mask()` (-D compares the parsed rule, so 192.0.2.2 and 192.0.2.2/32 are the same); net/ipv4/netfilter/iptable_raw.c and
 * iptable_mangle.c for the order of the hooks.
 *
 * Measured before the change: rules in raw and mangle were stored, listed and never evaluated; -j CONNMARK was refused; -m connmark was
 * accepted and always answered no; -D with the other spelling of an address found nothing; iptables-restore ignored -I and -D.
 *
 * 8 cases, 7 fall before the change. Passes either way: the WITNESS (no rule: the echo is answered; a filter rule: it is dropped).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

let server: LinuxServer;
let client: LinuxServer;

beforeEach(async () => {
  EquipmentRegistry.resetInstance(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset();
  server = new LinuxServer('linux-server', 'SRV', 0, 0);
  client = new LinuxServer('linux-server', 'CLI', 0, 0);
  new Cable('c').connect(server.getPorts()[0], client.getPorts()[0]);
  await server.executeCommand('ip addr add 192.0.2.1/24 dev eth0');
  await client.executeCommand('ip addr add 192.0.2.2/24 dev eth0');
});

const answered = async (): Promise<boolean> => (await client.executeCommand('ping -c 1 -W 1 192.0.2.1')).includes('1 received');

describe('the raw and mangle tables decide', () => {
  it('raw PREROUTING drops an echo before the filter table sees it', async () => {
    await server.executeCommand('iptables -t raw -A PREROUTING -p icmp -j DROP');
    expect(await answered()).toBe(false);
  });

  it('mangle INPUT drops too', async () => {
    await server.executeCommand('iptables -t mangle -A INPUT -p icmp -j DROP');
    expect(await answered()).toBe(false);
  });

  it('a mark set by mangle PREROUTING is read by the filter table', async () => {
    await server.executeCommand('iptables -t mangle -A PREROUTING -p icmp -j MARK --set-mark 7; iptables -A INPUT -m mark --mark 7 -j DROP');
    expect(await answered()).toBe(false);
  });

  it('CONNMARK saves the mark on the connection and restores it', async () => {
    await server.executeCommand('iptables -t mangle -A PREROUTING -p icmp -j MARK --set-mark 9');
    await server.executeCommand('iptables -t mangle -A PREROUTING -p icmp -j CONNMARK --save-mark');
    await server.executeCommand('iptables -A INPUT -m connmark --mark 9 -j DROP');
    expect(await answered()).toBe(false);
  });

  it('iptables-save and -L spell the marks as libxt_MARK, libxt_CONNMARK and libxt_connmark', async () => {
    await server.executeCommand('iptables -t mangle -A PREROUTING -p udp -j MARK --set-mark 5; iptables -t mangle -A PREROUTING -p udp -j CONNMARK --save-mark');
    await server.executeCommand('iptables -t mangle -A OUTPUT -m connmark ! --mark 9 -j CONNMARK --restore-mark --mask 0xff');
    expect((await server.executeCommand('iptables-save -t mangle')).split('\n').filter((line) => line.startsWith('-A'))).toEqual([
      '-A PREROUTING -p udp -j MARK --set-xmark 0x5/0xffffffff',
      '-A PREROUTING -p udp -j CONNMARK --save-mark --nfmask 0xffffffff --ctmask 0xffffffff',
      '-A OUTPUT -m connmark ! --mark 0x9 -j CONNMARK --restore-mark --nfmask 0xff --ctmask 0xff',
    ]);
    const listed = await server.executeCommand('iptables -t mangle -L -n');
    expect(listed).toContain('MARK set 0x5');
    expect(listed).toContain('CONNMARK save');
    expect(listed).toContain('connmark match ! 0x9 CONNMARK restore mask 0xff');
  });

  it('-D finds the rule whatever the spelling of its address', async () => {
    await server.executeCommand('iptables -A INPUT -s 192.0.2.2 -j DROP');
    expect(await answered()).toBe(false);
    expect((await server.executeCommand('iptables -D INPUT -s 192.0.2.2/32 -j DROP')).trim()).toBe('');
    expect(await answered()).toBe(true);
  });

  it('iptables-restore -n takes insertions and deletions', async () => {
    await server.executeCommand("printf '*filter\\n-I INPUT -p icmp -j DROP\\nCOMMIT\\n' | iptables-restore -n");
    expect(await answered()).toBe(false);
    await server.executeCommand("printf '*filter\\n-D INPUT -p icmp -j DROP\\nCOMMIT\\n' | iptables-restore -n");
    expect(await answered()).toBe(true);
  });

  it('WITNESS: with no rule the echo is answered, and a filter rule drops it', async () => {
    expect(await answered()).toBe(true);
    await server.executeCommand('iptables -A INPUT -p icmp -j DROP');
    expect(await answered()).toBe(false);
  });
});
