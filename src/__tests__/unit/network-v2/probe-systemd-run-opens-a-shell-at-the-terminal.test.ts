/*
 * `systemd-run --shell` and `systemd-run -t bash` typed at a terminal open an interactive shell inside the service, as the ptyfwd of systemd v249 does
 * (src/run/run.c: --shell is --pty --same-dir --wait --collect --service-type=exec with $SHELL; print of the unit, of the way out and of the result).
 * Measured before: the service ran the shell without input, which ended at once: "Finished with result: success" and the prompt of the caller again.
 * Discriminated on the parent commit: 5 of the 6 cases fall. Passes either way: the WITNESS, a command given to -t runs in the unit.
 */
import { beforeEach, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';

let server: LinuxServer;
const settle = async (): Promise<void> => { for (let turn = 0; turn < 30; turn++) await new Promise((done) => setTimeout(done, 1)); };

async function terminal() {
  const session = new LinuxTerminalSession('t', server);
  await settle();
  let seen = 0;
  const type = async (line: string): Promise<string[]> => {
    seen = session.lines.length;
    session.setInput(line);
    session.setInputBuf(line);
    session.handleKey({ key: 'Enter', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false });
    await settle();
    return session.lines.slice(seen + 1).map(({ text }) => text);
  };
  return { session, type };
}

beforeEach(() => { server = new LinuxServer('linux-server', 'SRV'); });

it('WITNESS: a command given to -t runs in the unit and gives the terminal back', async () => {
  const { type } = await terminal();
  expect((await type('sudo systemd-run -t --unit=job cat /proc/self/cgroup')).join('\n')).toContain('0::/system.slice/job.service');
});

it('--shell opens a shell in the unit, where the caller is, and says how it ended', async () => {
  const { type } = await terminal();
  await type('cd /tmp');
  expect(await type('sudo systemd-run --shell --unit=job')).toEqual(['Running as unit: job.service', 'Press ^] three times within 1s to disconnect TTY.']);
  expect(await type('cat /proc/self/cgroup')).toEqual(['0::/system.slice/job.service']);
  expect(await type('pwd; id -un')).toEqual(['/tmp', 'root']);
  expect(await type('systemctl show job -p ActiveState -p MainPID --value; echo $$')).toEqual([expect.stringMatching(/^\d+$/), 'active', expect.stringMatching(/^\d+$/)]);
  const over = await type('exit 3');
  expect(over).toContain('Finished with result: exit-code');
  expect(over).toContain('Main processes terminated with: code=exited/status=3');
  expect(over.some((line) => /^Service runtime: /.test(line))).toBe(true);
  expect((await type('cat /proc/self/cgroup')).join()).not.toContain('job.service');
  expect(await type('systemctl status job')).toEqual(['Unit job.service could not be found.']);
});

it('the settings of the unit hold in the shell', async () => {
  const { type } = await terminal();
  await type('sudo useradd -m kim');
  await type('sudo systemd-run -t --unit=job --uid=kim -E COLOUR=blue --working-directory=/var/log bash');
  expect(await type('id -un; echo $COLOUR; pwd')).toEqual(['kim', 'blue', '/var/log']);
  await type('exit');
  expect(await type('echo ${COLOUR:-none}')).toEqual(['none']);
});

it('the shell keeps its own state from one line to the next, and the caller finds theirs', async () => {
  const { type } = await terminal();
  await type('cd /srv');
  await type('sudo systemd-run --shell');
  await type('cd /etc; X=1');
  expect(await type('pwd; echo $X')).toEqual(['/etc', '1']);
  await type('exit');
  expect(await type('pwd; echo "[$X]"')).toEqual(['/srv', '[]']);
});

it('with -q nothing is said, and the unit is active while the shell is open', async () => {
  const { type } = await terminal();
  expect(await type('sudo systemd-run -q --shell --unit=job')).toEqual([]);
  expect(String(await server.executeCommand('systemctl is-active job'))).toBe('active');
  await type('exit');
  expect(String(await server.executeCommand('systemctl is-active job'))).toBe('inactive');
});

it('an ordinary user comes back to their own account', async () => {
  await server.executeCommand('useradd -m -s /bin/bash -G sudo kim; echo "kim ALL=(ALL) NOPASSWD: ALL" > /etc/sudoers.d/kim');
  const { type } = await terminal();
  await type('su - kim');
  await type('sudo systemd-run --shell --unit=job');
  expect(await type('id -un; cat /proc/self/cgroup')).toEqual(['root', '0::/system.slice/job.service']);
  await type('exit');
  expect(await type('id -un; pwd')).toEqual(['kim', '/home/kim']);
});
