/**
 * Probe: a unit written by the user really runs its ExecStart=.
 *
 * Authority: systemd v249.11, src/core/{service,execute,load-fragment,unit,
 * job,manager}.c, src/shared/{exit-status,specifier,install}.c,
 * src/basic/{env-file,unit-def}.c, src/systemctl/systemctl-show.c; and
 * debian/cron.service of cron 3.0pl1-137ubuntu3.
 *
 * Before the change the manager only pretended: `Type=oneshot` with
 * ExecStart=/bin/false succeeded, a simple unit whose program ends stayed
 * active, nothing it wrote reached the journal, User=, EnvironmentFile=,
 * drop-ins, specifiers and template units were ignored. On the parent commit 17 of
 * the 18 cases fall; the witness (a vendor unit active at boot) passes either way.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = (line: string): Promise<string> => server.executeCommand(line);
const unit = (name: string, body: string): Promise<string> =>
  run(`cat > /etc/systemd/system/${name}.service <<'EOF'\n${body}\nEOF\nsystemctl daemon-reload`);
const journal = async (name: string): Promise<string[]> =>
  (await run(`journalctl -u ${name} --no-pager`)).trimEnd().split('\n').map((line) => line.replace(/^\w+ +\d+ [\d:]+ \S+ /, '').replace(/\[\d+\]:/, ':'));
const milliseconds = async (): Promise<number> => Number(await run('date +%s%3N'));

beforeEach(() => { server = new LinuxServer('linux-server', 'S1'); });

describe('what the program does decides the state of the unit', () => {
  it('a oneshot unit waits for each command in turn and journals what they write', async () => {
    await unit('o', '[Service]\nType=oneshot\nUser=www-data\nEnvironment=A=1\nExecStart=/bin/bash -c "id -un; echo $A; sleep 2; echo late >&2"\nExecStart=/bin/echo two');
    const before = await milliseconds();
    expect(await run('systemctl start o; echo rc=$?')).toBe('rc=0');
    const spent = await milliseconds() - before;
    expect(spent).toBeGreaterThanOrEqual(2000);
    expect(spent).toBeLessThan(3000);
    expect(await journal('o')).toEqual([
      'systemd: Starting o.service...', 'bash: www-data', 'bash: 1', 'bash: late', 'echo: two',
      'systemd: o.service: Deactivated successfully.', 'systemd: Finished o.service.',
    ]);
  });

  it('a oneshot unit that fails fails its start job', async () => {
    await unit('g', '[Service]\nType=oneshot\nExecStart=/bin/false');
    expect(await run('systemctl start g; echo rc=$?')).toContain('Job for g.service failed because the control process exited with error code.\n');
    expect(await run('systemctl is-failed g')).toContain('failed');
  });

  it('a simple unit whose program fails starts, then is failed', async () => {
    await unit('f', '[Service]\nExecStart=/bin/false\nExecStopPost=/bin/bash -c "echo $SERVICE_RESULT $EXIT_CODE $EXIT_STATUS"');
    expect(await run('systemctl start f; echo rc=$?')).toBe('rc=0');
    expect(await journal('f')).toEqual([
      'systemd: Started f.service.', 'systemd: f.service: Main process exited, code=exited, status=1/FAILURE',
      'bash: exit-code exited 1', "systemd: f.service: Failed with result 'exit-code'.",
    ]);
  });

  it('a simple unit whose program ends well is inactive again', async () => {
    await unit('t', '[Service]\nExecStart=/bin/true');
    expect(await run('systemctl start t; systemctl is-active t')).toContain('inactive');
  });

  it('a script that loops is a process, writes with the clock and hears SIGTERM', async () => {
    await run(`printf '#!/bin/bash\\ntrap "echo bye; exit 0" TERM\\nwhile true; do echo tick; sleep 1; done\\n' > /usr/local/bin/l.sh; chmod +x /usr/local/bin/l.sh`);
    await unit('l', '[Service]\nExecStart=/usr/local/bin/l.sh');
    await run('systemctl start l');
    await run('sleep 2.5');
    expect(await run('pgrep -af l.sh')).toContain('/bin/bash /usr/local/bin/l.sh');
    await run('systemctl stop l');
    expect(await journal('l')).toEqual([
      'systemd: Started l.service.', 'l.sh: tick', 'l.sh: tick', 'l.sh: tick', 'systemd: Stopping l.service...', 'l.sh: bye',
      'systemd: l.service: Deactivated successfully.', 'systemd: Stopped l.service.',
    ]);
  });

  it('a program deaf to SIGTERM is killed after TimeoutStopSec=', async () => {
    await unit('st', "[Service]\nTimeoutStopSec=5\nExecStart=/bin/bash -c 'trap \"\" TERM; while :; do sleep 1; done'");
    await run('systemctl start st');
    const before = await milliseconds();
    await run('systemctl stop st');
    expect(Math.floor((await milliseconds() - before) / 1000)).toBe(5);
    expect(await journal('st')).toContain("systemd: st.service: State 'stop-sigterm' timed out. Killing.");
    expect(await journal('st')).toContain("systemd: st.service: Failed with result 'timeout'.");
  });

  it('a forking unit follows the pid its PIDFile= names', async () => {
    await unit('fk', "[Service]\nType=forking\nPIDFile=/run/fk.pid\nExecStart=/bin/bash -c 'sleep 500 & echo $! > /run/fk.pid'");
    await run('systemctl start fk');
    const pid = (await run('cat /run/fk.pid')).trim();
    expect(await run('systemctl status fk')).toContain(`Main PID: ${pid} (sleep)`);
    await run('systemctl stop fk');
    expect(await run('pgrep -x sleep')).toBe('');
  });

  it('a failing ExecStartPre= keeps ExecStart= from running', async () => {
    await unit('pre', '[Service]\nExecStartPre=/bin/false\nExecStart=/bin/echo never');
    expect(await run('systemctl start pre; echo rc=$?')).toContain('rc=1');
    expect(await journal('pre')).toContain('systemd: pre.service: Control process exited, code=exited, status=1/FAILURE');
    expect(await journal('pre')).not.toContain('echo: never');
  });
});

describe('Restart=', () => {
  it('counts the restarts and stops at the start limit', async () => {
    await unit('h', '[Service]\nRestart=always\nExecStart=/bin/true');
    await run('systemctl start h');
    await run('sleep 5');
    const lines = await journal('h');
    expect(lines).toContain('systemd: h.service: Scheduled restart job, restart counter is at 5.');
    expect(lines.slice(-3)).toEqual([
      'systemd: h.service: Start request repeated too quickly.', "systemd: h.service: Failed with result 'start-limit-hit'.", 'systemd: Failed to start h.service.',
    ]);
  });

  it('a vendor daemon killed by a signal is reported as systemd writes it', async () => {
    await run('pkill -9 cron');
    await run('sleep 1');
    expect((await journal('cron')).slice(-5)).toEqual([
      'systemd: cron.service: Main process exited, code=killed, status=9/KILL', "systemd: cron.service: Failed with result 'signal'.",
      'systemd: cron.service: Scheduled restart job, restart counter is at 1.', 'systemd: Stopped Regular background program processing daemon.',
      'systemd: Started Regular background program processing daemon.',
    ]);
  });
});

describe('the environment of the program', () => {
  it('EnvironmentFile= is read, required, and split only for a bare $VAR', async () => {
    await unit('env', "[Service]\nEnvironmentFile=/etc/default/env\nExecStart=/usr/bin/printf '%%s|' $ARGS ${ARGS} %n %%");
    expect(await run('systemctl start env')).toContain('Job for env.service failed because of unavailable resources or another system error.');
    await run(`printf 'ARGS="a b"\\n' > /etc/default/env; systemctl start env`);
    expect(await journal('env')).toContain('printf: a|b|a b|env.service|%|');
  });

  it('an account, a directory or a program that does not exist has its own exit status', async () => {
    await unit('nu', '[Service]\nUser=nobodyhere\nExecStart=/bin/echo x');
    await unit('wd', '[Service]\nWorkingDirectory=/nope\nExecStart=/bin/echo x');
    await unit('mi', '[Service]\nExecStart=/opt/none/app --x');
    await run('systemctl start nu wd mi');
    expect(await run('systemctl status nu')).toContain('status=217/USER');
    expect(await run('systemctl status wd')).toContain('status=200/CHDIR');
    expect(await run('systemctl status mi')).toContain('status=203/EXEC');
    expect(await run('ls /opt')).not.toContain('none');
  });

  it('a priority prefix sets the priority of the line and disappears', async () => {
    await unit('bg', "[Service]\nExecStart=/bin/bash -c 'echo \"<3>bad\"; echo fine'");
    await run('systemctl start bg');
    expect(await run('journalctl -u bg -p err --no-pager')).toMatch(/bash\[\d+\]: bad$/m);
    expect(await run('journalctl -u bg -p err --no-pager')).not.toContain('fine');
  });
});

describe('the files of the unit', () => {
  it('a drop-in resets ExecStart= and replaces it', async () => {
    await unit('d', '[Service]\nExecStart=/bin/echo main');
    await run('mkdir /etc/systemd/system/d.service.d; printf "[Service]\\nExecStart=\\nExecStart=/bin/echo drop\\n" > /etc/systemd/system/d.service.d/o.conf; systemctl daemon-reload; systemctl start d');
    expect(await journal('d')).toContain('echo: drop');
    expect(await journal('d')).not.toContain('echo: main');
  });

  it('two ExecStart= outside Type=oneshot is a bad setting', async () => {
    await unit('bad', '[Service]\nExecStart=/bin/echo x\nExecStart=/bin/echo y');
    expect(await run('systemctl start bad')).toContain('Failed to start bad.service: Unit bad.service has a bad unit file setting.');
    expect(await run('systemctl status bad')).toContain('bad-setting');
  });

  it('a template unit is loaded once per instance, with its specifiers', async () => {
    await unit('echo@', '[Unit]\nDescription=Echo of %i\n[Service]\nType=oneshot\nExecStart=/bin/echo "%i %I %n %p"');
    await run('systemctl start echo@a-b.service');
    expect(await journal('echo@a-b')).toEqual([
      'systemd: Starting Echo of a-b...', 'echo: a-b a/b echo@a-b.service echo',
      'systemd: echo@a-b.service: Deactivated successfully.', 'systemd: Finished Echo of a-b.',
    ]);
    expect(await run('systemctl start echo@; echo rc=$?')).toBe(
      "Failed to start echo@.service: Unit name echo@.service is missing the instance name.\nSee system logs and 'systemctl status echo@.service' for details.\nrc=1");
  });

  it('an enabled instance links the template and starts at boot', async () => {
    await unit('w@', '[Service]\nType=oneshot\nRemainAfterExit=yes\nExecStart=/bin/echo "w %i"\n[Install]\nWantedBy=multi-user.target');
    expect(await run('systemctl enable w@x')).toContain(
      'Created symlink /etc/systemd/system/multi-user.target.wants/w@x.service → /etc/systemd/system/w@.service.');
    expect(await run('systemctl is-active w@x')).toContain('inactive');
    await run('reboot');
    expect(await run('systemctl is-active w@x')).toBe('active');
  });

  it('witness: a vendor unit is active at boot', async () => {
    expect(await run('systemctl is-active cron')).toBe('active');
  });
});
