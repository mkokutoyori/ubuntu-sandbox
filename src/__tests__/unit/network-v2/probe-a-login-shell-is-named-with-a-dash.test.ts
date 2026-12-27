/**
 * The name a shell answers to is argv[0]: `-bash` for a login shell, `bash` in a
 * terminal window, whatever `exec -a` says. Its diagnostics start with that name.
 *
 * Measured on bash 5.2.21 with `exec -a <name> bash [-i]` (error.c,
 * get_name_for_error; shell.c, set_shell_name; exec.def), su from util-linux
 * 2.37 (su-common.c, run_shell).
 *
 * Before the change 14 of the 16 cases fall. The two that pass either way are
 * the witnesses: `su` without a dash, and a script that names itself.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxPC } from '@/network/devices/LinuxPC';

let server: LinuxServer;
const run = (line: string): Promise<string> => server.executeCommand(line);

beforeEach(async () => {
  server = new LinuxServer('linux-server', 'SRV', 0, 0);
  server.powerOn();
  await run("useradd -m -s /bin/bash camille; echo 'camille:Camille2024' | chpasswd");
});

describe('the shell of the console of a server', () => {
  it('is a login shell, $0 is -bash', async () => {
    expect(await run('echo $0')).toBe('-bash');
  });

  it('signs a command it does not find', async () => {
    expect(await run('nosuch')).toBe('-bash: nosuch: command not found');
  });

  it('signs a builtin that fails, inside a function too', async () => {
    expect(await run('f(){ cd /nope; }; f')).toBe('-bash: cd: /nope: No such file or directory');
  });

  it('signs a refused redirection', async () => {
    expect(await run('echo hi > /nope/x')).toBe('-bash: /nope/x: No such file or directory');
  });

  it('says a syntax error on one line, without its number', async () => {
    expect(await run('echo )')).toBe("-bash: syntax error near unexpected token `)'");
    expect(await run("eval 'echo )'")).toBe("-bash: syntax error near unexpected token `)'");
  });

  it('gives main as the source of a typed function', async () => {
    expect(await run('g(){ echo "${BASH_SOURCE[0]}"; }; g')).toBe('main');
  });
});

describe('the window of a workstation', () => {
  it('is not a login shell, $0 is bash', async () => {
    const pc = new LinuxPC('linux-pc', 'PC', 0, 0);
    pc.powerOn();
    const session = pc.openShellSession({ onDesktop: true });
    const typed = (line: string): Promise<string> => pc.executeCommandInSession(line, session);
    expect(await typed('echo $0; ps -o args= -p $$')).toBe('bash\nbash');
    expect(await typed('nosuch')).toBe('bash: nosuch: command not found');
    expect(await typed('logout')).toBe("bash: logout: not login shell: use `exit'");
  });
});

describe('a shell opened by another program', () => {
  it('su - names it -bash', async () => {
    expect(await run("su - camille -c 'echo $0; nosuch'")).toBe('-bash\n-bash: line 1: nosuch: command not found');
  });

  it('WITNESS su without a dash names it bash', async () => {
    expect(await run("su camille -c 'echo $0; nosuch'")).toBe('bash\nbash: line 1: nosuch: command not found');
  });

  it('su - then the typed lines', async () => {
    await run('su - camille');
    expect(await run('echo $0; nosuch')).toBe('-bash\n-bash: nosuch: command not found');
  });

  it('sudo -s gives the path of the shell, and the messages its last component', async () => {
    await run('sudo -s');
    expect(await run('echo $0; nosuch')).toBe('/bin/bash\nbash: nosuch: command not found');
  });
});

describe('exec -a and exec -l', () => {
  it('-a names the image', async () => {
    expect(await run("bash -c \"exec -a foo bash -c 'echo \\$0; nosuch'\"")).toBe('foo\nfoo: line 1: nosuch: command not found');
  });

  it('-l puts a dash before the name, which makes a login shell', async () => {
    expect(await run("bash -c \"exec -l bash -c 'echo \\$0; shopt login_shell'\"")).toMatch(/^-bash\nlogin_shell\s+on$/);
  });

  it('-a names another program in its own messages', async () => {
    expect(await run("bash -c 'exec -a foo ls /nope'")).toBe("foo: cannot access '/nope': No such file or directory");
  });

  it('the process of a job has the given name and no exec word', async () => {
    await run('exec -a foo sleep 1000 &');
    expect(await run('ps -C sleep -o args=')).toBe('foo 1000');
  });

  it('WITNESS a script keeps its own name', async () => {
    await run("printf 'echo $0\\nnosuch\\n' > /tmp/s.sh");
    expect(await run('bash /tmp/s.sh')).toBe('/tmp/s.sh\n/tmp/s.sh: line 2: nosuch: command not found');
  });
});
