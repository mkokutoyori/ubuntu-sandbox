/**
 * grep writes its matches on stdout and its complaints on stderr (GNU grep 3.x: suppressible_error() goes through error()).
 * Before the fix both travelled as one text once a file was refused, so `2>/dev/null` threw the matches away and a pipe counted the
 * complaints. The first three cases fall before the fix; the last one, a grep without any refusal, passes either way and is the
 * witness of the lab.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let host: LinuxServer;
const sh = (command: string): Promise<string> => host.executeCommand(command);

beforeEach(async () => {
  host = new LinuxServer('linux-server', 'srv', 0, 0);
  await sh('mkdir -p /srv/a');
  await sh('echo sapin > /srv/a/oui.txt');
});

describe('grep with a missing operand', () => {
  it('keeps its matches when the errors are thrown away', async () => {
    expect((await sh('grep -l sapin /srv/absent /srv/a/oui.txt 2>/dev/null')).trim()).toBe('/srv/a/oui.txt');
  });

  it('does not send its errors through a pipe', async () => {
    expect((await sh('grep -l sapin /srv/absent /srv/a/oui.txt 2>/dev/null | wc -l')).trim()).toBe('1');
  });

  it('writes the errors in the file that receives them', async () => {
    await sh('grep -l sapin /srv/absent /srv/a/oui.txt > /tmp/out 2> /tmp/err');
    expect((await sh('cat /tmp/out')).trim()).toBe('/srv/a/oui.txt');
    expect((await sh('cat /tmp/err')).trim()).toBe('grep: /srv/absent: No such file or directory');
  });

  it('answers the matches alone when nothing is refused', async () => {
    expect((await sh('grep -rl sapin /srv 2>/dev/null')).trim()).toBe('/srv/a/oui.txt');
  });
});
