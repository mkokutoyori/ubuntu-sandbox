/**
 * Probe: what is the same on every machine is held once, and stays each
 * machine's own when it is changed.
 *
 * Measured in Node before and after (five machines, garbage collected):
 *  - Cisco router   3 354 -> 2 538 KB. The index the command tree was pruned
 *    with stayed captured by a closure, and every word that ends a command
 *    had a table of following words, an empty one.
 *  - Huawei router  1 465 -> 996 KB, the same empty tables.
 *  - Linux PC       3 367 -> 2 715 KB, Linux server 3 363 -> 2 650 KB. Each
 *    file had three numbers for its dates, each process sixteen objects for
 *    its limits, each unit its parsed settings beside its text, each rsyslog
 *    its scanner rules, directives and standard templates, and each machine
 *    its list of the files its packages ship. After a restart of rsyslog, a
 *    cancelled timer held the engine that had been stopped.
 *  - Package lists of a second server 756 -> 242 KB.
 *  - A 12 MB journal took 24 MB from the first line written after it was
 *    opened: its buffer doubled. It now grows by an eighth.
 *  - A key written in hexadecimal was a chain of one string per byte.
 * In the browser (heap per machine): Linux PC 2 183 -> 1 753 KB, Linux server
 * 2 118 -> 1 650 KB, Cisco router 1 041 -> 565 KB, Cisco switch 470 -> 268 KB,
 * Huawei router 770 -> 544 KB.
 *
 * Discrimination (this file run on the parent tree): 8 of 17 cases fall, the
 * eight of "what every machine of a kind has is held once".
 * The nine of "what is shared stays right" pass either way: they are the
 * NON-REGRESSION, each one changes on a machine something that is now shared
 * (a date, a limit, a drop-in, a template, a shipped file, a package, a
 * hostname) and reads it back on that machine AND on its twin.
 */
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { beforeEach, describe, expect, it } from 'vitest';
import '@/network/devices/platforms/linuxPlatform';
import '@/network/devices/platforms/ciscoPlatform';
import '@/network/devices/platforms/huaweiPlatform';
import { bytesToBase64, bytesToHex, hexToBytes } from '@/crypto/encoding';
import { createDevice } from '@/network/devices/deviceFactoryCore';
import type { Equipment } from '@/network/equipment/Equipment';
import { ClockTimers } from '@/network/devices/linux/syslog/ClockTimers';
import { VirtualTimeScheduler } from '@/events/Scheduler';
import { GappedBytes } from '@/network/devices/linux/journal/format/GappedBytes';
import { CommandTrie } from '@/network/devices/shells/CommandTrie';
import { restoreProductionDefaults } from '../../support/productionDefaults';

setFlagsFromString('--expose-gc');
const collectGarbage = runInNewContext('gc') as () => void;

const KB = 1_024;
type DeviceName = Parameters<typeof createDevice>[0];

const settled = async (): Promise<number> => {
  for (let round = 0; round < 2; round++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    collectGarbage();
  }
  return process.memoryUsage().heapUsed;
};

const heldBy = async <T>(make: () => T | Promise<T>): Promise<{ readonly bytes: number; readonly value: T }> => {
  const before = await settled();
  const value = await make();
  return { bytes: await settled() - before, value };
};

const buffersHeld = async (): Promise<number> => {
  await settled();
  return process.memoryUsage().arrayBuffers;
};

const typed = async (device: Equipment, line: string): Promise<string> =>
  String(await (device as unknown as { executeCommand(line: string): Promise<string> }).executeCommand(line)).trimEnd();

const machines = (type: DeviceName, count: number): Equipment[] =>
  Array.from({ length: count }, (_, index) => createDevice(type, 0, 0, `M${index}`));

const eachWeighs = async (type: DeviceName): Promise<number> => {
  machines(type, 2);
  const { bytes, value } = await heldBy(() => machines(type, 5));
  return bytes / value.length / KB;
};

beforeEach(() => restoreProductionDefaults());

