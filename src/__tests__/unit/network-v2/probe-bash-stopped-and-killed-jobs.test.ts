/**
 * A job follows its process: stopped, continued or killed from anywhere, the shell sees it.
 *
 * Authority: transcript of bash 5.2.21 on a pseudo-terminal (every expected text below), jobs.c of bash 5.2.15 for the choice of
 * the current job (`reset_current`, `set_current_job`).
 *
 * Measured before: `kill -STOP $!` left the job `Running`; `kill %1` dropped it from the table without a word; `jobs -r`, `-s` and
 * `-n` listed everything; `bg` answered for a running job and never sent SIGCONT; `jobs %9; echo $?` took `%9;` for a job name;
 * `kill -TSTP` was an unknown signal; `exec true` failed on a workstation, whose disk had no /usr/bin/true.
 *
 * Discriminated against the parent commit: 15 of 17 cases fall. The WITNESS and /usr/bin/false pass either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';

let type: (line: string) => Promise<string>;

beforeEach(() => {
  const machine = new LinuxPC('linux-pc', 'P', 0, 0);
  const session = machine.openShellSession({ user: 'user' });
  type = async (line) => (await machine.executeCommandInSession(line, session)).replace(/(\[\d+\][-+]? ) *\d+( |$)/gm, '$1PID$2');
});

async function transcript(steps: ReadonlyArray<readonly [string, string]>): Promise<void> {
  const seen: Array<readonly [string, string]> = [];
  for (const [line] of steps) seen.push([line, await type(line)]);
  expect(seen).toEqual(steps);
}

const sleeping = (id: number, mark: string, state: string, seconds: number): string =>
  `[${id}]${mark}  ${state.padEnd(24)}sleep ${seconds}${state === 'Running' ? ' &' : ''}`;

describe('jobs', () => {
  it('WITNESS: a running job', async () => {
    await transcript([['sleep 100 &', '[1] PID'], ['jobs', sleeping(1, '+', 'Running', 100)]]);
  });

  it('a stopped job is announced once, then listed as stopped', async () => {
    await transcript([
      ['sleep 100 &', '[1] PID'],
      ['kill -STOP $!', ''],
      ['echo a', `a\n\n${sleeping(1, '+', 'Stopped', 100)}`],
      ['echo b', 'b'],
      ['jobs', sleeping(1, '+', 'Stopped', 100)],
      ['jobs -l', '[1]+ PID Stopped (signal)        sleep 100'],
      ['kill -CONT $!', ''],
      ['jobs', sleeping(1, '+', 'Running', 100)],
    ]);
  });

  it('-n shows a change once, -r and -s filter, the last of the two decides, -p wins over -l', async () => {
    await transcript([
      ['sleep 100 &', '[1] PID'],
      ['jobs -n', sleeping(1, '+', 'Running', 100)],
      ['jobs -n', ''],
      ['kill -STOP $!', ''],
      ['jobs -n', sleeping(1, '+', 'Stopped', 100)],
      ['jobs -n', ''],
      ['sleep 60 &', '[2] PID'],
      ['jobs -r', sleeping(2, '-', 'Running', 60)],
      ['jobs -s', sleeping(1, '+', 'Stopped', 100)],
      ['jobs -rs', sleeping(1, '+', 'Stopped', 100)],
    ]);
    expect(await type('jobs -lp')).toMatch(/^\d+\n\d+$/);
  });

  it('bg resumes a stopped job, which is no longer the current one', async () => {
    await transcript([
      ['sleep 100 &', '[1] PID'],
      ['kill -STOP $!', ''],
      ['sleep 60 &', `[2] PID\n\n${sleeping(1, '+', 'Stopped', 100)}`],
      ['bg %1', '[1]+ sleep 100 &'],
      ['jobs', `${sleeping(1, '-', 'Running', 100)}\n${sleeping(2, '+', 'Running', 60)}`],
      ['bg %1', '-bash: bg: job 1 already in background'],
    ]);
  });

  it('SIGTSTP stops as the terminal does', async () => {
    await transcript([
      ['sleep 100 &', '[1] PID'], ['kill -TSTP %1', ''], ['jobs -l', '[1]+ PID Stopped                 sleep 100'],
    ]);
  });

  it.each([
    ['', 'Terminated'], ['-KILL', 'Killed'], ['-INT', 'Interrupt'], ['-HUP', 'Hangup'], ['-QUIT', 'Quit'],
  ])('kill %s names the signal: %s', async (option, wording) => {
    await transcript([
      ['sleep 100 &', '[1] PID'], [`kill ${option} $!`, ''], ['echo a', `a\n${sleeping(1, '+', wording, 100)}`], ['jobs', ''],
    ]);
  });

  it('kill %1 leaves the job to the notice', async () => {
    await transcript([['sleep 100 &', '[1] PID'], ['kill -9 %1', ''], ['echo b', `b\n${sleeping(1, '+', 'Killed', 100)}`]]);
  });

  it('a stopped job does not finish while it is stopped', async () => {
    const machine = new LinuxPC('linux-pc', 'Q', 0, 0);
    const session = machine.openShellSession({ user: 'user' });
    const run = (line: string): Promise<string> => machine.executeCommandInSession(line, session);
    await run('sleep 10 &');
    await run('kill -STOP %1');
    machine.advanceTime(30_000);
    expect(await run('jobs')).toBe(sleeping(1, '+', 'Stopped', 10));
    await run('kill -CONT %1');
    expect(await run('jobs')).toBe(sleeping(1, '+', 'Running', 10));
    machine.advanceTime(11_000);
    expect(await run('echo z')).toBe(`z\n${sleeping(1, '+', 'Done', 10)}`);
  });

  it('the words after the job name belong to the line', async () => {
    expect(await type('jobs %9; echo $?')).toBe('-bash: jobs: %9: no such job\n1');
  });

  it('an unknown option', async () => {
    expect(await type('jobs -Z')).toBe('-bash: jobs: -Z: invalid option\njobs: usage: jobs [-lnprs] [jobspec ...] or jobs -x command [args]');
  });
});

describe('programs of coreutils and dash on the disk', () => {
  it.each(['/usr/bin/true', '/usr/bin/false', '/usr/bin/dash'])('%s', async (path) => {
    expect(await type(`test -x ${path}; echo $?`)).toBe('0');
  });
});
