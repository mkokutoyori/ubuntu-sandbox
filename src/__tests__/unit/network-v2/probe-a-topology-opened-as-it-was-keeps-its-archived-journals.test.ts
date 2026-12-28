/*
 * Probe — a topology opened at the very moment it was saved goes on with all its journals and the same boot, and holds the journals compact.
 *
 * Measured on 6eeddfc29 with the closing lab of part 4 of the Syslog book: SRV-WEB had rotated its journal, `ls` showed the archive and the live file, and
 * journald knew the live file only. `journalctl` began after the rotation (373 entries out of reach), `--disk-usage` answered 8.0M for 16.0M, the sequence
 * numbers started again below the ones already given, and the archive stayed in memory as 8 MB of zeros. /var/log/lastlog, 292 bytes for each uid, was a
 * text of 292 000 characters after the first login. The machine also counted its uptime from the opening while the journal went on with the boot that was
 * saved: `uptime -s` and `who -b` contradicted `last` and `--list-boots`, the monotonic time of the entries went backwards (`--verify` answered "Entry
 * timestamp out of synchronization"), the timers of the boot ran a second time, and a second reboot could take the identifier of the first.
 *
 * On 6eeddfc29 nine cases of twelve fall. Three pass on both sides: the lab itself, the reading of lastlog through a save, and the filters of journalctl,
 * which now read the entries out of the file image when they are asked for instead of holding a decoded copy of each one from the opening on.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { __setDefaultScheduler, VirtualTimeScheduler } from '@/events/Scheduler';
import '@/network/devices/platforms/linuxPlatform';
import { createDevice } from '@/network/devices/deviceFactoryCore';
import { bytesHeldBy } from '@/network/core/DeferredContent';
import type { LinuxServer } from '@/network/devices/LinuxServer';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';
import { exportTopology, importTopology, type TopologyExport } from '@/store/topologySerializer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const JOURNALS = '/var/log/journal/*/*.journal';
const LASTLOG_RECORD = 292;

const typed = async (device: LinuxServer, line: string): Promise<string> => String(await device.executeCommand(line)).trimEnd();

const vfsOf = (device: LinuxServer): VirtualFileSystem => (device as unknown as { executor: { vfs: VirtualFileSystem } }).executor.vfs;

const seqnumOfLast = async (device: LinuxServer): Promise<number> =>
  parseInt(/__CURSOR=s=[0-9a-f]+;i=([0-9a-f]+);/.exec(await typed(device, 'sudo journalctl -n 1 -o export'))?.[1] ?? '', 16);

async function openedAsItWas(device: LinuxServer): Promise<LinuxServer> {
  const topology = JSON.parse(JSON.stringify(exportTopology('journals', new Map([[device.getId(), device]]), [], { moment: 'frozen' }))) as TopologyExport;
  const { deviceInstances, warnings } = await importTopology(topology);
  expect(warnings).toEqual([]);
  return [...deviceInstances.values()][0] as LinuxServer;
}

