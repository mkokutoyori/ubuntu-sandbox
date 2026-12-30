/**
 * Why a path does not open: ENOTDIR (a component is a file, or a trailing slash after a file), ELOOP (a link to itself) and ENOENT, compared line by line with a real ubuntu:24.04.
 * Three corpora recorded by `scripts/oracle/record_linux_paths.py`: `user` (1541 lines: coreutils, findutils, tar, gzip, sed, awk, bash and dash, uid 1000), `tools` (779 lines: cp, mv, ln, openssl, ssh, rsync, systemd, procps, util-linux, e2fsprogs, nmap, nginx…, uid 1000) and `root` (54 lines: mount, umount, systemd-tmpfiles, systemd-sysctl, systemd-modules-load, sysctl, blkid, uid 0).
 * `tools` keeps the lines whose wording is the one of the versions the simulator announces (openssl 3.0.2, e2fsprogs 1.46.5, sudo 1.9.9, rsync 3.2.3) and whose program exists here; the others are not recorded. `mount` of util-linux 2.37.2 does not print the `dmesg(1)` hint of 2.39: that line is dropped before the comparison.
 * On the parent commit (1d2b4995b) 949 of 1526 `user` lines differ, 451 of 779 `tools` lines and 43 of 54 `root` lines; 15 recursive copies are not counted because two of them (`cp -r d dlink`, `cp -rL` through a link to the parent) never return there.
 * The slices pass or fall whole, so every slice falls there. Pass either way: the alignment of each capture with its corpus, and, line by line, the ENOENT answers, which are the witness that the lab is the same.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import type { LinuxMachine } from '@/network/devices/LinuxMachine';

const FIXTURES = 'src/__tests__/unit/network-v2/linux-fixtures/ubuntu-24.04-paths-';
const SETUP = "umask 022; rm -rf /tmp/pathlab; mkdir -p /tmp/pathlab; cd /tmp/pathlab; mkdir d e; printf 'alpha\\nbeta\\ngamma\\n' > a.txt; echo hi > b.txt; touch -r a.txt b.txt; : > empty; ln -s /tmp/pathlab/a.txt link; ln -s loop loop; ln -s nowhere dangling; ln -s target dang; ln -s nodir/x dangdir; mkdir d/s; ln -s d/s dlink; echo in-d > d/a.txt";
const COMMANDS_PER_MACHINE = 60;
const HUNG = '<timeout>';

interface Entry { readonly index: number; readonly command: string; readonly output: string }

const captured = (name: string): Entry[] => JSON.parse(readFileSync(`${FIXTURES}${name}-capture.json`, 'utf8')).entries;

const comparable = (text: string): string => text
  .replace(/\r/g, '')
  .replace(/[A-Z][a-z]{2} +\d+ +\d\d:\d\d/g, '<date>')
  .replace(/\bubuntu\b/g, 'user')
  .replace(/^(bash|sh): (line )?\d+: /gm, '$1: ')
  .replace(/^ +dmesg\(1\) may have more information after failed mount system call\.\n/gm, '')
  .trimEnd();

const machineOf: Readonly<Record<string, () => LinuxMachine>> = {
  user: () => new LinuxPC('linux-pc', 'PC1', 0, 0),
  tools: () => new LinuxPC('linux-pc', 'PC1', 0, 0),
  root: () => new LinuxServer('linux-server', 'SRV1', 0, 0),
};

async function differences(name: string, entries: readonly Entry[]): Promise<string[]> {
  const machine = machineOf[name]();
  const found: string[] = [];
  for (const { command, output } of entries) {
    await machine.executeCommand(SETUP);
    const answer = await Promise.race([
      machine.executeCommand(`{ { ${command} ; } 2>&1; echo rc=$?; } | cat`),
      new Promise<string>((resolve) => setTimeout(() => resolve(HUNG), 5000)),
    ]);
    if (comparable(answer) !== comparable(output)) found.push(`${command}\n  real: ${comparable(output)}\n  here: ${comparable(answer)}`);
    if (answer === HUNG) break;
  }
  return found;
}

describe.each(['user', 'tools', 'root'])('why a path does not open, against ubuntu:24.04 (%s)', (name) => {
  const entries = captured(name);
  const slices = Array.from({ length: Math.ceil(entries.length / COMMANDS_PER_MACHINE) }, (_, at) => at);

  it('the capture lines up with the corpus', () => {
    const corpus = readFileSync(`${FIXTURES}${name}-corpus.txt`, 'utf8').trimEnd().split('\n');
    expect(entries.map(({ command }) => command)).toEqual(corpus);
  });

  it.each(slices)('commands of slice %i answer as the container does', async (at) => {
    expect(await differences(name, entries.slice(at * COMMANDS_PER_MACHINE, (at + 1) * COMMANDS_PER_MACHINE))).toEqual([]);
  }, 300000);
});
