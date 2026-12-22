/**
 * Probe - `COMMAND > file &` in a script or `bash -c` writes the file.
 *
 * Authority: bash 5.2.15 execute_cmd.c, execute_simple_command (the child is forked for an asynchronous command) then
 * execute_disk_command (do_redirections runs in that child, before execve): `&` changes neither the redirections nor the standard
 * input. sh_redir opens `>` once, so what the command writes to a descriptor follows what it already wrote there.
 *
 * redir.c do_redirections: `exec` applies its redirections to the shell at once; `n>&m` copies what m names at that moment.
 *
 * Measured before: the interpreter handed the background job its words without the redirections, so the file was created and left
 * empty; `2>err >out` lost err; `cat <file &` and `cat <<<word &` read nothing.
 * `exec > file` was written only when the script ended; `exec 3>&1 > file` sent descriptor 3 into the file; `exec 1>&3` was ignored;
 * `exec > /nope/x` ended the script.
 *
 * Discrimination (git stash of src outside this file): 20 of 28 cases fall. The ones that pass either way: the
 * WITNESS, a builtin and a group (the interpreter runs those itself), a file that cannot be opened for a background command, both files at
 * the prompt, the words of the process, `exec > file 2>&1` and `exec > >(command)` (non-regression).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
beforeEach(() => { server = new LinuxServer('linux-server', 'S', 0, 0); });

const inBash = async (script: string, then: string): Promise<string> => {
  await server.executeCommand(`cat > /tmp/s.sh <<'END'\n${script}\nEND`);
  return server.executeCommand(`bash /tmp/s.sh; ${then}`);
};

const DENIED = "ls: cannot access '/nope': No such file or directory";

describe('exec redirects the shell from that line on', () => {
  const both = 'cat /tmp/a';
  it.each([
    ['the file can be read at once', 'exec > /tmp/a; echo one; cat /tmp/a >&2', both, 'one\none'],
    ['one file after another', 'exec > /tmp/a; echo 1; exec > /tmp/b; echo 2', 'cat /tmp/a; echo -; cat /tmp/b', '1\n-\n2'],
    ['exec 3>&1 keeps the first output', 'exec 3>&1 > /tmp/a; echo in; echo out >&3', both, 'out\nin'],
    ['exec 1>&3 puts it back', 'exec 3>&1 > /tmp/a; echo in; exec 1>&3 3>&-; echo back', both, 'back\nin'],
    ['descriptor 3 from a substitution', 'exec 3>&1; x=$(echo a; echo b >&3); echo "x=$x"', 'true', 'b\nx=a'],
    ['descriptor 3 from a redirected function', 'exec 3>&2; f() { echo w >&3; }; f > /dev/null 2> /dev/null', 'true', 'w'],
    ['exec 1>&4 after exec 4> file', 'exec 4> /tmp/a; echo x >&4; exec 1>&4; echo y', both, 'x\ny'],
    ['a file that cannot be opened', 'exec > /nope/x; echo hi', 'true', '/tmp/s.sh: line 1: /nope/x: No such file or directory\nhi'],
    ['exec > file 2>&1 in order', 'exec > /tmp/a 2>&1; echo 1; ls /nope; echo 3', both, `1\n${DENIED}\n3`],
    ['exec > >(command)', 'exec > >(tr a-z A-Z); echo hi', 'true', 'HI'],
  ])('%s', async (_name, script, then, expected) => {
    expect(await inBash(script, then)).toBe(expected);
  });
});

describe('a background command keeps its redirections', () => {
  it('WITNESS: the same command in the foreground', async () => {
    expect(await inBash('printenv HOME > /tmp/a', 'cat /tmp/a')).toBe('/root');
  });

  it.each([
    ['> file', 'printenv HOME > /tmp/a & wait', 'cat /tmp/a', '/root'],
    ['>> file', 'echo first > /tmp/a; printenv HOME >> /tmp/a & wait', 'cat /tmp/a', 'first\n/root'],
    ['> file 2>&1', 'ls /nope > /tmp/a 2>&1 & wait', 'cat /tmp/a', DENIED],
    ['&> file whose name has a space', 'ls /nope &> "/tmp/a b" & wait', 'cat "/tmp/a b"', DENIED],
    ['2> one > other', 'ls /nope /etc/hostname 2> /tmp/e > /tmp/a & wait', 'cat /tmp/e /tmp/a', `${DENIED}\n/etc/hostname`],
    ['> one 2> other', 'ls /nope /etc/hostname > /tmp/a 2> /tmp/e & wait', 'cat /tmp/e /tmp/a', `${DENIED}\n/etc/hostname`],
    ['quoted words', '/bin/echo "a  b" \'$x\' > /tmp/a & wait', 'cat /tmp/a', 'a  b $x'],
    ['a relative file after cd', 'cd /tmp; printenv HOME > a & wait', 'cat /tmp/a', '/root'],
    ['< file', 'cat < /etc/hostname > /tmp/a & wait', 'cat /tmp/a', 'S'],
    ['<<< word', 'cat <<< word > /tmp/a & wait', 'cat /tmp/a', 'word'],
    ['a shell whose own output was redirected', 'exec > /tmp/a; printenv HOME & wait', 'cat /tmp/a', '/root'],
    ['a builtin', 'echo hi > /tmp/a & wait', 'cat /tmp/a', 'hi'],
    ['a group', '{ printenv HOME; } > /tmp/a & wait', 'cat /tmp/a', '/root'],
  ])('%s', async (_name, script, then, expected) => {
    expect(await inBash(script, then)).toBe(expected);
  });

  it('bash -c, without wait', async () => {
    expect(await server.executeCommand("bash -c 'printenv HOME > /tmp/a &'; cat /tmp/a")).toBe('/root');
  });

  it('at the prompt, both files', async () => {
    await server.executeCommand('ls /nope /etc/hostname > /tmp/a 2> /tmp/e &');
    expect((await server.executeCommand('cat /tmp/e /tmp/a')).split('\n').slice(0, 2)).toEqual([DENIED, '/etc/hostname']);
  });

  it('the redirections are not words of the process', async () => {
    expect(await server.executeCommand("bash -c 'sleep 77 > /tmp/a 2>&1 & ps -o args= -p $!'")).toBe('sleep 77');
  });

  it('a file that cannot be opened refuses the command', async () => {
    expect(await inBash('printenv HOME > /nope/a & wait', 'true')).toContain('/nope/a: No such file or directory');
  });
});
