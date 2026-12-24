/**
 * Le port source des sondes brutes de nmap vient de nmap (`base_port` de l'`ultra_scan` et numero d'essai), pas de
 * l'allocateur de `connect()` du noyau.
 *
 * Mesure de depart : `nmap -sS -p 20-30` emettait chaque SYN depuis le port que `TcpStack.scanProbeDetail` demandait
 * a l'allocateur de `connect()` (un port different par port vise, tire dans `ip_local_port_range`) ; `-sU` partait
 * toujours du port 51820, une constante du simulateur ; les sondes de decouverte `-PS`/`-PU` ignoraient `-g`.
 *
 * Autorite : nmap 7.94 (la version que le simulateur annonce), commit de publication 72d67cf4 (« Merge 7.94 release
 * branch ») du depot github.com/nmap/nmap. `scan_engine_raw.cc`, `sendIPScanProbe` : `sport = o.magic_port` si `-g` a
 * ete donne, sinon `sport_encode(USI->base_port, tryno)`, c'est-a-dire `base_port + tryno.opaque`. `scan_engine.h` :
 * `tryno_t` est l'union d'un octet `opaque` et des champs de bits `isPing:1` puis `seqnum:7`, donc, avec GCC sur une
 * machine petit-boutiste, `opaque = isPing | seqnum << 1` : la premiere sonde part de `base_port`, sa retransmission
 * (`retransmitProbe` : `seqnum++`) de `base_port + 2`. `increment_base_port` : `g_base_port` part de
 * `33000 + get_random_uint() % PRIME_32K` (`PRIME_32K` = 32261) et avance de 256 modulo `PRIME_32K` a CHAQUE
 * `UltraScanInfo::Init`, donc a chaque `ultra_scan`. `targets.cc`, `refresh_hostbatch` : un `ultra_scan` de decouverte
 * precede le balayage quand la cible est sur le segment Ethernet (`arpping`, meme sous `-Pn`, sauf
 * `--disable-arp-ping`) ou, sinon, sans `-Pn` (`massping`). Le tirage est fixe ici a 0 (`Math.random`), donc
 * `g_base_port` vaut 33000, la decouverte 33256 et le balayage qui la suit 33512.
 *
 * Ce qui n'est pas construit : nmap regroupe les cibles (64 par groupe pour un balayage TCP de 1000 ports,
 * `determineScanGroupSize`) et fait un `ultra_scan` par groupe ; la simulation fait une decouverte et un balayage par
 * invocation, partages par toutes les cibles, ce qui est exact jusqu'a un groupe.
 *
 * Discrimination (`git stash` des sources) : SIX cas sur sept tombent. Le TEMOIN (`-g 53` sur le balayage SYN, deja
 * honore) passe des deux cotes.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { Cable } from '@/network/hardware/Cable';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';

interface Cmd { executeCommand(cmd: string): Promise<string> }

async function type(d: Cmd, ...commands: string[]): Promise<string> {
  let last = '';
  for (const c of commands) last = await d.executeCommand(c);
  return last;
}

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset();
  EquipmentRegistry.resetInstance();
});

afterEach(() => { vi.restoreAllMocks(); });

async function segment() {
  const sw = new CiscoSwitch('switch-cisco', 'SW', 8, 0, 0);
  const scanner = new LinuxPC('linux-pc', 'SCANNER', 0, 0);
  const target = new LinuxServer('linux-server', 'TARGET', 200, 0);
  scanner.powerOn(); target.powerOn();
  new Cable('c1').connect(scanner.getPort('eth0')!, sw.getPort('FastEthernet0/1')!);
  new Cable('c2').connect(target.getPort('eth0')!, sw.getPort('FastEthernet0/2')!);
  await type(scanner, 'sudo ip link set eth0 up', 'sudo ip addr add 10.0.0.1/24 dev eth0');
  await type(target, 'sudo ip link set eth0 up', 'sudo ip addr add 10.0.0.2/24 dev eth0');
  await type(target, 'sudo systemctl start ssh');
  return { scanner, target };
}

function sentSourcePorts(output: string, protocol: 'TCP' | 'UDP'): number[] {
  const pattern = protocol === 'TCP'
    ? /^SENT \(\S+\) TCP \[10\.0\.0\.1:(\d+) > 10\.0\.0\.2:\d+ S seq=/
    : /^SENT \(\S+\) UDP 10\.0\.0\.1:(\d+) > 10\.0\.0\.2:\d+/;
  return output.split('\n').map((line) => pattern.exec(line)).filter((m) => m !== null).map((m) => Number(m![1]));
}

function synsTo(output: string, port: number): number[] {
  const pattern = new RegExp(`^SENT \\(\\S+\\) TCP \\[10\\.0\\.0\\.1:(\\d+) > 10\\.0\\.0\\.2:${port} S seq=`);
  return output.split('\n').map((line) => pattern.exec(line)).filter((m) => m !== null).map((m) => Number(m![1]));
}

describe('nmap 7.94 : le port source des sondes brutes', () => {
  it('TEMOIN : -g 53 fait partir toutes les sondes SYN du port 53', async () => {
    const { scanner } = await segment();
    const out = await type(scanner, 'sudo nmap -Pn -sS -g 53 --packet-trace -p 20-30 10.0.0.2');
    const ports = sentSourcePorts(out, 'TCP');
    expect(ports.length).toBe(11);
    expect(new Set(ports)).toEqual(new Set([53]));
  });

  it('sans -g, toutes les sondes d\'un balayage SYN partent du meme port', async () => {
    const { scanner } = await segment();
    const out = await type(scanner, 'sudo nmap -Pn -sS --packet-trace -p 20-30 10.0.0.2');
    const ports = sentSourcePorts(out, 'TCP');
    expect(ports.length).toBe(11);
    expect(new Set(ports).size).toBe(1);
  });

  it('ce port est base_port : 33512 apres la decouverte ARP, le tirage valant 0', async () => {
    const { scanner } = await segment();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const out = await type(scanner, 'sudo nmap -Pn -sS --packet-trace -p 22 10.0.0.2');
    expect(synsTo(out, 22)).toEqual([33512]);
  });

  it('sans decouverte (--disable-arp-ping -Pn), le balayage est le premier ultra_scan : 33256', async () => {
    const { scanner } = await segment();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const out = await type(scanner, 'sudo nmap -Pn --disable-arp-ping -sS --packet-trace -p 22 10.0.0.2');
    expect(synsTo(out, 22)).toEqual([33256]);
  });

  it('la retransmission d\'une sonde restee sans reponse part de base_port + 2', async () => {
    const { scanner, target } = await segment();
    await type(target, 'sudo iptables -A INPUT -p tcp --dport 81 -j DROP');
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const out = await type(scanner, 'sudo nmap -Pn -sS --packet-trace -p 81 10.0.0.2');
    expect(synsTo(out, 81)).toEqual([33512, 33514]);
  });

  it('une sonde de decouverte -PS part de la base de la decouverte, le balayage de la suivante ; -g les fixe toutes', async () => {
    const { scanner } = await segment();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const out = await type(scanner, 'sudo nmap --disable-arp-ping -PS80 -sS --packet-trace -p 22 10.0.0.2');
    expect(synsTo(out, 80)).toEqual([33256]);
    expect(synsTo(out, 22)).toEqual([33512]);
    const fixed = await type(scanner, 'sudo nmap --disable-arp-ping -PS80 -sS -g 53 --packet-trace -p 22 10.0.0.2');
    expect(synsTo(fixed, 80)).toEqual([53]);
    expect(synsTo(fixed, 22)).toEqual([53]);
  });

  it('un balayage UDP part de base_port, plus du port fixe 51820', async () => {
    const { scanner } = await segment();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const out = await type(scanner, 'sudo nmap -Pn -sU --packet-trace -p 53,161 10.0.0.2');
    const ports = sentSourcePorts(out, 'UDP');
    expect(ports.length).toBeGreaterThanOrEqual(2);
    expect(new Set(ports)).toEqual(new Set([33512]));
  });
});
