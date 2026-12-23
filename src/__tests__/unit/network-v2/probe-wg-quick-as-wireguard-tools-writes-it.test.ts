/*
 * wg-quick up and down, from the shell and from the wg-quick@.service template.
 *
 * Authority: wireguard-tools v1.0.20210914, src/wg-quick/linux.bash (the order of the commands it narrates with "[#] ", `add_default()` with
 * its fwmark 51820, its two rules and its iptables-restore, `del_if()`, the `die` texts) and src/systemd/wg-quick@.service.
 *
 * Measured before the change: `wg-quick` was not found, `wg setconf` was refused, no wg-quick@.service existed.
 *
 * 6 cases, 5 fall before the change. Passes either way: the WITNESS (the two hosts reach each other outside the tunnel).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

let gateway: LinuxServer;
let laptop: LinuxServer;

beforeEach(async () => {
  __setDefaultScheduler(new VirtualTimeScheduler());
  EquipmentRegistry.resetInstance(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset();
  gateway = new LinuxServer('linux-server', 'GW', 0, 0);
  laptop = new LinuxServer('linux-server', 'LAPTOP', 0, 0);
  new Cable('c').connect(gateway.getPorts()[0], laptop.getPorts()[0]);
  await gateway.executeCommand('ip addr add 203.0.113.1/24 dev eth0');
  await laptop.executeCommand('ip addr add 203.0.113.2/24 dev eth0; ip route add default via 203.0.113.1');
  const keys: Record<string, { secret: string; open: string }> = {};
  for (const [name, host] of [['gateway', gateway], ['laptop', laptop]] as const) {
    await host.executeCommand('mkdir -p /etc/wireguard; umask 077; wg genkey > /etc/wireguard/private; wg pubkey < /etc/wireguard/private > /etc/wireguard/public');
    keys[name] = { secret: (await host.executeCommand('cat /etc/wireguard/private')).trim(), open: (await host.executeCommand('cat /etc/wireguard/public')).trim() };
  }
  await gateway.executeCommand(`cat > /etc/wireguard/wg0.conf <<'EOF'\n[Interface]\nAddress = 10.8.0.1/24\nListenPort = 51820\nPrivateKey = ${keys.gateway.secret}\nPostUp = echo %i is up\n\n[Peer]\nPublicKey = ${keys.laptop.open}\nAllowedIPs = 10.8.0.2/32\nEOF`);
  await laptop.executeCommand(`cat > /etc/wireguard/wg0.conf <<'EOF'\n[Interface]\nAddress = 10.8.0.2/24\nPrivateKey = ${keys.laptop.secret}\n\n[Peer]\nPublicKey = ${keys.gateway.open}\nEndpoint = 203.0.113.1:51820\nAllowedIPs = 10.8.0.0/24, 192.168.20.0/24\nEOF`);
});

const upThroughSystemd = (): Promise<string> => gateway.executeCommand('systemctl enable --now wg-quick@wg0');

describe('wg-quick 1.0.20210914', () => {
  it('up narrates each command and adds the routes the interface does not already cover', async () => {
    expect((await laptop.executeCommand('wg-quick up wg0')).trim().split('\n')).toEqual([
      '[#] ip link add wg0 type wireguard', '[#] wg setconf wg0 /dev/fd/63', '[#] ip -4 address add 10.8.0.2/24 dev wg0',
      '[#] ip link set mtu 1420 up dev wg0', '[#] ip -4 route add 192.168.20.0/24 dev wg0',
    ]);
    expect(await laptop.executeCommand('ip link show wg0')).toContain('<POINTOPOINT,NOARP,UP,LOWER_UP> mtu 1420');
  });

  it('the template unit brings the tunnel up at boot, and the ping crosses it', async () => {
    expect(await upThroughSystemd()).toContain('multi-user.target.wants/wg-quick@wg0.service');
    expect(await gateway.executeCommand('systemctl status wg-quick@wg0 --no-pager')).toContain('active (exited)');
    expect(await gateway.executeCommand('journalctl -u wg-quick@wg0 --no-pager -o cat')).toContain('wg0 is up');
    await laptop.executeCommand('wg-quick up wg0');
    expect(await laptop.executeCommand('ping -c 1 10.8.0.1')).toContain('1 received');
    expect(await laptop.executeCommand('wg show wg0')).toContain('latest handshake');
  });

  it('down removes the interface with its routes', async () => {
    await laptop.executeCommand('wg-quick up wg0');
    expect((await laptop.executeCommand('wg-quick down wg0')).trim()).toBe('[#] ip link delete dev wg0');
    const routes = await laptop.executeCommand('ip route');
    expect(routes).not.toContain('wg0');
    expect(routes).toContain('default via 203.0.113.1');
  });

  it('a default route goes through a table of its own, and down leaves nothing behind', async () => {
    await upThroughSystemd();
    const filterBefore = (await laptop.executeCommand('iptables-save')).split('\n').filter((line) => line.startsWith('-A'));
    await laptop.executeCommand("sed -i 's#^AllowedIPs.*#AllowedIPs = 0.0.0.0/0#' /etc/wireguard/wg0.conf");
    const up = await laptop.executeCommand('wg-quick up wg0');
    expect(up).toContain('[#] ip -4 rule add not fwmark 51820 table 51820');
    expect(up).toContain('[#] iptables-restore -n');
    const rules = await laptop.executeCommand('ip rule');
    expect(rules).toContain('from all lookup main suppress_prefixlength 0');
    expect(rules).toContain('not from all fwmark 0xca6c lookup 51820');
    expect(await laptop.executeCommand('ping -c 1 10.8.0.1')).toContain('1 received');
    const down = await laptop.executeCommand('wg-quick down wg0');
    expect(down).not.toMatch(/failed|error|No such/i);
    expect(await laptop.executeCommand('ip rule')).not.toContain('51820');
    expect((await laptop.executeCommand('iptables-save')).split('\n').filter((line) => line.startsWith('-A'))).toEqual(filterBefore);
  });

  it('refuses in its own words', async () => {
    expect((await laptop.executeCommand('wg-quick up nope')).trim()).toBe("wg-quick: `/etc/wireguard/nope.conf' does not exist");
    expect((await laptop.executeCommand('wg-quick down wg0')).trim()).toBe("wg-quick: `wg0' is not a WireGuard interface");
    await laptop.executeCommand('wg-quick up wg0');
    expect((await laptop.executeCommand('wg-quick up wg0')).trim()).toBe("wg-quick: `wg0' already exists");
  });

  it('WITNESS: the two hosts reach each other outside the tunnel', async () => {
    expect(await laptop.executeCommand('ping -c 1 203.0.113.1')).toContain('1 received');
  });
});
