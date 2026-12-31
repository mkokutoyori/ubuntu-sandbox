/**
 * The arguments of systemctl, read as systemd v249.11 reads them (src/systemctl): expand_unit_names and output_show_unit (systemctl-util.c), the
 * warning of start_unit (systemctl-start-unit.c), check_unit_generic (systemctl-is-active.c), edit (systemctl-edit.c), unit_kill_common and
 * kill_common_log (core/unit.c), bus_unit_method_kill (core/dbus-unit.c), reset_failed (systemctl-reset-failed.c), options -n and -o (systemctl.c).
 *
 * Measured before: `systemctl stop '*.timer'` answered `Unit *.timer not found`; `systemctl kill a b` and `systemctl reset-failed a b` acted on
 * the first one only; `systemctl status -n 1 cron` printed init.scope, the 1 being taken for a PID, and -n and -o changed nothing.
 * 14 of the 15 cases fall on e565af106; `systemctl enable` refusing a pattern passes either way (witness: only the verbs about loaded units expand).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';

let run: (command: string) => Promise<string>;

beforeEach(() => {
  resetCounters();
  const server = new LinuxServer('linux-server', 'server1');
  server.powerOn();
  run = (command) => server.executeCommand(command);
});

const activeTimers = (): Promise<string> => run("systemctl list-units --type=timer --no-legend --plain | awk '{print $1}'");

describe('a pattern names the loaded units', () => {
  it('stops every unit it matches', async () => {
    expect((await activeTimers()).split('\n').length).toBeGreaterThan(5);
    expect(await run("systemctl stop '*.timer'; echo $?")).toBe('0');
    expect(await activeTimers()).toBe('');
  });

  it('leaves out the inactive units, unless --all asks for them', async () => {
    await run('systemctl stop cron');
    expect(await run("systemctl is-active 'cron*' 'rsyslog*'")).toBe('active');
    expect(await run("systemctl --all is-active 'cron*' 'rsyslog*'")).toBe('inactive\nactive');
    expect(await run("systemctl cat 'cron*' | head -n 1")).toBe('# /lib/systemd/system/cron.service');
  });

  it('puts the matches after the units named in full', async () => {
    expect(await run("systemctl show -P Id 'rsyslog*' cron")).toBe('cron.service\n\nrsyslog.service');
  });

  it('keeps to the type and to the state asked for', async () => {
    await run('systemctl stop cron');
    expect(await run("systemctl show -t timer -P Id 'apt-daily*'")).toBe('apt-daily-upgrade.timer\n\napt-daily.timer');
    expect(await run("systemctl show --state=inactive -P Id 'cron*'")).toBe('cron.service');
  });

  it('does nothing when nothing matches', async () => {
    expect(await run("systemctl stop 'zorglub*'; echo $?")).toBe('0');
    expect(await run("systemctl is-active 'zorglub*'; echo $?")).toBe('3');
    expect(await run("systemctl is-failed 'zorglub*'; echo $?")).toBe('1');
    expect(await run("systemctl edit 'zorglub*'; echo $?")).toBe('No units matched the specified patterns.\n1');
    expect(await run("systemctl reset-failed 'zorglub*'; echo $?")).toBe('0');
  });

  it('warns that start expands to units already loaded', async () => {
    const warned = [
      'Warning: systemctl start called with a glob pattern.',
      'Hint: unit globs expand to loaded units, so start will usually have no effect.',
      '      Passing --all will also load units which are pulled in by other units.',
      '      See systemctl(1) for more details.',
    ].join('\n');
    expect(await run("systemctl start 'cron*'")).toBe(warned);
    expect(await run("systemctl start -q 'cron*'")).toBe('');
    await run('systemctl stop cron');
    expect(await run("systemctl start --all 'cron*'; systemctl is-active cron")).toBe('active');
  });

  it('asks an ordinary user for each unit it matches', async () => {
    await run('useradd -m -s /bin/bash bob');
    const told = await run(`su bob -c "systemctl stop 'cron*' 'rsyslog*'"`);
    expect(told).toContain('Failed to stop cron.service: ');
    expect(told).toContain('Failed to stop rsyslog.service: ');
  });

  it('is the name of no unit file: enable refuses it', async () => {
    expect(await run("systemctl enable 'cron*'; echo $?")).toMatch(/does not exist\.\n1$/);
  });
});

describe('systemctl kill', () => {
  it('signals every unit it names, and the journal tells it', async () => {
    const pids = async (): Promise<string[]> => (await run('systemctl show -P MainPID cron rsyslog')).split('\n\n');
    const before = await pids();
    expect(await run('systemctl kill -s KILL cron rsyslog; echo $?')).toBe('0');
    await run('sleep 1');
    const after = await pids();
    expect(after[0]).not.toBe(before[0]);
    expect(after[1]).not.toBe(before[1]);
    expect(await run("journalctl -u cron -o cat | grep 'client request'")).toBe(`cron.service: Sent signal SIGKILL to main process ${before[0]} (cron) on client request.`);
  });

  it('is quiet about a unit without a process, unless it is told to fail', async () => {
    await run('systemctl stop cron');
    expect(await run('systemctl kill cron; echo $?')).toBe('0');
    expect(await run('systemctl kill --kill-who=main cron; echo $?')).toBe('Failed to kill unit cron.service: No main process to kill\n1');
    expect(await run('systemctl kill --fail cron; echo $?')).toBe('Failed to kill unit cron.service: No matching processes to kill\n1');
    expect(await run('systemctl kill --kill-who=zorglub cron; echo $?')).toBe('Failed to kill unit cron.service: Invalid who argument zorglub\n1');
    expect(await run('systemctl kill zorglub; echo $?')).toBe('Failed to kill unit zorglub.service: Unit zorglub.service not loaded.\n1');
  });
});

describe('systemctl reset-failed', () => {
  const failing = (name: string): string => `printf '[Service]\\nType=oneshot\\nExecStart=/bin/false\\n' > /etc/systemd/system/${name}.service`;

  it('forgives every unit it names', async () => {
    await run(`${failing('one')}; ${failing('two')}; systemctl daemon-reload; systemctl start one two`);
    expect(await run('systemctl is-failed one two')).toBe('failed\nfailed');
    expect(await run('systemctl reset-failed one two; systemctl is-failed one two')).toBe('inactive\ninactive');
  });

  it('refuses a unit that is not loaded', async () => {
    expect(await run('systemctl reset-failed zorglub; echo $?')).toBe('Failed to reset failed state of unit zorglub.service: Unit zorglub.service not loaded.\n1');
  });
});

describe('the options of systemctl status', () => {
  const journalOf = async (options: string): Promise<string[]> => {
    const lines = (await run(`systemctl status ${options}`)).split('\n');
    return lines.slice(lines.indexOf('') + 1).filter((line) => line !== '');
  };

  it('-n decides how many lines of the journal follow', async () => {
    const all = await journalOf('rsyslog');
    expect(all.length).toBeGreaterThan(3);
    expect(await journalOf('-n 2 rsyslog')).toEqual(all.slice(-2));
    expect(await journalOf('rsyslog --lines=2')).toEqual(all.slice(-2));
    expect(await run('systemctl status -n 0 rsyslog')).toMatch(/rsyslogd -n -iNONE$/);
  });

  it('-o decides how they are written', async () => {
    expect((await journalOf('-n 1 -o cat cron'))).toEqual(['Started Regular background program processing daemon.']);
    expect(await run('systemctl status -o zorglub cron; echo $?')).toBe("Unknown output 'zorglub'.\n1");
    expect(await run('systemctl status -n zorglub cron; echo $?')).toBe("Failed to parse lines 'zorglub'\n1");
  });

  it('a value of an option is not the name of a unit', async () => {
    expect(await run('systemctl show -t timer -P Id cron')).toBe('cron.service');
    expect(await run('systemctl is-active -t service cron')).toBe('active');
    expect(await run('systemctl stop --job-mode replace cron; echo $?')).toBe('0');
  });
});
