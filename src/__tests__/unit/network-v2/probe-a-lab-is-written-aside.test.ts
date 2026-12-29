/**
 * Exporting or saving a lab reads each machine once and hands the packing of its large contents to processes of the browser
 * that work while the page reads the next machine.
 *
 * Measured on tutoriels/securiser-windows-server-de-zero-a-heros/labs/34-fin-de-la-partie-8.json, production build in
 * Chromium: the file came 2.2 to 2.5 s after the click with the page frozen all along, and comes after 1.0 to 1.2 s with the
 * page busy 0.6 s and a notice drawn in the next frame. Half of the time went to the compression, the rest to six walks of
 * each disk, to the runs of zeros of the journals and to the factors of RSA keys the file already carried.
 *
 * Discrimination (sources of the parent commit): the 8 cases fall. "walks each disk once" and "asks for no factor" measure
 * what the parent did too much; the six others name the way of writing the parent does not have, and compare its file with
 * the one exportTopology gives, which is the witness.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadAllDevicePlatforms } from '@/network/devices/platformLoaders';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';
import { compactBytes } from '@/network/core/nulRuns';
import { WindowsServer } from '@/network/devices/WindowsServer';
import type { Equipment } from '@/network/equipment/Equipment';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import * as rsa from '@/crypto/rsa';
import * as store from '@/store/topologySerializer';
import { inflatedText } from '@/store/packedJson';
import { restoreProductionDefaults } from '../../support/productionDefaults';

vi.mock('@/crypto/rsa', async (original) => {
  const real = await original<typeof rsa>();
  return { ...real, rsaFactors: vi.fn(real.rsaFactors) };
});

const { exportTopology, importTopology } = store;
type Topology = ReturnType<typeof exportTopology>;
type Written = Topology['devices'][number];

const MOMENT = { moment: 'timePasses' } as const;
const LOG = Array.from({ length: 4_000 }, (_, n) => `2026-12-22 18:46:39 DROP TCP 203.0.113.66 192.168.20.10 ${30_000 + n} 445\n`).join('');

const vfsOf = (device: Equipment): VirtualFileSystem => (device as unknown as { executor: { vfs: VirtualFileSystem } }).executor.vfs;

function lab(): Map<string, Equipment> {
  const linux = new LinuxServer('linux-server', 'SRV', 0, 0);
  vfsOf(linux).writeFile('/srv/firewall.log', LOG, 0, 0, 0o022);
  vfsOf(linux).writeFile('/srv/holes.bin', `${LOG}${'\0'.repeat(9_000)}end`, 0, 0, 0o022);
  vfsOf(linux).writeFile('/srv/note.txt', 'une note courte, é\n', 0, 0, 0o022);
  vfsOf(linux).writeFileBytes('/srv/image.bin', compactBytes(new Uint8Array(300_000).map((_, at) => (at % 7 === 0 ? 0 : 65 + (at % 26)))), 0, 0, 0o022);
  const windows = new WindowsServer('WIN');
  windows.getFileSystem().createFile('C:\\firewall.log', LOG);
  windows.getRdpTlsCertificate();
  return new Map<string, Equipment>([linux, windows].map((device) => [device.getId(), device]));
}

function unpacked(topology: Topology): unknown {
  const text = (packed: string | undefined): string | undefined => (packed === undefined ? undefined : inflatedText(packed));
  const machine = ({ files = [], inodes, logs, ...rest }: Written): unknown => ({
    ...rest,
    inodes: text(inodes),
    logs: text(logs),
    files: files.map((file) => ({ ...file, content: file.encoding?.startsWith('deflate') ? inflatedText(file.content) : file.content })),
  });
  return { ...topology, exportedAt: undefined, devices: topology.devices.map(machine) };
}

const aside = (devices: Map<string, Equipment>): Promise<Topology> => store.exportTopologyAside('lab', devices, [], MOMENT);

interface Helper { asked: string[]; closed: boolean }

function browserWith(answer: (wanted: { form: string; content: string }, port: MessagePort, helper: { onerror: (() => void) | null }) => void): Helper[] {
  const started: Helper[] = [];
  vi.stubGlobal('Worker', class {
    onerror: (() => void) | null = null;
    private readonly helper: Helper = { asked: [], closed: false };
    constructor() { started.push(this.helper); }
    postMessage(wanted: { form: string; content: string }, [port]: MessagePort[]): void {
      this.helper.asked.push(wanted.form);
      answer(structuredClone(wanted), port, this);
    }
    terminate(): void { this.helper.closed = true; }
  });
  return started;
}

describe('a lab written aside', () => {
  beforeEach(async () => {
    restoreProductionDefaults();
    __setDefaultScheduler(new VirtualTimeScheduler());
    await loadAllDevicePlatforms();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('walks each disk once, the one of the machine and the one it is compared with', () => {
    const devices = lab();
    const walks = vi.spyOn(VirtualFileSystem.prototype, 'walkFind');
    exportTopology('lab', devices, [], MOMENT);
    expect(walks.mock.calls.filter(([start]) => start === '/')).toHaveLength(2);
  });

  it('asks for no factor of a key the file already carried', async () => {
    const written = JSON.parse(JSON.stringify(exportTopology('lab', lab(), [], MOMENT))) as Topology;
    const again = (await importTopology(structuredClone(written))).deviceInstances;
    vi.mocked(rsa.rsaFactors).mockClear();
    const windows = exportTopology('lab', again, [], MOMENT).devices.find(({ name }) => name === 'WIN')!;
    expect(windows.windowsCertificates?.rdpIdentity).toEqual(written.devices.find(({ name }) => name === 'WIN')!.windowsCertificates!.rdpIdentity);
    expect(rsa.rsaFactors).not.toHaveBeenCalled();
  });

  it('gives the file exportTopology gives, in a browser without helpers', async () => {
    const devices = lab();
    expect(unpacked(await aside(devices))).toEqual(unpacked(exportTopology('lab', devices, [], MOMENT)));
  });

  it('gives the same file through its helpers, which are asked for the large contents only and closed', async () => {
    const { streamedContent } = await import('@/store/streamed');
    const devices = lab();
    const helpers = browserWith((wanted, port) => { void streamedContent(wanted as never).then((saved) => port.postMessage(saved)); });
    const written = await aside(devices);
    expect(unpacked(written)).toEqual(unpacked(exportTopology('lab', devices, [], MOMENT)));
    expect(new Set(helpers.flatMap(({ asked }) => asked))).toEqual(new Set(['text', 'nul-runs', 'bytes', 'json']));
    expect(helpers.every(({ closed }) => closed)).toBe(true);
    const encodings = written.devices.find(({ name }) => name === 'SRV')!.files!.filter(({ path }) => path.startsWith('/srv/')).map(({ path, encoding }) => [path, encoding]);
    expect(encodings).toEqual([['/srv/firewall.log', 'deflate'], ['/srv/holes.bin', 'deflated-nul-runs'], ['/srv/note.txt', undefined], ['/srv/image.bin', 'deflated-nul-runs']]);
  });

  it.each([
    ['answers that it cannot', (_wanted: unknown, port: MessagePort) => port.postMessage(null)],
    ['breaks at the second content', (wanted: { content: string }, port: MessagePort, helper: { onerror: (() => void) | null }) => {
      if (wanted.content === '') port.postMessage({ content: '' });
      else helper.onerror?.();
    }],
  ])('gives the same file when a helper %s', async (_case, answer) => {
    const devices = lab();
    const helpers = browserWith(answer);
    expect(unpacked(await aside(devices))).toEqual(unpacked(exportTopology('lab', devices, [], MOMENT)));
    expect(helpers.length).toBeGreaterThan(0);
  });

  it('closes its helpers when a machine cannot be read', async () => {
    const devices = lab();
    const helpers = browserWith((_wanted, port) => port.postMessage({ content: '' }));
    vi.spyOn([...devices.values()][1], 'getPosition').mockImplementation(() => { throw new Error('unreadable'); });
    await expect(aside(devices)).rejects.toThrow('unreadable');
    expect(helpers.length).toBeGreaterThan(0);
    expect(helpers.every(({ closed }) => closed)).toBe(true);
  });

  it('gives the same file when the browser refuses to start a helper', async () => {
    const devices = lab();
    vi.stubGlobal('Worker', class { constructor() { throw new Error('refused'); } });
    expect(unpacked(await aside(devices))).toEqual(unpacked(exportTopology('lab', devices, [], MOMENT)));
  });
});
