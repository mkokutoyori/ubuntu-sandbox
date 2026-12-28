/*
 * Probe — what a machine holds for shells that ended, for files that have no children, and for texts it already has.
 *
 * Measured on 6eeddfc29 (production bundle in node, 150 runs of each command): `bash -c true` left 51 KB behind, `sh -c` 47, `nc -z` 21, `curl` 16, a
 * background `sleep` 16. The signal table kept the disposition of every shell that had ended, and through it the whole interpreter, and three memories of
 * paths kept the 35 paths of /proc/<pid> of every process that had lived, until 20 000 of them threw away the lasting paths too. After the change: 5, 4,
 * 6, 2 and 3 KB. Each of the 5 000 files of a Linux machine also owned an empty table of children (383 KB), and the reopened event logs of a Windows
 * machine a copy of each repeated text (1.3 MB).
 *
 * On 6eeddfc29 five cases of seven fall: the shells that ended, the signal left to a dead shell, the shared table of children, and two that need a module or
 * a function that did not exist (the paths, the shared texts). Two pass on both sides, the witnesses: a shell that lives still receives its trap, and AppArmor
 * still says that a reloaded profile is the current one, although its fingerprint is only computed when two profiles are compared.
 */
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { beforeEach, describe, expect, it } from 'vitest';
import '@/network/devices/platforms/linuxPlatform';
import { createDevice } from '@/network/devices/deviceFactoryCore';
import type { LinuxServer } from '@/network/devices/LinuxServer';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';
import * as packed from '@/store/packedJson';
import { restoreProductionDefaults } from '../../support/productionDefaults';

interface Machine {
  readonly vfs: VirtualFileSystem;
  readonly shellSignals: { readonly dispositions: Map<number, unknown>; readonly pending: Map<number, unknown>; post(pid: number, name: string): boolean };
  readonly processMgr: { list(): { readonly pid: number }[] };
}

const machineOf = (device: LinuxServer): Machine => (device as unknown as { executor: Machine }).executor;

const typed = async (device: LinuxServer, line: string): Promise<string> => String(await device.executeCommand(line)).trimEnd();

setFlagsFromString('--expose-gc');
const collectGarbage = runInNewContext('gc') as () => void;

describe('what ended, or repeats, is not held', () => {
  let server: LinuxServer;

  beforeEach(() => {
    restoreProductionDefaults();
    server = createDevice('linux-server', 0, 0, 'SRV') as LinuxServer;
  });

  it('forgets the shells that ended', async () => {
    const { dispositions } = machineOf(server).shellSignals;
    await typed(server, 'bash -c true');
    const before = dispositions.size;
    for (let index = 0; index < 20; index++) await typed(server, `bash -c 'trap "echo ${index}" TERM; true'`);
    expect(dispositions.size).toBe(before);
  });

  it('leaves no signal behind for a process that takes the number of a dead shell', async () => {
    const { shellSignals } = machineOf(server);
    const pid = Number(await typed(server, `bash -c 'trap : USR1; kill -USR1 $$ & echo $$'`));
    expect(pid).toBeGreaterThan(1);
    expect(shellSignals.dispositions.has(pid)).toBe(false);
    expect(shellSignals.pending.has(pid)).toBe(false);
  });

  it('still delivers its trap to a shell that lives', async () => {
    expect(await typed(server, `bash -c 'trap "echo recu" USR1; kill -USR1 $$; echo suite'`)).toBe('recu\nsuite');
  });

  it('gives one empty table of children to all that is not a directory', async () => {
    const { vfs } = machineOf(server);
    const children = (path: string): Map<string, number> => vfs.resolveInode(path)!.children;
    expect(children('/etc/passwd')).toBe(children('/etc/hostname'));
    expect(children('/etc/passwd').size).toBe(0);
    expect(() => children('/etc/passwd').set('x', 1)).toThrow('only a directory holds entries');
    await typed(server, 'mkdir /tmp/a /tmp/b && touch /tmp/a/x');
    expect([children('/tmp/a').size, children('/tmp/b').size]).toEqual([3, 2]);
  });

  it('keeps the lasting paths whatever the number of processes that lived', async () => {
    const { PathMemory } = await import('@/network/devices/linux/PathMemory');
    let computed = 0;
    const memory = new PathMemory((path) => { computed++; return { path }; });
    const lasting = memory.of('/etc/passwd');
    for (let pid = 1; pid <= 30_000; pid++) memory.of(`/proc/${pid}/stat`);
    expect(memory.of('/etc/passwd')).toBe(lasting);
    expect(memory.of('/proc/30000/stat')).toBe(memory.of('/proc/30000/stat'));
    expect(computed).toBe(30_001);
  });

  it('holds a text repeated in a saved log once', () => {
    const text = 'The Windows Event Log service entered the running state. '.repeat(20);
    const written = JSON.stringify({ records: Array.from({ length: 5_000 }, (_, index) => ({ index, text, data: [text, null, true] })) });
    const held = (read: () => unknown): { readonly bytes: number; readonly value: unknown } => {
      collectGarbage();
      const before = process.memoryUsage().heapUsed;
      const value = read();
      collectGarbage();
      return { bytes: process.memoryUsage().heapUsed - before, value };
    };
    const shared = held(() => packed.withRepeatedTextsShared(JSON.parse(written) as object));
    expect(shared.value).toEqual(JSON.parse(written));
    expect(shared.bytes).toBeLessThan(5_000 * text.length);
  });

  it('says that a profile loaded again is the current one, and not when it changed', async () => {
    const run = (line: string): Promise<string> => typed(server, `sudo sh -c '${line}'`);
    const skipped = (): Promise<string> => run('journalctl | grep -v COMMAND | grep -c "same as current profile, skipping"');
    await run('echo "profile outil /usr/local/bin/outil { /etc/hosts r, }" > /etc/apparmor.d/outil; apparmor_parser -r /etc/apparmor.d/outil');
    const before = Number(await skipped());
    await run('echo >> /etc/apparmor.d/outil; apparmor_parser -r /etc/apparmor.d/outil');
    expect(Number(await skipped())).toBe(before + 1);
    await run('echo "profile outil /usr/local/bin/outil { /etc/hosts rw, }" > /etc/apparmor.d/outil; apparmor_parser -r /etc/apparmor.d/outil');
    expect(Number(await skipped())).toBe(before + 1);
  });
});
