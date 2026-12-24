/*
 * `sudo -S` asked root for a password, took the LAST line of its input, never tried twice, kept the rest of the input
 * from the command, printed no prompt, and sent its refusals to standard output; `sudo -S curl` ignored the password.
 * sudo also asked again for every command: no time stamp at all.
 *
 * Texts captured from sudo 1.9.15p5 (`su nobody -s /bin/sh -c 'echo bad | sudo -S id'`), order of the decisions read in
 * plugins/sudoers/check.c, SUDO_1_9_9 (a denied command never updates the time stamp).
 *
 * Measured against the commit before (e986026e2, in a worktree): 13 of the 14 cases fall. Passes either way: root running a
 * command as someone else, without a question (witness).
 *
 * The time stamp belongs to a terminal, and `su USER -c` gives its command a session without one (setsid() in util-linux
 * su-common.c): those cases run through --session-command, which keeps the terminal.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

let server: LinuxServer;
let scheduler: VirtualTimeScheduler;
const run = (command: string): Promise<string> => server.executeCommand(command);
const asEve = (command: string): Promise<string> => run(`su - eve -c '${command}'`);

beforeEach(async () => {
  scheduler = new VirtualTimeScheduler();
  __setDefaultScheduler(scheduler);
  server = new LinuxServer('linux-server', 'S', 0, 0);
  server.powerOn();
  await run('useradd -m -s /bin/bash -G sudo eve; useradd -m -s /bin/bash lea; echo eve:Moka-12 | chpasswd; echo lea:Moka-13 | chpasswd');
});

describe('the dialogue', () => {
  it('one wrong line, then nothing left to read', async () => {
    expect(await asEve('echo bad | sudo -S id; echo rc=$?')).toBe(
      '[sudo] password for eve: Sorry, try again.\n[sudo] password for eve: \nsudo: no password was provided\nsudo: 1 incorrect password attempt\nrc=1');
  });
  it('three wrong lines are three attempts, the fourth is not read', async () => {
    expect(await asEve('printf "a\\nb\\nc\\nd\\n" | sudo -S id')).toBe(
      '[sudo] password for eve: Sorry, try again.\n[sudo] password for eve: Sorry, try again.\n[sudo] password for eve: sudo: 3 incorrect password attempts');
  });
  it('an empty input is no attempt', async () => {
    expect(await asEve('sudo -S id </dev/null')).toBe('[sudo] password for eve: \nsudo: no password was provided\nsudo: a password is required');
  });
  it('the prompt goes to standard error', async () => {
    expect(await asEve('echo Moka-12 | sudo -S id -un')).toBe('[sudo] password for eve: root');
    expect(await run('su - eve -c "echo Moka-12 | sudo -S id -un" 2>/dev/null')).toBe('root');
  });
  it('someone outside sudoers proves who they are before being refused', async () => {
    expect(await run("su - lea -c 'echo Moka-13 | sudo -S id'"))
      .toBe('[sudo] password for lea: lea is not in the sudoers file.  This incident will be reported.');
  });
  it('witness: without -S and without a terminal nothing is asked', async () => {
    expect(await run('sudo -u lea id -un')).toBe('lea');
  });
});

describe('what is left of the input', () => {
  it('goes to the command, after the right password', async () => {
    expect(await asEve('printf "bad\\nMoka-12\\nun\\ndeux\\n" | sudo -S cat')).toContain('un\ndeux');
  });
  it('is whole for root, who is never asked', async () => {
    expect(await run("printf 'un\\ndeux\\n' | sudo -S cat")).toBe('un\ndeux');
  });
  it('reaches a script that also uses the network', async () => {
    await run("printf 'curl -s http://127.0.0.1:1; echo rc=$?; cat\\n' > /tmp/s.sh");
    expect(await asEve('printf "Moka-12\\nun\\n" | sudo -S bash /tmp/s.sh')).toBe('[sudo] password for eve: rc=7\nun');
  });
  it('a network command behind sudo -S checks the password', async () => {
    expect(await asEve('echo bad | sudo -S curl -s http://127.0.0.1:1')).toContain('sudo: 1 incorrect password attempt');
    expect(await asEve('echo Moka-12 | sudo -S curl -s http://127.0.0.1:1; echo rc=$?')).toContain('rc=7');
  });
});

describe('the time stamp', () => {
  const onTheTerminal = (command: string): Promise<string> => run(`su - eve --session-command '${command}'`);
  const answered = async (): Promise<boolean> => (await onTheTerminal('echo Moka-12 | sudo -S true')).includes('password for eve');
  it('lasts fifteen minutes', async () => {
    expect(await answered()).toBe(true);
    expect(await answered()).toBe(false);
    scheduler.advance(16 * 60_000);
    expect(await answered()).toBe(true);
  });
  it('follows timestamp_timeout', async () => {
    await run("echo 'Defaults timestamp_timeout=0' > /etc/sudoers.d/ticket; chmod 440 /etc/sudoers.d/ticket");
    expect(await answered()).toBe(true);
    expect(await answered()).toBe(true);
  });
  it('is dropped by sudo -k', async () => {
    await answered();
    await onTheTerminal('sudo -k');
    expect(await answered()).toBe(true);
  });
  it('is not given by a refused command', async () => {
    await run("echo 'lea ALL=(root) /usr/bin/id' > /etc/sudoers.d/lea; chmod 440 /etc/sudoers.d/lea");
    const refused = (): Promise<string> => run("su - lea -c 'echo Moka-13 | sudo -S cat /etc/shadow'");
    expect(await refused()).toMatch(/^\[sudo\] password for lea: Sorry, user lea is not allowed/);
    expect(await refused()).toMatch(/^\[sudo\] password for lea: Sorry, user lea is not allowed/);
  });
});
