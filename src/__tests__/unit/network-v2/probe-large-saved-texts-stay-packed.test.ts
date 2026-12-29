/**
 * The large texts of a reopened topology (logs of several megabytes) are kept as the packed text the file carries, with what the
 * machine adds beside it, and unpacked by the first command that reads them or in the idle time after a terminal opens.
 *
 * Measured on tutoriels/securiser-windows-server-de-zero-a-heros/labs/34-fin-de-la-partie-8.json: pfirewall.log 6.3 MB, a
 * remote log 4.6 MB, two audit.log 1.8 MB and an investigation 1.9 MB were held unpacked; the lab weighed 66.9 MB in Node and
 * 40 MB after the change (journals included), and saving it went from 12.4 s to 1.6 s.
 *
 * Discrimination (sources of the parent commit): 5 of the 8 cases fall, the three memory cases, "a line logged by the
 * firewall keeps the creation date of the file" (the log was written again as a new file at each line) and "a file nobody
 * changed is saved without being packed again". Pass either way: the content of the reopened files, the added lines, the size
 * and first line, and the file that is read ahead (non-regression: those are the answers that had to stay).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadAllDevicePlatforms } from '@/network/devices/platformLoaders';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { WindowsServer } from '@/network/devices/WindowsServer';
import type { WindowsPC } from '@/network/devices/WindowsPC';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { Cable } from '@/network/hardware/Cable';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import * as zlib from '@/network/rsyslog/Zlib';
import { lazyTerminalManager } from '@/terminal/lazyTerminalManager';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';
import type { Equipment } from '@/network/equipment/Equipment';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { heldBy } from '../../support/heldMemory';
import { restoreProductionDefaults } from '../../support/productionDefaults';

vi.mock('@/network/rsyslog/Zlib', async (original) => {
  const real = await original<typeof zlib>();
  return { ...real, zlibCompress: vi.fn(real.zlibCompress) };
});

const MEGABYTE = 1_048_576;
const LINES = 100_000;
const LOG = Array.from({ length: LINES }, (_, n) => `2026-12-22 18:46:39 DROP TCP 203.0.113.66 192.168.20.10 ${30_000 + n} 445 0 - 0 0 0 - - - RECEIVE\n`).join('');
const SHORT_LOG = 'one line\n';
const REMOTE_LOG = '/var/log/remote.log';
const FIREWALL_LOG = 'C:\\Windows\\System32\\LogFiles\\Firewall\\pfirewall.log';

type Topology = ReturnType<typeof exportTopology>;
type Machine = Equipment & { executeCommand(line: string): Promise<string> };

const saved = (device: Equipment): Topology => JSON.parse(JSON.stringify(exportTopology('lab', new Map([[device.getId(), device]]), [], { moment: 'timePasses' } as never))) as Topology;
const vfsOf = (device: Equipment): VirtualFileSystem => (device as unknown as { executor: { vfs: VirtualFileSystem } }).executor.vfs;
const contentOf = (topology: Topology, name: string): string => topology.devices[0].files!.find(({ path }) => path.endsWith(name))!.content;

async function reopened<T extends Equipment>(topology: Topology): Promise<T> {
  return [...(await importTopology(JSON.parse(JSON.stringify(topology)) as Topology)).deviceInstances.values()][0] as T;
}

function linuxWithLog(log = LOG): Topology {
  const server = new LinuxServer('linux-server', 'SRV', 0, 0);
  vfsOf(server).writeFile(REMOTE_LOG, log, 0, 0, 0o022);
  return saved(server);
}

function windowsWithLog(log = LOG): Topology {
  const server = new WindowsServer('WIN');
  server.getFileSystem().mkdirp('C:\\Windows\\System32\\LogFiles\\Firewall');
  server.getFileSystem().createFile(FIREWALL_LOG, log);
  return saved(server);
}

describe('the large texts of a reopened topology', () => {
  beforeEach(async () => {
    restoreProductionDefaults();
    __setDefaultScheduler(new VirtualTimeScheduler());
    await loadAllDevicePlatforms();
  });

  it.each([['Linux', linuxWithLog], ['Windows', windowsWithLog]] as const)('are not held unpacked by a %s machine', async (_family, topologyOf) => {
    const topology = topologyOf();
    await reopened(topologyOf(SHORT_LOG));
    const { bytes, outsideTheHeap } = await heldBy(() => reopened(topology));
    expect(LOG.length).toBeGreaterThan(5 * MEGABYTE);
    expect(bytes + outsideTheHeap).toBeLessThan(4 * MEGABYTE);
  });

  it('stay packed when the machine adds lines to them', async () => {
    const topology = linuxWithLog();
    await reopened(linuxWithLog(SHORT_LOG));
    const { bytes, outsideTheHeap, value } = await heldBy(async () => {
      const server = await reopened<Machine>(topology);
      for (let line = 0; line < 20; line++) vfsOf(server).writeFile(REMOTE_LOG, `added ${line}\n`, 0, 0, 0o022, true);
      return server;
    });
    expect(bytes + outsideTheHeap).toBeLessThan(4 * MEGABYTE);
    expect(await value.executeCommand(`tail -n 2 ${REMOTE_LOG}`)).toBe('added 18\nadded 19');
    expect(vfsOf(value).readFile(REMOTE_LOG)).toBe(LOG + Array.from({ length: 20 }, (_, line) => `added ${line}\n`).join(''));
  });

  it('come back letter for letter, with their size and first line', async () => {
    const server = await reopened<Machine>(linuxWithLog());
    expect(await server.executeCommand(`stat -c %s ${REMOTE_LOG}`)).toBe(String(LOG.length));
    expect(await server.executeCommand(`head -n 1 ${REMOTE_LOG}`)).toBe(LOG.slice(0, LOG.indexOf('\n')));
    expect(await server.executeCommand(`wc -l ${REMOTE_LOG}`)).toBe(`${LINES} ${REMOTE_LOG}`);
    const windows = await reopened<WindowsPC>(windowsWithLog());
    expect(windows.getFileSystem().resolve(FIREWALL_LOG)?.size).toBe(LOG.length);
    expect(windows.getFileSystem().readFile(FIREWALL_LOG).content).toBe(LOG);
  });

  it('take an added line on Windows as Add-Content writes it', async () => {
    const windows = await reopened<WindowsPC>(windowsWithLog());
    windows.getFileSystem().appendFile(FIREWALL_LOG, 'last line\n');
    expect(windows.getFileSystem().resolve(FIREWALL_LOG)?.size).toBe(LOG.length + 'last line\n'.length);
    expect(windows.getFileSystem().readFile(FIREWALL_LOG).content).toBe(`${LOG}last line\n`);
    expect(contentOf(saved(windows), 'pfirewall.log')).not.toBe(contentOf(windowsWithLog(), 'pfirewall.log'));
  });

  it('are saved without being packed again when nobody changed them', async () => {
    const first = linuxWithLog();
    const server = await reopened(first);
    const packing = vi.mocked(zlib.zlibCompress);
    packing.mockClear();
    const second = saved(server);
    expect(contentOf(second, 'remote.log')).toBe(contentOf(first, 'remote.log'));
    expect(packing.mock.calls.filter(([bytes]) => bytes.length === LOG.length)).toHaveLength(0);
  });

  it('are read ahead once a terminal is open', async () => {
    const server = await reopened(linuxWithLog());
    const session = await lazyTerminalManager.openTerminal(server);
    expect(session).not.toBeNull();
    const inode = vfsOf(server).resolveInode(REMOTE_LOG)!;
    await vi.waitFor(() => expect(Object.getOwnPropertyDescriptor(inode, 'content')?.get).toBeUndefined(), { timeout: 5_000 });
    expect(inode.content).toBe(LOG);
    lazyTerminalManager.closeTerminal(session!);
  });
});

describe('the log of the Windows firewall', () => {
  beforeEach(() => {
    restoreProductionDefaults();
  });

  it('keeps the creation date of the file when a line is added', async () => {
    const server = new WindowsServer('WIN');
    const client = new LinuxPC('linux-pc', 'CLI', 0, 0);
    server.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), new SubnetMask('255.255.255.0'));
    client.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), new SubnetMask('255.255.255.0'));
    new Cable('c').connect(server.getPorts()[0], client.getPorts()[0]);
    const shell = PowerShellSubShell.create(server).subShell;
    await shell.processLine('Set-NetFirewallProfile -All -DefaultInboundAction Block -LogBlocked True');
    await client.executeCommand('ping -c 1 -W 1 10.0.0.1');
    const file = server.getFileSystem().resolve(FIREWALL_LOG)!;
    const { ctime, size } = file;
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    await client.executeCommand('ping -c 1 -W 1 10.0.0.1');
    const later = server.getFileSystem().resolve(FIREWALL_LOG)!;
    expect(later.size).toBeGreaterThan(size);
    expect(later.ctime.getTime()).toBe(ctime.getTime());
  });
});
