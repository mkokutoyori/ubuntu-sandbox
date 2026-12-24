/**
 * `net.ipv4.tcp_tw_reuse` vaut 2 et decide, dans `connect()`, si le quadruplet d'une prise en TIME-WAIT peut etre repris.
 *
 * Mesure de depart : `cat /proc/sys/net/ipv4/tcp_tw_reuse` imprimait `0` ; la valeur etait rangee dans la
 * `SocketTable`, qui ne s'en servait que pour laisser un `bind()` sans SO_REUSEADDR evincer une prise en TIME-WAIT ;
 * `TcpStack.connectBucketTaken` tenait tout quadruplet existant pour occupe, TIME-WAIT compris, quelle que soit la
 * valeur ; une prise liee a un port explicite avec SO_REUSEADDR reprenait le quadruplet d'une prise en TIME-WAIT sans
 * condition, et la prise en TIME-WAIT restait a cote d'elle.
 *
 * Autorite : Linux v5.15.173. `net/ipv4/sysctl_net_ipv4.c` : `tcp_tw_reuse` est un u8 borne a [0, 2]
 * (`proc_dou8vec_minmax`, `extra1 = SYSCTL_ZERO`, `extra2 = &two`) ; `net/ipv4/tcp_ipv4.c` : `tcp_sk_init` le met a 2,
 * et `tcp_twsk_unique` decide : avec 2, la reprise n'est permise que si la prise en TIME-WAIT est liee a `lo` ou si
 * l'une de ses deux adresses est une boucle locale (127/8, ::1 ou ::ffff:127/104) ; la prise doit avoir vu des
 * horodatages (`tw_ts_recent_stamp` non nul) ; pendant la recherche d'un port ephemere (`twp` non nul), il faut en
 * plus que la valeur ne soit pas 0 et qu'une seconde au moins ait change depuis le dernier horodatage recu
 * (`time_after32(ktime_get_seconds(), tw_ts_recent_stamp)`) ; pour un port deja lie (`twp` nul, chemin de
 * `__inet_hash_connect`), l'horodatage suffit. La prise reprise part de `tw_snd_nxt + 65535 + 2` (1 si ce calcul fait
 * 0) et la prise en TIME-WAIT est retiree (`inet_twsk_deschedule_put`). `bind()` ne lit pas cette valeur
 * (`inet_csk_bind_conflict` ne regarde que `sk_reuse`). Les horloges du noyau ne sont pas modelisees : la seconde de
 * `ktime_get_seconds` est lue comme la seconde entiere de l'horloge de la machine.
 *
 * Laboratoire : deux LinuxPC relies par un cable, plage ephemere reduite a un seul port (`40000 40000`) pour que la
 * seconde connexion vers le meme service retombe sur le quadruplet de la premiere ; le client ferme le premier et
 * garde le TIME-WAIT.
 *
 * Mesure en ecrivant la sonde : une connexion liee explicitement avec SO_REUSEADDR sur le quadruplet d'une prise en
 * TIME-WAIT etait ESTABLISHED, mais l'echeance du TIME-WAIT qu'elle avait pris (60 s plus tard) la faisait disparaitre
 * de `ss -tan` : la prise en TIME-WAIT n'etait pas retiree, son minuteur courait encore.
 *
 * Discrimination (`git stash` des sources) : SEPT cas sur treize tombent. Les six autres passent des deux cotes : le
 * TEMOIN (la premiere connexion laisse le TIME-WAIT chez le client), la valeur 2 hors boucle locale, la valeur 1 dans
 * la meme seconde, la valeur 1 sans horodatages et la valeur 0 vers 127.0.0.1 (quatre refus, ce que faisait deja
 * l'ancienne regle qui refusait tout), et SO_REUSEADDR sur un port explicite avec horodatages (la reprise etait deja
 * permise et `ss` ne montrait qu'une ligne ; ce qui change, l'echeance du TIME-WAIT remplace, est mesure par un autre
 * cas).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask, MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { PortNumber } from '@/network/core/ports/PortNumber';
import type { TcpSocket } from '@/network/tcp/TcpStack';

const SERVICE_PORT = 7000;
const ONLY_EPHEMERAL_PORT = 40000;

let clock: VirtualTimeScheduler;

beforeEach(() => {
  resetCounters(); MACAddress.resetCounter(); resetDeviceCounters(); Logger.reset();
  EquipmentRegistry.resetInstance();
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

interface Lab { client: LinuxPC; server: LinuxPC }

async function lab(): Promise<Lab> {
  const client = new LinuxPC('linux-pc', 'CLIENT', 0, 0);
  const server = new LinuxPC('linux-pc', 'SERVER', 200, 0);
  client.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), new SubnetMask('255.255.255.0'));
  server.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), new SubnetMask('255.255.255.0'));
  new Cable('c1').connect(client.getPorts()[0], server.getPorts()[0]);
  server.getTcpStack().listen(SERVICE_PORT, { onAccept: () => {} });
  client.getTcpStack().listen(SERVICE_PORT, { onAccept: () => {} });
  await client.executeCommand(`sudo sysctl -w net.ipv4.ip_local_port_range="${ONLY_EPHEMERAL_PORT} ${ONLY_EPHEMERAL_PORT}"`);
  return { client, server };
}

function openThenCloseFirst(from: LinuxPC, to: string): TcpSocket {
  const socket = from.getTcpStack().connect(to, SERVICE_PORT);
  expect(socket?.state).toBe('established');
  socket!.close();
  clock.advance(10);
  expect(socket!.state).toBe('time-wait');
  return socket!;
}

function connectAgain(from: LinuxPC, to: string): TcpSocket | null {
  const socket = from.getTcpStack().connect(to, SERVICE_PORT);
  return socket !== null && socket.state === 'established' ? socket : null;
}

function rowsFor(ss: string, local: string, remote: string): string[] {
  return ss.split('\n').filter((line) => line.includes(` ${local} `) && line.includes(` ${remote}`));
}

describe('tcp_tw_reuse (Linux 5.15 tcp_twsk_unique)', () => {
  it('TEMOIN : la premiere connexion part du seul port ephemere et laisse le TIME-WAIT chez le client', async () => {
    const { client } = await lab();
    const first = openThenCloseFirst(client, '10.0.0.2');
    expect(first.localPort).toBe(ONLY_EPHEMERAL_PORT);
    const ss = await client.executeCommand('ss -tan');
    expect(rowsFor(ss, `10.0.0.1:${ONLY_EPHEMERAL_PORT}`, `10.0.0.2:${SERVICE_PORT}`).join('\n')).toMatch(/^TIME-WAIT/);
  });

  it('la valeur par defaut est 2, lue par /proc/sys et par sysctl', async () => {
    const { client } = await lab();
    expect(await client.executeCommand('cat /proc/sys/net/ipv4/tcp_tw_reuse')).toBe('2');
    expect(await client.executeCommand('sysctl net.ipv4.tcp_tw_reuse')).toBe('net.ipv4.tcp_tw_reuse = 2');
  });

  it('une valeur hors de [0, 2] est refusee et la valeur ne change pas', async () => {
    const { client } = await lab();
    const out = await client.executeCommand('sudo sysctl -w net.ipv4.tcp_tw_reuse=3');
    expect(out).toMatch(/Invalid argument/);
    expect(await client.executeCommand('cat /proc/sys/net/ipv4/tcp_tw_reuse')).toBe('2');
  });

  it('avec 2, un pair qui n\'est pas une boucle locale ne permet pas la reprise : le connect() echoue', async () => {
    const { client } = await lab();
    openThenCloseFirst(client, '10.0.0.2');
    clock.advance(2_000);
    expect(connectAgain(client, '10.0.0.2')).toBeNull();
  });

  it('avec 1, la seconde connexion reprend le quadruplet une seconde plus tard et la prise en TIME-WAIT disparait', async () => {
    const { client } = await lab();
    await client.executeCommand('sudo sysctl -w net.ipv4.tcp_tw_reuse=1');
    openThenCloseFirst(client, '10.0.0.2');
    clock.advance(2_000);
    const again = connectAgain(client, '10.0.0.2');
    expect(again?.localPort).toBe(ONLY_EPHEMERAL_PORT);
    const rows = rowsFor(await client.executeCommand('ss -tan'), `10.0.0.1:${ONLY_EPHEMERAL_PORT}`, `10.0.0.2:${SERVICE_PORT}`);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatch(/^ESTAB/);
  });

  it('avec 1, la prise reprise part de tw_snd_nxt + 65535 + 2', async () => {
    const { client } = await lab();
    await client.executeCommand('sudo sysctl -w net.ipv4.tcp_tw_reuse=1');
    const first = openThenCloseFirst(client, '10.0.0.2');
    const timeWaitSendNext = first.sendNext;
    clock.advance(2_000);
    const again = connectAgain(client, '10.0.0.2');
    expect(again?.sendNext).toBe((timeWaitSendNext + 65535 + 2 + 1) >>> 0);
  });

  it('avec 1, dans la meme seconde que le dernier horodatage recu, la reprise est refusee', async () => {
    const { client } = await lab();
    await client.executeCommand('sudo sysctl -w net.ipv4.tcp_tw_reuse=1');
    openThenCloseFirst(client, '10.0.0.2');
    expect(connectAgain(client, '10.0.0.2')).toBeNull();
  });

  it('avec 1 mais sans horodatages TCP, la reprise est refusee', async () => {
    const { client } = await lab();
    await client.executeCommand('sudo sysctl -w net.ipv4.tcp_tw_reuse=1');
    await client.executeCommand('sudo sysctl -w net.ipv4.tcp_timestamps=0');
    openThenCloseFirst(client, '10.0.0.2');
    clock.advance(2_000);
    expect(connectAgain(client, '10.0.0.2')).toBeNull();
  });

  it('avec 2, vers 127.0.0.1, la reprise est permise une seconde plus tard', async () => {
    const { client } = await lab();
    openThenCloseFirst(client, '127.0.0.1');
    clock.advance(2_000);
    expect(connectAgain(client, '127.0.0.1')?.localPort).toBe(ONLY_EPHEMERAL_PORT);
  });

  it('avec 0, meme vers 127.0.0.1, la reprise est refusee', async () => {
    const { client } = await lab();
    await client.executeCommand('sudo sysctl -w net.ipv4.tcp_tw_reuse=0');
    openThenCloseFirst(client, '127.0.0.1');
    clock.advance(2_000);
    expect(connectAgain(client, '127.0.0.1')).toBeNull();
  });

  it('un port lie explicitement avec SO_REUSEADDR reprend le quadruplet horodate meme avec 0, et la prise en TIME-WAIT disparait', async () => {
    const { client } = await lab();
    await client.executeCommand('sudo sysctl -w net.ipv4.tcp_tw_reuse=0');
    openThenCloseFirst(client, '10.0.0.2');
    const again = client.getTcpStack().connect('10.0.0.2', SERVICE_PORT, {
      localPort: new PortNumber(ONLY_EPHEMERAL_PORT), reuseAddress: true,
    });
    expect(again?.state).toBe('established');
    const rows = rowsFor(await client.executeCommand('ss -tan'), `10.0.0.1:${ONLY_EPHEMERAL_PORT}`, `10.0.0.2:${SERVICE_PORT}`);
    expect(rows).toHaveLength(1);
  });

  it('la connexion qui a repris le quadruplet survit a l\'echeance du TIME-WAIT qu\'elle remplace', async () => {
    const { client } = await lab();
    openThenCloseFirst(client, '10.0.0.2');
    const again = client.getTcpStack().connect('10.0.0.2', SERVICE_PORT, {
      localPort: new PortNumber(ONLY_EPHEMERAL_PORT), reuseAddress: true,
    });
    expect(again?.state).toBe('established');
    clock.advance(61_000);
    expect(again?.state).toBe('established');
    const rows = rowsFor(await client.executeCommand('ss -tan'), `10.0.0.1:${ONLY_EPHEMERAL_PORT}`, `10.0.0.2:${SERVICE_PORT}`);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatch(/^ESTAB/);
  });

  it('un port lie explicitement avec SO_REUSEADDR ne reprend pas un quadruplet qui n\'a jamais vu d\'horodatage', async () => {
    const { client } = await lab();
    await client.executeCommand('sudo sysctl -w net.ipv4.tcp_timestamps=0');
    openThenCloseFirst(client, '10.0.0.2');
    const again = client.getTcpStack().connect('10.0.0.2', SERVICE_PORT, {
      localPort: new PortNumber(ONLY_EPHEMERAL_PORT), reuseAddress: true,
    });
    expect(again).toBeNull();
  });
});
