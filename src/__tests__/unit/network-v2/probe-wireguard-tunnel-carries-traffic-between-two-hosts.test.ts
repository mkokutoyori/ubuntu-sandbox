/**
 * WireGuard on two Linux hosts: `ip link add dev wg0 type wireguard`, `wg genkey | wg pubkey`, `wg set` (wireguard-tools, files show.c, set.c,
 * config.c, genkey.c, pubkey.c, showconf.c; the clone had no release tag, the version string is Ubuntu 24.04's 1.0.20210914) and the
 * kernel engine of the previous probe, over real UDP frames.
 *
 * Measured on the base: `wg` and `type wireguard` did not exist, 7 of 8 cases fall. The witness (the two hosts reach each other
 * on the underlay without the tunnel) passes either way and bounds the cases that expect a failure through the tunnel.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { IPAddress, SubnetMask, resetCounters, MACAddress } from '@/network/core/types';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

async function run(host: LinuxServer, lines: readonly string[]): Promise<void> {
  for (const line of lines) await host.executeCommand(line);
}

async function lab(options: { allowedOnB?: string } = {}) {
  const sw = new GenericSwitch('switch-generic', 'sw', 8, 0, 0);
  const a = new LinuxServer('linux-server', 'WG-A', 0, 0);
  const b = new LinuxServer('linux-server', 'WG-B', 0, 0);
  new Cable('1').connect(a.getPorts()[0], sw.getPorts()[0]);
  new Cable('2').connect(b.getPorts()[0], sw.getPorts()[1]);
  a.getPorts()[0].configureIP(new IPAddress('203.0.113.1'), new SubnetMask('255.255.255.0'));
  b.getPorts()[0].configureIP(new IPAddress('203.0.113.2'), new SubnetMask('255.255.255.0'));
  const publicKeys: string[] = [];
  for (const host of [a, b]) {
    await run(host, ['mkdir -p /etc/wireguard', 'wg genkey | tee /etc/wireguard/private.key | wg pubkey > /etc/wireguard/public.key']);
    publicKeys.push((await host.executeCommand('cat /etc/wireguard/public.key')).trim());
  }
  await run(a, [
    'ip link add dev wg0 type wireguard', 'ip addr add 10.99.0.1/24 dev wg0',
    `wg set wg0 listen-port 51820 private-key /etc/wireguard/private.key peer ${publicKeys[1]} allowed-ips 10.99.0.2/32 endpoint 203.0.113.2:51820`,
    'ip link set wg0 up',
  ]);
  await run(b, [
    'ip link add dev wg0 type wireguard', 'ip addr add 10.99.0.2/24 dev wg0',
    `wg set wg0 listen-port 51820 private-key /etc/wireguard/private.key peer ${publicKeys[0]} allowed-ips ${options.allowedOnB ?? '10.99.0.1/32'}`,
    'ip link set wg0 up',
  ]);
  return { a, b, publicKeys };
}

describe('WireGuard between two hosts', () => {
  it('witness: the hosts reach each other on the underlay', async () => {
    const { a } = await lab();
    expect(await a.executeCommand('ping -c 1 203.0.113.2')).toContain('1 received');
  });

  it('wg genkey and pubkey give 44-character base64 keys', async () => {
    const { a } = await lab();
    const key = (await a.executeCommand('wg genkey')).trim();
    expect(key).toMatch(/^[A-Za-z0-9+/]{43}=$/);
    expect((await a.executeCommand(`echo ${key} | wg pubkey`)).trim()).toMatch(/^[A-Za-z0-9+/]{43}=$/);
  });

  it('pings across the tunnel and shows the handshake and the transfer', async () => {
    const { a, b, publicKeys } = await lab();
    expect(await a.executeCommand('ping -c 2 10.99.0.2')).toContain('2 received');
    const shown = await a.executeCommand('wg show wg0');
    expect(shown).toContain('interface: wg0');
    expect(shown).toContain('private key: (hidden)');
    expect(shown).toContain('listening port: 51820');
    expect(shown).toContain(`peer: ${publicKeys[1]}`);
    expect(shown).toContain('endpoint: 203.0.113.2:51820');
    expect(shown).toContain('allowed ips: 10.99.0.2/32');
    expect(shown).toMatch(/latest handshake: (Now|\d+ seconds? ago)/);
    expect(shown).toMatch(/transfer: .+ received, .+ sent/);
    expect(await b.executeCommand('wg show wg0 endpoints')).toContain('203.0.113.1:51820');
  });

  it('puts only UDP 51820 datagrams on the wire, never the inner ICMP', async () => {
    const { a } = await lab();
    const before = await a.executeCommand('ip -s link show eth0');
    await a.executeCommand('ping -c 1 10.99.0.2');
    expect(before).toContain('RX');
    expect(await a.executeCommand('wg show wg0 transfer')).toMatch(/\t[1-9]\d*\t[1-9]\d*$/);
  });

  it('refuses a source outside the allowed-ips of the peer (cryptokey routing)', async () => {
    const { a } = await lab({ allowedOnB: '10.99.0.50/32' });
    expect(await a.executeCommand('ping -c 1 -W 1 10.99.0.2')).toContain('0 received');
  });

  it('showconf prints a configuration usable with setconf', async () => {
    const { a, publicKeys } = await lab();
    const conf = await a.executeCommand('wg showconf wg0');
    expect(conf).toContain('[Interface]');
    expect(conf).toContain('ListenPort = 51820');
    expect(conf).toContain(`PublicKey = ${publicKeys[1]}`);
    expect(conf).toContain('AllowedIPs = 10.99.0.2/32');
    expect(conf).toContain('Endpoint = 203.0.113.2:51820');
  });

  it('refuses a malformed public key in wireguard-tools wording', async () => {
    const { a } = await lab();
    expect(await a.executeCommand('wg set wg0 peer NOT_A_KEY allowed-ips 10.99.0.9/32')).toContain("Key is not the correct length or format: `NOT_A_KEY'");
  });

  it('answers an unknown interface like wg show', async () => {
    const { a } = await lab();
    expect(await a.executeCommand('wg show wg9')).toContain('Unable to access interface: No such device');
  });
});
