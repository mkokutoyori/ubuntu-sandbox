/*
 * Probe — a machine reopened as it was goes on: it neither writes nor sends the lines of a boot that its saved logs then cover.
 *
 * Measured on e420b5d4c while looking for the time an opening takes. The boot of each machine wrote a hundred lines in the journal and in the four text logs,
 * all replaced a moment later by the saved files; and a machine whose rsyslog forwards sent those lines on the cable, so that a collector received at each
 * opening a boot nobody had made: 93 datagrams in the lab below.
 *
 * The same measure showed logs lost at an ordinary save: a log file equal to the one of a factory machine was left out, so a PC nobody had used yet found
 * its journal again after an opening, but only the new boot in syslog, auth.log and kern.log (88 lines of syslog out of 88 gone). A file of /var/log belongs
 * to the moment that is saved, it is now always written, and one that was deleted is noted as removed instead of coming back with the lines of a boot.
 *
 * On e420b5d4c four cases of nine fall: the datagrams sent at the opening, the logs of an unused machine, reopened as it was or some time later, and the
 * deleted logs. The five others pass on both sides: the witness of the lab, the line forwarded after the opening, the logs of a used machine found as they
 * were saved, the journal copied elsewhere, which is a file like any other, and a file of an older version that has the journal without the text logs.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@/network/devices/platforms/linuxPlatform';
import type { EthernetFrame, IPv4Packet, UDPPacket } from '@/network/core/types';
import { createDevice } from '@/network/devices/deviceFactoryCore';
import type { LinuxServer } from '@/network/devices/LinuxServer';
import type { Equipment } from '@/network/equipment/Equipment';
import { Cable } from '@/network/hardware/Cable';
import { buildConnection, type Connection } from '@/store/networkStore';
import { exportTopology, importTopology, type TopologyExport } from '@/store/topologySerializer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const COPY = '/root/incident/log/journal/copie/system.journal';

const typed = async (device: LinuxServer, line: string): Promise<string> => String(await device.executeCommand(line)).trimEnd();
const server = (name: string): LinuxServer => createDevice('linux-server', 0, 0, name) as LinuxServer;

function syslogDatagrams(sent: readonly EthernetFrame[]): UDPPacket[] {
  return sent.map(({ payload }) => (payload as IPv4Packet | undefined)?.payload as UDPPacket | undefined)
    .filter((datagram): datagram is UDPPacket => datagram?.type === 'udp' && datagram.destinationPort === 514);
}

beforeEach(() => restoreProductionDefaults());
afterEach(() => vi.restoreAllMocks());

describe('a collector and a machine that forwards, saved then reopened as they were', () => {
  let saved: TopologyExport;
  let sender: LinuxServer;
  let connections: Connection[];

  const sentWhile = async (work: () => Promise<unknown>): Promise<UDPPacket[]> => {
    const frames: EthernetFrame[] = [];
    const carry = Cable.prototype.transmit;
    vi.spyOn(Cable.prototype, 'transmit').mockImplementation(function transmit(this: Cable, frame, port) {
      frames.push(frame);
      return carry.call(this, frame, port);
    });
    await work();
    vi.restoreAllMocks();
    return syslogDatagrams(frames);
  };

  const reopened = async (): Promise<Map<string, LinuxServer>> => {
    const { deviceInstances, warnings } = await importTopology(JSON.parse(JSON.stringify(saved)) as TopologyExport);
    expect(warnings).toEqual([]);
    return new Map([...deviceInstances.values()].map((device) => [device.getName(), device as LinuxServer]));
  };

  beforeEach(async () => {
    const collector = server('SRV-LOGS');
    sender = server('SRV-WEB');
    connections = [buildConnection(collector, 'eth0', sender, 'eth0', 'ethernet')].filter((made): made is Connection => made !== null);
    await typed(collector, 'sudo ip addr add 192.168.50.5/24 dev eth0');
    await typed(sender, 'sudo ip addr add 192.168.50.9/24 dev eth0');
    await typed(sender, 'echo "*.* @192.168.50.5:514" | sudo tee /etc/rsyslog.d/90-envoi.conf');
    await typed(sender, 'sudo systemctl restart rsyslog');
    await typed(sender, `sudo mkdir -p ${COPY.slice(0, COPY.lastIndexOf('/'))}`);
    await typed(sender, `sudo cp /var/log/journal/*/system.journal ${COPY}`);
    const devices = new Map<string, Equipment>([collector, sender].map((device) => [device.getId(), device]));
    saved = exportTopology('envoi', devices, connections, { moment: 'frozen' });
  });

  it('the lab is sound: a line logged by hand crosses the cable', async () => {
    const sent = await sentWhile(() => typed(sender, 'logger -t essai "ligne tapee"'));
    expect(sent.length).toBeGreaterThan(0);
  });

  it('sends no line of a boot at the opening', async () => {
    expect(await sentWhile(reopened)).toEqual([]);
  });

  it('forwards the next line once it is open', async () => {
    const web = (await reopened()).get('SRV-WEB')!;
    const sent = await sentWhile(() => typed(web, 'logger -t essai "apres la reouverture"'));
    expect(sent.length).toBeGreaterThan(0);
    expect(await typed(web, 'sudo tail -n 5 /var/log/syslog')).toContain('apres la reouverture');
  });

  it('finds the logs as they were saved', async () => {
    const web = (await reopened()).get('SRV-WEB')!;
    const count = 'sudo journalctl --no-pager -o short-monotonic -t systemd | sha256sum';
    expect(await typed(web, count)).toBe(await typed(sender, count));
    expect(await typed(web, 'sudo sha256sum /var/log/boot.log /var/log/kern.log')).toBe(await typed(sender, 'sudo sha256sum /var/log/boot.log /var/log/kern.log'));
  });

  it('keeps the journal copied outside /var/log', async () => {
    const web = (await reopened()).get('SRV-WEB')!;
    const question = `sudo sha256sum ${COPY}`;
    expect(await typed(web, question)).toBe(await typed(sender, question));
    expect(await typed(web, question)).toMatch(/^[0-9a-f]{64} /);
  });
});

describe('a machine nobody has used yet', () => {
  const LOGS = ['/var/log/syslog', '/var/log/auth.log', '/var/log/kern.log', '/var/log/boot.log'];

  const readLogs = (device: Equipment): string[] => {
    const { vfs } = (device as unknown as { executor: { vfs: { readFile(path: string): string | null } } }).executor;
    return LOGS.map((path) => vfs.readFile(path) ?? '');
  };

  const savedOf = (device: LinuxServer, moment: 'frozen' | 'timePasses'): TopologyExport =>
    JSON.parse(JSON.stringify(exportTopology('neuve', new Map<string, Equipment>([[device.getId(), device]]), [], { moment }))) as TopologyExport;

  const reopenedAlone = async (topology: TopologyExport): Promise<Equipment> => [...(await importTopology(topology)).deviceInstances.values()][0];

  it.each(['frozen', 'timePasses'] as const)('finds its text logs again (%s)', async (moment) => {
    const machine = createDevice('linux-pc', 0, 0, 'NEUVE') as LinuxServer;
    const before = readLogs(machine);
    expect(before.map((text) => text.length > 0)).toEqual([true, true, true, true]);
    const after = readLogs(await reopenedAlone(savedOf(machine, moment)));
    expect(after.map((text, index) => text.startsWith(before[index]))).toEqual([true, true, true, true]);
    if (moment === 'frozen') expect(after).toEqual(before);
  });

  it('does not find again a log that was deleted before the save', async () => {
    const machine = createDevice('linux-pc', 0, 0, 'NEUVE') as LinuxServer;
    await machine.executeCommand('sudo rm /var/log/kern.log /var/log/boot.log');
    const listed = 'ls /var/log/syslog /var/log/auth.log /var/log/kern.log /var/log/boot.log 2>/dev/null';
    expect(await machine.executeCommand(listed)).toBe('/var/log/auth.log  /var/log/syslog');
    const again = await reopenedAlone(savedOf(machine, 'frozen'));
    expect(await again.executeCommand(listed)).toBe('/var/log/auth.log  /var/log/syslog');
  });

  it('writes the text logs that an older file does not carry', async () => {
    const topology = savedOf(createDevice('linux-pc', 0, 0, 'NEUVE') as LinuxServer, 'frozen');
    const [device] = topology.devices;
    device.files = device.files!.filter(({ path }) => !LOGS.includes(path));
    expect(device.files.some(({ path }) => path.endsWith('.journal'))).toBe(true);
    expect(readLogs(await reopenedAlone(topology)).map((text) => text.length > 0)).toEqual([true, true, true, true]);
  });
});
