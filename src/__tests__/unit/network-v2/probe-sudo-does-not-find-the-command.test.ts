/**
 * sudo looks the command up itself: the refusal is signed sudo, status 1, and
 * `cd` gets three lines of advice. `enable -n` disables every builtin, the ones
 * the interpreter runs outside its table included.
 *
 * Texts from sudo 1.9.9 (SUDO_1_9_9, plugins/sudoers/sudoers.c, cmnd_status
 * NOT_FOUND; goodpath.c: a file without the x bit or a directory is not found).
 * enable -n measured on bash 5.2.21.
 *
 * Before the change 7 of the 9 cases fall. The witnesses pass either way:
 * a program and an executable script still run under sudo.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = (line: string): Promise<string> => server.executeCommand(line);

beforeEach(() => {
  server = new LinuxServer('linux-server', 'SRV', 0, 0);
  server.powerOn();
});

describe('a command sudo does not find', () => {
  it('is refused by sudo with status 1', async () => {
    expect(await run('sudo nosuch; echo $?')).toBe('sudo: nosuch: command not found\n1');
  });

  it('given with its path, missing', async () => {
    expect(await run('sudo /usr/bin/nosuch')).toBe('sudo: /usr/bin/nosuch: command not found');
  });

  it('a file without the execute bit', async () => {
    expect(await run('echo x > /tmp/nx; sudo /tmp/nx')).toBe('sudo: /tmp/nx: command not found');
  });

  it('a directory', async () => {
    expect(await run('sudo /tmp')).toBe('sudo: /tmp: command not found');
  });

  it('a shell builtin', async () => {
    expect(await run('sudo export A=1')).toBe('sudo: export: command not found');
  });

  it('cd comes with advice', async () => {
    expect(await run('sudo cd /tmp; pwd')).toBe([
      'sudo: cd: command not found',
      'sudo: "cd" is a shell built-in command, it cannot be run directly.',
      'sudo: the -s option may be used to run a privileged shell.',
      'sudo: the -D option may be used to run a command in a specific directory.',
      '/root',
    ].join('\n'));
  });

  it('WITNESS a program runs', async () => {
    expect(await run('sudo id -un')).toBe('root');
  });

  it('WITNESS an executable script runs', async () => {
    expect(await run("printf '#!/bin/bash\\necho fait\\n' > /tmp/s; chmod +x /tmp/s; sudo /tmp/s")).toBe('fait');
  });
});

describe('enable -n', () => {
  it('disables the builtins held by the interpreter', async () => {
    for (const name of ['source', 'eval', 'command', 'wait', 'hash', 'builtin', 'exec']) {
      expect(await run(`enable -n ${name}; ${name} /etc/hostname; enable ${name}`)).toBe(`-bash: ${name}: command not found`);
    }
  });
});
