/**
 * /usr/bin/kill, from procps 3.3.17 (skill.c kill_main, proc/sig.c).
 *
 * Run on the tree before the change: 4 of 5 cases fall. "the builtin keeps its own
 * listing" passes either way: it is what bash prints, not procps.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { MACAddress, resetCounters } from '@/network/core/types';

let server: LinuxServer;
const run = async (command: string): Promise<string> => (await server.executeCommand(command)).replace(/\n$/, '');
const NAMES = 'HUP INT QUIT ILL TRAP ABRT BUS FPE KILL USR1 SEGV USR2 PIPE ALRM TERM STKFLT\nCHLD CONT STOP TSTP TTIN TTOU URG XCPU XFSZ VTALRM PROF WINCH POLL PWR SYS';

beforeEach(() => {
  resetCounters();
  MACAddress.resetCounter();
  server = new LinuxServer('linux-server', 'SRV1');
});

describe('/usr/bin/kill', () => {
  it('lists the names, however the program is started', async () => {
    for (const command of ['/bin/kill -l', 'env kill -l', 'sudo kill -l', '/usr/bin/kill --list', 'timeout 5 kill -l']) {
      expect([command, await run(command)]).toEqual([command, NAMES]);
    }
  });

  it('-L prints the table, seven to a line', async () => {
    expect((await run('/bin/kill -L')).split('\n').map((line) => line.trimEnd())).toEqual([
      ' 1 HUP      2 INT      3 QUIT     4 ILL      5 TRAP     6 ABRT     7 BUS', ' 8 FPE      9 KILL    10 USR1    11 SEGV    12 USR2    13 PIPE    14 ALRM',
      '15 TERM    16 STKFLT  17 CHLD    18 CONT    19 STOP    20 TSTP    21 TTIN', '22 TTOU    23 URG     24 XCPU    25 XFSZ    26 VTALRM  27 PROF    28 WINCH',
      '29 POLL    30 PWR     31 SYS',
    ]);
  });

  it('converts one signal, and names the one it does not know', async () => {
    expect(await run('/bin/kill -l 9; /bin/kill --list=SIGTERM; /bin/kill -l 143; echo $?')).toBe('KILL\n15\nkill: unknown signal name 143\n0');
  });

  it('words its failures as the program does', async () => {
    expect(await run('/bin/kill 99999; echo $?')).toBe('kill: (99999): No such process\n1');
    expect(await run('/bin/kill abc; echo $?')).toBe("kill: failed to parse argument: 'abc'\n1");
    expect((await run('/bin/kill')).split('\n').slice(0, 3)).toEqual(['', 'Usage:', ' kill [options] <pid> [...]']);
    expect(await run('/bin/kill -V')).toBe('kill from procps-ng 3.3.17');
    expect(await run('sleep 50 & /bin/kill -9 $!; echo $?')).toContain('0');
  });

  it('the builtin keeps its own listing', async () => {
    expect(await run('kill -l | head -1')).toBe(' 1) SIGHUP\t 2) SIGINT\t 3) SIGQUIT\t 4) SIGILL\t 5) SIGTRAP');
    expect(await run('kill 99999')).toBe('-bash: kill: (99999) - No such process');
  });
});