describe('a topology opened at the moment it was saved keeps its archived journals', () => {
  let server: LinuxServer;
  let reopened: LinuxServer;

  beforeEach(async () => {
    restoreProductionDefaults();
    server = createDevice('linux-server', 0, 0, 'SRV') as LinuxServer;
    for (let index = 0; index < 20; index++) await typed(server, `logger -t livraison "avant ${index}"`);
    await typed(server, 'sudo journalctl --rotate');
    await typed(server, 'logger -t livraison "apres la rotation"');
    reopened = await openedAsItWas(server);
  });

  it('the lab is sound: the entries and the archive are on the disk that was saved', async () => {
    expect(await typed(server, 'sudo journalctl -t livraison | grep -c avant')).toBe('20');
    expect(await typed(server, `ls ${JOURNALS} | wc -l`)).toBe('2');
    expect(await typed(reopened, `ls ${JOURNALS} | wc -l`)).toBe('2');
  });

  it('reads the entries of the archived file', async () => {
    expect(await typed(reopened, 'sudo journalctl -t livraison -o cat')).toBe(await typed(server, 'sudo journalctl -t livraison -o cat'));
  });

  it('counts the room of both files', async () => {
    const usage = await typed(server, 'sudo journalctl --disk-usage');
    expect(usage).toContain('16.0M');
    expect(await typed(reopened, 'sudo journalctl --disk-usage')).toBe(usage);
  });

  it('starts the boot where it started', async () => {
    const first = (boots: string): string => boots.split('—')[0];
    const boots = await typed(server, 'sudo journalctl --list-boots');
    expect(boots).toMatch(/^\s*0 [0-9a-f]{32} /);
    expect(first(await typed(reopened, 'sudo journalctl --list-boots'))).toBe(first(boots));
  });

  it('gives the next message the next sequence number', async () => {
    const last = await seqnumOfLast(server);
    expect(last).toBeGreaterThan(0);
    await typed(reopened, 'logger -t livraison "un de plus"');
    expect(await seqnumOfLast(reopened)).toBeGreaterThan(last);
  });

  it('verifies both files after a message written since the opening', async () => {
    await typed(reopened, 'logger -t livraison "un de plus"');
    const verdict = await typed(reopened, 'sudo journalctl --verify 2>&1');
    expect(verdict.match(/^PASS/gm)).toHaveLength(2);
    expect(verdict).not.toContain('FAIL');
    expect(await typed(reopened, 'sudo journalctl -t livraison | wc -l')).toBe('22');
  });

  it('answers the filters of journalctl from the image of the file', async () => {
    const counted = (filter: string): Promise<string> => typed(server, `sudo journalctl ${filter} -o cat | wc -l`);
    expect(await counted('_COMM=logger SYSLOG_IDENTIFIER=livraison + SYSLOG_IDENTIFIER=absent')).toBe('21');
    expect(await counted('-t livraison -p notice')).toBe('21');
    expect(await typed(server, 'sudo journalctl -t livraison -p err')).toBe('-- No entries --');
    expect(await typed(server, 'sudo journalctl -F SYSLOG_IDENTIFIER | grep -c livraison')).toBe('1');
  });

  it('holds lastlog without its zeros', async () => {
    const { lastlog } = (server as unknown as { executor: { lastlog: { record(user: string, host: string, tty: string): void } } }).executor;
    lastlog.record('bob', '10.0.0.7', 'pts/0');
    const inode = vfsOf(server).resolveInode('/var/log/lastlog')!;
    expect(inode.size).toBe(1002 * LASTLOG_RECORD);
    expect(bytesHeldBy(inode)?.length).toBe(1002 * LASTLOG_RECORD);
  });

  it('reads the last login again after a save', async () => {
    const { lastlog } = (server as unknown as { executor: { lastlog: { record(user: string, host: string, tty: string): void } } }).executor;
    lastlog.record('bob', '10.0.0.7', 'pts/0');
    const answer = await typed(server, 'lastlog -u bob');
    expect(answer).toContain('10.0.0.7');
    expect(await typed(await openedAsItWas(server), 'lastlog -u bob')).toBe(answer);
  });
});

describe('a topology opened at the moment it was saved goes on with the same boot', () => {
  let time: VirtualTimeScheduler;
  let server: LinuxServer;

  beforeEach(() => {
    restoreProductionDefaults();
    time = new VirtualTimeScheduler();
    __setDefaultScheduler(time);
    server = createDevice('linux-server', 0, 0, 'SRV') as LinuxServer;
    time.advance(2 * 3_600_000);
  });

  it('has been up since then, for uptime, who, last, ps, systemd and the journal alike', async () => {
    const asked = [
      'uptime -s', 'who -b', 'last | head -3', 'ps -o etimes= -p 1 | xargs test 7100 -lt && echo "deux heures"', 'dmesg -T | tail -1',
      'systemctl show rsyslog -p ActiveEnterTimestamp,ExecMainStartTimestamp,ConditionTimestamp', 'cat /proc/sys/kernel/random/boot_id',
    ];
    const reopened = await openedAsItWas(server);
    for (const line of asked) expect(await typed(reopened, line), line).toBe(await typed(server, line));
    expect(await typed(reopened, 'sudo journalctl --verify 2>&1')).toMatch(/^PASS: [^\n]*$/);
  });

  it('does not run again the timers that had elapsed since the boot', async () => {
    const reopened = await openedAsItWas(server);
    const downloads = 'sudo journalctl -u update-notifier-download | grep -c Starting';
    expect(await typed(server, downloads)).toBe('1');
    expect(await typed(reopened, 'systemctl list-timers')).not.toMatch(/ago +(n\/a|\w{3} \d{4}-\d\d-\d\d [\d:]+ UTC) .* ago/);
    time.advance(3_600_000);
    expect(await typed(reopened, downloads)).toBe('1');
  });

  it('keeps apart the boots of a machine that had started again before the save, and the one that follows', async () => {
    await typed(server, 'sudo reboot');
    time.advance(600_000);
    const boots = async (device: LinuxServer): Promise<string[]> => (await typed(device, 'sudo journalctl --list-boots')).split('\n').map((line) => line.trim().split(' ')[1]);
    const before = await boots(server);
    expect(new Set(before).size).toBe(2);
    const reopened = await openedAsItWas(server);
    expect(await boots(reopened)).toEqual(before);
    await typed(reopened, 'sudo reboot');
    time.advance(600_000);
    expect(new Set(await boots(reopened)).size).toBe(3);
  });
});
