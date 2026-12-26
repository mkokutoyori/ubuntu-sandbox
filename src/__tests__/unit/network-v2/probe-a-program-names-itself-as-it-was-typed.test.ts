/**
 * Measured on Ubuntu 24.04 (coreutils 9.4, grep, findutils, diffutils, tar, procps), LC_ALL=C.UTF-8: fixtures/programs-named-as-typed.txt holds each command and its real answer.
 * A GNU program names itself by the word that started it: `/bin/cat /nope` complains as `/bin/cat:`, its help hint quotes that same word, and so it goes under env, timeout, xargs and find -exec.
 * Also measured there: the quotes of chown, chgrp, split, sync, mktemp and nohup, the operands refused by who, the options of the pwd program, the usage of free,
 * the two missing files of diff, and the errors of the program xargs runs, which were lost.
 *
 * Discriminated in a worktree at the previous commit: 96 of 117 cases fail before. Those that pass either way are the WITNESS commands typed by their bare name whose text was already right,
 * and the programs that always print their base name (awk, gunzip, zcat, more, less, curl, pgrep).
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';

const CAPTURE = readFileSync(join(__dirname, 'fixtures', 'programs-named-as-typed.txt'), 'utf8');
const measured = CAPTURE.trimEnd().split(/^\$ /m).slice(1).map((block): [string, string] => {
  const [command, ...answer] = block.trimEnd().split('\n');
  return [command, answer.join('\n')];
});

describe('a program names itself as it was typed', () => {
  it.each(measured)('%s', async (command, answer) => {
    const server = new LinuxServer('linux-server', 'S', 0, 0);
    expect(String(await server.executeCommand(`su - root -c '${command} < /dev/null'`)).trimEnd()).toBe(answer);
  });
});