describe('what every machine of a kind has is held once', () => {
  it('weighs a Cisco router without the index its command tree was built from', async () => {
    expect(await eachWeighs('router-cisco')).toBeLessThan(2_900);
  });

  it('weighs a Huawei router without a table for each word that is the last of its command', async () => {
    expect(await eachWeighs('router-huawei')).toBeLessThan(1_200);
  });

  it('weighs a Linux PC without its own copy of dates, limits, rules and shipped files', async () => {
    expect(await eachWeighs('linux-pc')).toBeLessThan(3_000);
  });

  it('weighs a Linux server the same way', async () => {
    expect(await eachWeighs('linux-server')).toBeLessThan(3_000);
  });

  it('holds a large journal in about the room it takes', async () => {
    const megabytes = 12;
    const before = await buffersHeld();
    const journal = new GappedBytes(64 * KB);
    journal.load(new Uint8Array(megabytes * KB * KB).fill(7));
    journal.ensure(megabytes * KB * KB + KB);
    journal.setU32(megabytes * KB * KB + 512, 0xfeedbeef);
    expect((await buffersHeld() - before) / KB / KB).toBeLessThan(megabytes * 1.25);
    expect([journal.u8(5), journal.u8(megabytes * KB * KB - 1), journal.u32(megabytes * KB * KB + 512)]).toEqual([7, 7, 0xfeedbeef]);
  });

  it('lets go of what a cancelled timer was to work on', async () => {
    const timers = new ClockTimers(() => 0, () => new VirtualTimeScheduler());
    const waiting = (cancelled: boolean): WeakRef<{ runs: number }> => {
      const engine = { runs: 0 };
      const cancel = timers.schedule(() => { engine.runs++; }, 3_600_000);
      if (cancelled) cancel();
      return new WeakRef(engine);
    };
    const [stopped, running] = [waiting(true), waiting(false)];
    await settled();
    expect([stopped.deref(), running.deref()]).toEqual([undefined, { runs: 0 }]);
  });

  it('holds once the lists of files of the packages', async () => {
    const [first, second] = machines('linux-server', 2);
    const listed = await typed(first, 'dpkg -L coreutils');
    const { bytes, value } = await heldBy(() => typed(second, 'dpkg -L coreutils'));
    expect(value).toBe(listed);
    expect(value).toContain('/usr/bin');
    expect(bytes / KB).toBeLessThan(450);
  });

  it('writes a key in one piece', async () => {
    const key = Uint8Array.from({ length: 512 }, (_, index) => (index * 37) & 0xff);
    for (const write of [bytesToHex, bytesToBase64]) {
      const { bytes, value } = await heldBy(() => Array.from({ length: 200 }, () => write(key)));
      expect(new Set(value).size).toBe(1);
      expect(bytes).toBeLessThan(200 * value[0].length * 2);
    }
  });
});

