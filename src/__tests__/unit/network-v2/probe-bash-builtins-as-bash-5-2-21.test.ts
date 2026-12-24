/**
 * 508 lines typed in a real bash 5.2.21 (Ubuntu 24.04, unprivileged user, empty
 * environment, `/bin/bash -c`), recorded in bash-5.2.21-builtins-corpus.json and
 * replayed here. The sources read are builtins/*.def, builtins/getopt.c,
 * builtins/common.c, hashlib.c, assoc.c and pcomplete.c of the same version.
 *
 * Discrimination: on the parent commit 257 of the 508 answers differ, so 58 of the
 * 66 cases (one per first word) fall. The 8 that pass either way (exec, false, fc,
 * history, logout, readarray, true, umask) are WITNESSES of
 * lines the shell already answered: they prove that the lab and the comparison are
 * sound. Left out of the recording because they measure the bench and not bash:
 * lines that print the container's descriptor limit, its HOME, or a race between
 * a finished child and the next command.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { LinuxPC } from '@/network/devices/LinuxPC';

type Recording = readonly [line: string, answer: string];

const recordings = JSON.parse(readFileSync(new URL('./bash-5.2.21-builtins-corpus.json', import.meta.url), 'utf8')) as readonly Recording[];
const byBuiltin = new Map<string, Recording[]>();
for (const recording of recordings) {
  const word = /^[a-z]+/.exec(recording[0])?.[0] ?? 'shell';
  byBuiltin.set(word, [...(byBuiltin.get(word) ?? []), recording]);
}

const comparable = (text: string): string => text
  .replace(/^\/bin\/bash: line/gm, 'bash: line').replace(/(?<=pid )\d+(?= is not)/g, 'PID').replace(/\n+$/, '');

describe('bash builtins answer as bash 5.2.21 does', () => {
  let pc: LinuxPC;

  beforeEach(async () => {
    pc = new LinuxPC('linux-pc', 'PC', 0, 0);
    await pc.executeCommand('mkdir -p /tmp/s');
  });

  const answer = async (line: string): Promise<string> => {
    await pc.executeCommand('rm -rf /tmp/w; mkdir -p /tmp/w/d; printf "a b\\nc\\n" > /tmp/w/f; echo x > /tmp/w/no; chmod 0 /tmp/w/no; chmod 777 /tmp/w; chmod 666 /tmp/w/f');
    const quoted = `${line}\necho "rc=$?"`.replace(/'/g, "'\\''");
    return comparable(await pc.executeCommand(`cd /tmp/w; env -i PATH=/usr/bin:/bin HOME=/root LANG=C.UTF-8 /bin/bash -c '${quoted}' < /dev/null; cd /`));
  };

  it.each([...byBuiltin.keys()])('%s', async (word) => {
    for (const [line, recorded] of byBuiltin.get(word)!) {
      const said = await answer(line);
      expect(`${line}\n${said}`).toBe(`${line}\n${comparable(recorded)}`);
    }
  }, 60_000);
});
