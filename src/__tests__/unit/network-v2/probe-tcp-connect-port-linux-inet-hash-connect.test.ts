/*
 * Le port source d'un connect() Linux vient de __inet_hash_connect, pas d'un compteur.
 *
 * Mesure en ecrivant le chapitre 9 du livre Syslog : une machine Linux du lab ouvrait ses
 * connexions TCP sur 32768, puis 32769, 32770, pendant que l'UDP tirait ses ports au hasard. Deux
 * allocateurs pour une meme question : TcpStack.nextEphemeral (un curseur) et
 * layers/transport/EphemeralPorts.allocateEphemeralPort.
 *
 * Autorite : Linux v5.15.173 (le simulateur annonce 5.15.0-130-generic), lu dans
 * net/ipv4/inet_hashtables.c (__inet_hash_connect : RFC 6056 §3.3.4 algorithme 4, high++,
 * remaining pair, table_perturb de 1 << 16 cases, offset = (table_perturb[index] +
 * (port_offset >> 32)) % remaining puis pair, parite de low d'abord, pas de 2, puis l'autre parite,
 * table_perturb[index] += max(i, (prandom & 7) * 2) + 2 ; un port dont le seau a ete lie par bind()
 * est saute, un port pris par un autre connect() est repris si le quadruplet differe),
 * net/core/secure_seq.c (secure_ipv4_port_ephemeral : siphash_4u32(saddr, daddr, dport,
 * jiffies / (10 * HZ), net_secret)) et net/ipv4/inet_connection_sock.c (inet_csk_find_open_port :
 * un bind() sur le port 0 prend un decalage au hasard, impair, l'autre parite ensuite ; avec
 * SO_REUSEADDR, la moitie basse de la plage d'abord, [32768, 46884[, puis la haute). OpenSSH 8.9p1
 * pose SO_REUSEADDR sur toute ecoute de redirection (channels.c, channel_setup_fwd_listener_tcpip).
 *
 * Discrimination (git stash du correctif) : six cas sur sept tombent. Le TEMOIN passe des deux
 * cotes : il prouve que le banc ouvre une vraie connexion, que la pile range dans
 * [32768, 60999] et que ss la montre.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, IPAddress, SubnetMask, resetCounters } from '@/network/core/types';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { PORT_ANY } from '@/network/core/ports/PortNumber';
import { sipHash24 } from '@/crypto/mac/sipHash';

const SERVICE_PORT = 7000;
const LINUX_LOW = 32768;
const LINUX_SPAN = 61000 - LINUX_LOW;

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  EquipmentRegistry.resetInstance();
  Logger.clear();
});

function lab(): { client: LinuxPC; servers: LinuxPC[] } {
  const sw = new GenericSwitch('switch-generic', 'sw', 8, 0, 0);
  const client = new LinuxPC('linux-pc', 'client', 0, 0);
  const servers = [new LinuxPC('linux-pc', 'b', 0, 0), new LinuxPC('linux-pc', 'c', 0, 0)];
  [client, ...servers].forEach((device, index) => {
    new Cable(`c${index}`).connect(device.getPorts()[0], sw.getPorts()[index]);
    device.getPorts()[0].configureIP(new IPAddress(`10.0.0.${index + 1}`), new SubnetMask('255.255.255.0'));
  });
  [client, ...servers, sw].forEach((device) => device.powerOn());
  for (const server of servers) server.getTcpStack().listen(SERVICE_PORT, { onAccept: () => undefined });
  return { client, servers };
}

function connectFrom(client: LinuxPC, address: string): number | null {
  return client.getTcpStack().connect(address, SERVICE_PORT)?.localPort ?? null;
}

const zeros = (length: number): Uint8Array => new Uint8Array(length);

function kernelPort(nowMs: number, source: number[], target: number[], perturbation: number): number {
  const timeseed = Math.floor(nowMs / 10_000);
  const input = Uint8Array.from([
    ...source, ...target, SERVICE_PORT >> 8, SERVICE_PORT & 0xff, 0, 0,
    timeseed & 0xff, (timeseed >>> 8) & 0xff, (timeseed >>> 16) & 0xff, (timeseed >>> 24) & 0xff,
  ]);
  const digest = sipHash24(input, zeros(16));
  const high = new DataView(digest.buffer).getUint32(4, true);
  return LINUX_LOW + ((((perturbation + high) >>> 0) % LINUX_SPAN) & ~1);
}

describe('Linux connect() source port: __inet_hash_connect', () => {
  it('WITNESS: a connection gets a port of the Linux range and ss shows it', async () => {
    const { client } = lab();
    const port = connectFrom(client, '10.0.0.2');
    expect(port).not.toBeNull();
    expect(port!).toBeGreaterThanOrEqual(LINUX_LOW);
    expect(port!).toBeLessThanOrEqual(60999);
    expect(await client.executeCommand('ss -tnH')).toContain(`10.0.0.1:${port}`);
  });

  it('two connections to one destination take ports of low parity, 2 to 16 apart', () => {
    const { client } = lab();
    const first = connectFrom(client, '10.0.0.2')!;
    const second = connectFrom(client, '10.0.0.2')!;
    expect(first % 2).toBe(0);
    expect(second % 2).toBe(0);
    const advance = (second - first + LINUX_SPAN) % LINUX_SPAN;
    expect(advance).toBeGreaterThanOrEqual(2);
    expect(advance).toBeLessThanOrEqual(16);
  });

  it('the offset is the siphash of saddr, daddr, dport and the 10 s time seed, as secure_ipv4_port_ephemeral', async () => {
    const { client } = lab();
    const { LinuxPortSelection } = await import('@/network/layers/transport/EphemeralPorts');
    client.getTcpStack().setPortSelection(new LinuxPortSelection(zeros));
    const nowMs = client.getTcpStack().nowMs();
    const towardB = kernelPort(nowMs, [10, 0, 0, 1], [10, 0, 0, 2], 0);
    const towardC = kernelPort(nowMs, [10, 0, 0, 1], [10, 0, 0, 3], 0);
    expect(connectFrom(client, '10.0.0.2')).toBe(towardB);
    expect(connectFrom(client, '10.0.0.2')).toBe(towardB + 2);
    expect(connectFrom(client, '10.0.0.3')).toBe(towardC);
  });

  it('a port taken by connect() serves another destination; the same quadruplet moves to the other parity', async () => {
    const { client } = lab();
    expect(await client.executeCommand('sudo sysctl -w net.ipv4.ip_local_port_range="40000 40001"'))
      .toBe('net.ipv4.ip_local_port_range = 40000\t40001');
    expect(connectFrom(client, '10.0.0.2')).toBe(40000);
    expect(connectFrom(client, '10.0.0.3')).toBe(40000);
    expect(connectFrom(client, '10.0.0.2')).toBe(40001);
    expect(connectFrom(client, '10.0.0.2')).toBeNull();
    const rows = await client.executeCommand('ss -tnH');
    expect(rows).toMatch(/10\.0\.0\.1:40000\s+10\.0\.0\.2:7000/);
    expect(rows).toMatch(/10\.0\.0\.1:40000\s+10\.0\.0\.3:7000/);
  });

  it('a port whose bucket a listener holds is never shared by connect()', async () => {
    const { client } = lab();
    await client.executeCommand('sudo sysctl -w net.ipv4.ip_local_port_range="40000 40001"');
    client.getTcpStack().listen(40000, { onAccept: () => undefined });
    expect(connectFrom(client, '10.0.0.2')).toBe(40001);
    expect(connectFrom(client, '10.0.0.3')).toBe(40001);
    expect(connectFrom(client, '10.0.0.2')).toBeNull();
  });

  it('a listener bound to port 0 gets an odd port, as inet_csk_find_open_port', async () => {
    const { client } = lab();
    const listener = client.getTcpStack().listen(PORT_ANY, { onAccept: () => undefined });
    expect(listener.localPort % 2).toBe(1);
    expect(listener.localPort).toBeGreaterThan(LINUX_LOW);
    expect(await client.executeCommand('ss -tlnH')).toContain(`0.0.0.0:${listener.localPort}`);
  });

  it('with SO_REUSEADDR the port-0 listener first searches the lower half of the range', () => {
    const { client } = lab();
    const ports = Array.from({ length: 20 }, () =>
      client.getTcpStack().listen(PORT_ANY, { onAccept: () => undefined, reuseAddress: true }).localPort);
    for (const port of ports) {
      expect(port % 2).toBe(1);
      expect(port).toBeGreaterThan(LINUX_LOW);
      expect(port).toBeLessThan(LINUX_LOW + ((LINUX_SPAN >> 2) << 1));
    }
  });
});