describe('what is shared stays right', () => {
  it('writes the bytes as Node does, whatever their number', () => {
    for (const length of [0, 1, 2, 3, 31, 32, 2_047, 2_048, 2_049, 3_071, 3_072, 3_073, 10_000]) {
      const bytes = Uint8Array.from({ length }, (_, index) => (index * 151 + length) & 0xff);
      expect(bytesToHex(bytes)).toBe(Buffer.from(bytes).toString('hex'));
      expect(bytesToBase64(bytes)).toBe(Buffer.from(bytes).toString('base64'));
      expect(hexToBytes(bytesToHex(bytes))).toEqual(bytes);
    }
  });

  it('gives a word only the words declared after it', () => {
    const trie = new CommandTrie();
    trie.register('clock', 'Clock', () => 'clock');
    trie.register('clear', 'Clear', () => 'clear');
    trie.register('clock set', 'Set the clock', () => 'set');
    const words = trie.enumerateCommandPaths();
    expect(words).toContain('clock set');
    expect(words).not.toContain('clear set');
    expect(trie.match('clear').status).toBe('ok');
  });

  it('keeps to a machine what is installed on it', async () => {
    const [first, second] = machines('linux-server', 2);
    for (const server of [first, second]) await typed(server, 'dpkg -l');
    await typed(first, 'sudo apt-get install -y tcpreplay');
    expect(await typed(first, 'dpkg -s tcpreplay | grep Status')).toBe('Status: install ok installed');
    expect(await typed(second, 'dpkg -s tcpreplay 2>&1')).toContain("package 'tcpreplay' is not installed");
    expect(await typed(first, 'ls /var/lib/dpkg/info/tcpreplay.list')).toBe('/var/lib/dpkg/info/tcpreplay.list');
    expect(await typed(second, 'ls /var/lib/dpkg/info/tcpreplay.list 2>&1')).toContain('No such file');
  });

  it('answers the same on both routers after one of them was configured', async () => {
    const [first, second] = machines('router-cisco', 2);
    for (const line of ['enable', 'configure terminal', 'hostname PARIS', 'end']) await typed(first, line);
    await typed(second, 'enable');
    expect(await typed(first, 'show run | include hostname')).toBe('hostname PARIS');
    expect(await typed(second, 'show run | include hostname')).toBe('hostname M1');
    expect(await typed(second, 'show ip rout')).toContain('Codes:');
    expect(await typed(second, 'no ip rout')).toContain('% Invalid input');
  });

  it('dates a file without dating the ones made at the same instant', async () => {
    const [first, second] = machines('linux-pc', 2);
    const dates = 'stat -c "%X %Y" /etc/hostname /etc/issue';
    const made = await typed(second, dates);
    await typed(first, 'sudo touch -d "2020-01-02 03:04:05 UTC" /etc/hostname');
    await typed(first, 'sudo touch -a -d "2021-01-02 03:04:05 UTC" /etc/hostname');
    const [hostname, issue] = (await typed(first, dates)).split('\n');
    expect(hostname).toBe('1609556645 1577934245');
    expect(issue).toBe(made.split('\n')[1]);
    expect(await typed(second, dates)).toBe(made);
  });

  it('keeps to a shell the limit typed in it', async () => {
    const [first, second] = machines('linux-pc', 2);
    const limit = 'cat /proc/1/limits | grep "open files"';
    const init = await typed(first, limit);
    expect(await typed(first, 'ulimit -n 256; ulimit -n')).toBe('256');
    expect(await typed(first, limit)).toBe(init);
    expect(await typed(second, 'ulimit -n')).toBe('1024');
  });

  it('reads the settings of a unit from its files, a drop-in included', async () => {
    const [first, second] = machines('linux-server', 2);
    await typed(first, 'sudo mkdir -p /etc/systemd/system/cron.service.d');
    await typed(first, "printf '[Service]\nNice=7\n' | sudo tee /etc/systemd/system/cron.service.d/nice.conf");
    await typed(first, 'sudo systemctl daemon-reload');
    expect(await typed(first, 'systemctl show -p Nice,Description cron')).toBe('Nice=7\nDescription=Regular background program processing daemon');
    expect(await typed(second, 'systemctl show -p Nice cron')).toBe('Nice=0');
  });

  it('gives a rsyslog the template written in its own configuration', async () => {
    const [first, second] = machines('linux-server', 2);
    await typed(first, `printf 'template(name="RSYSLOG_TraditionalFileFormat" type="string" string="mine %%msg%%\\n")\n' | sudo tee /etc/rsyslog.d/10-mine.conf`);
    for (const server of [first, second]) {
      await typed(server, 'sudo systemctl restart rsyslog');
      await typed(server, 'logger -t probe bonjour');
    }
    expect(await typed(first, 'tail -n 1 /var/log/syslog')).toBe('mine  bonjour');
    expect(await typed(second, 'tail -n 1 /var/log/syslog')).toMatch(/^\w{3} [ \d]\d \d\d:\d\d:\d\d M1 probe: bonjour$/);
  });

  it('tells a shipped file changed on one machine from the same file on another', async () => {
    const [first, second] = machines('linux-server', 2);
    await typed(first, 'echo changed | sudo tee /etc/issue');
    expect(await typed(first, 'dpkg --verify base-files')).toContain('/etc/issue');
    expect(await typed(second, 'dpkg --verify base-files')).not.toContain('/etc/issue');
  });
});
