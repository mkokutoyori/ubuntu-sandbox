/**
 * `systemctl` obeyed any account: `systemctl stop cron` typed by uid 1000 stopped the daemon without a word.
 * Ported from systemd v249 (systemctl-start-unit.c, systemctl-enable.c, systemctl-kill.c, systemctl-reset-failed.c,
 * systemctl-trivial-method.c, systemctl-daemon-reload.c, systemctl-set-property.c, dbus-unit.c, dbus-manager.c,
 * org.freedesktop.systemd1.policy.in, bus-polkit.c, spawn-polkit-agent.c) and polkit 0.105 (polkitagenttextlistener.c,
 * polkitbackendinteractiveauthority.c, polkitbackendlocalauthority.c). The administrators are the members of `sudo` and
 * `admin`, as in the 49-ubuntu-admin.rules that Ubuntu ships.
 *
 * Discriminated on the parent tree: 19 of the 20 cases fall. The one that passes either way is the witness (reading stays open,
 * sudo still commands).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';
import { reinstallDefaultShells } from '@/shell';

const REQUIRED = 'Interactive authentication required.';
const DENIED = 'Access denied';
const job = (verb: string, unit: string, reason: string): string =>
  `Failed to ${verb} ${unit}: ${reason}\nSee system logs and 'systemctl status ${unit}' for details.`;

let pc: LinuxPC;
const run = async (line: string): Promise<string> => (await pc.executeCommand(line)).replace(/\n$/, '');

beforeEach(async () => {
  reinstallDefaultShells();
  pc = new LinuxPC('linux-pc', 'P', 0, 0);
  pc.powerOn();
  await run('for u in alice bob carl dave; do sudo gpasswd -d $u sudo; done; echo user:Zz9pass-1 | sudo chpasswd');
});

describe('without a terminal, the manager refuses', () => {
  it.each([
    ['systemctl start ssh', job('start', 'ssh.service', REQUIRED)],
    ['systemctl reload-or-restart cron.service', job('reload-or-restart', 'cron.service', REQUIRED)],
    ['systemctl stop cron ssh', `${job('stop', 'cron.service', REQUIRED)}\n${job('stop', 'ssh.service', REQUIRED)}`],
    ['service cron stop', job('stop', 'cron.service', REQUIRED)],
    ['systemctl start missing', job('start', 'missing.service', REQUIRED)],
    ['systemctl enable --now cron', `Failed to enable unit: ${REQUIRED}`],
    ['systemctl mask cron', `Failed to mask unit: ${REQUIRED}`],
    ['systemctl daemon-reload', `Failed to reload daemon: ${REQUIRED}`],
    ['systemctl kill -s HUP cron', `Failed to kill unit cron.service: ${REQUIRED}`],
    ['systemctl reset-failed', `Failed to execute operation: ${REQUIRED}`],
    ['systemctl reset-failed cron', `Failed to reset failed state of unit cron.service: ${REQUIRED}`],
    ['systemctl set-property cron CPUWeight=20', `Failed to set unit properties on cron.service: ${REQUIRED}`],
  ])('%s', async (line, complaint) => {
    expect(await run(`${line}; echo $?`)).toBe(`${complaint}\n1`);
    expect(await run('systemctl is-active cron ssh')).toBe('active\nactive');
  });

  it('witness: reading stays open to everyone, and sudo still commands', async () => {
    expect(await run('systemctl is-enabled cron')).toBe('enabled');
    expect(await run('sudo systemctl stop cron; systemctl is-active cron')).toBe('inactive');
  });
});

const key = { key: 'Enter', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false };
const settle = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function terminal() {
  const session = new LinuxTerminalSession('t', pc);
  const send = async (fill: () => void): Promise<string[]> => {
    const before = session.lines.length;
    fill();
    session.handleKey(key);
    await settle(200);
    return session.lines.slice(before).flatMap((line) => line.text.replace(/\x1b\[[\d;]*m/g, '').split('\n'));
  };
  return {
    session,
    type: async (line: string) => (await send(() => session.setInput(line))).slice(1),
    choose: (text: string) => send(() => session.setInputBuf(text)),
    password: (text: string) => send(() => session.setPasswordBuf(text)),
  };
}

const asking = (action: string, message: string): string[] =>
  [`==== AUTHENTICATING FOR org.freedesktop.systemd1.${action} ===`, message];

describe('on a terminal, the text agent of polkit asks', () => {
  it('the password of the only administrator, then does the job', async () => {
    const tty = terminal();
    expect(await tty.type('systemctl stop cron')).toEqual([
      ...asking('manage-units', "Authentication is required to stop 'cron.service'."), 'Authenticating as: user']);
    expect(tty.session.currentInputMode.type).toBe('password');
    expect((await tty.password('Zz9pass-1')).join('\n')).toContain('==== AUTHENTICATION COMPLETE ===');
    expect(await run('systemctl is-active cron')).toBe('inactive');
  });

  it('once only, and a wrong password is an access denied', async () => {
    const tty = terminal();
    await tty.type('systemctl stop cron');
    const out = (await tty.password('nope')).join('\n');
    expect(out).toContain('==== AUTHENTICATION FAILED ===');
    expect(out).toContain(job('stop', 'cron.service', DENIED));
    expect(tty.session.currentInputMode.type).toBe('normal');
    expect(await run('systemctl is-active cron')).toBe('active');
  });

  it('keeps the authorization for the whole command in a local session', async () => {
    const tty = terminal();
    await tty.type('systemctl enable --now cron');
    const out = (await tty.password('Zz9pass-1')).join('\n');
    expect(out).toContain('==== AUTHENTICATION COMPLETE ===');
    expect(out).not.toContain('AUTHENTICATING FOR');
  });

  it('asks again for each call when the session is remote', async () => {
    const tty = terminal();
    await tty.type('export SSH_CONNECTION="10.0.0.9 50000 10.0.0.1 22"');
    await tty.type('systemctl enable cron');
    expect((await tty.password('Zz9pass-1')).join('\n')).toContain(asking('reload-daemon', 'Authentication is required to reload the systemd state.').join('\n'));
    await tty.password('Zz9pass-1');
    expect(tty.session.currentInputMode.type).toBe('normal');
  });

  it('lets one choose among several administrators', async () => {
    await run('sudo gpasswd -a alice sudo; echo alice:Aa9pass-2 | sudo chpasswd');
    const tty = terminal();
    expect((await tty.type('systemctl stop cron')).slice(2)).toEqual([
      'Multiple identities can be used for authentication:', ' 1.  user', expect.stringMatching(/^ 2\. {2}(.* \()?alice\)?$/)]);
    expect((await tty.choose('3')).join('\n')).toContain("Invalid response `3'.\n==== AUTHENTICATION CANCELED ===");
    expect(await run('systemctl is-active cron')).toBe('active');
    await tty.type('systemctl stop cron');
    await tty.choose('2');
    await tty.password('Aa9pass-2');
    expect(await run('systemctl is-active cron')).toBe('inactive');
  });

  it('writes the refusal of PAM under the name of the helper', async () => {
    const tty = terminal();
    await tty.type('systemctl stop cron');
    await tty.password('nope');
    expect(await run('sudo tail -3 /var/log/auth.log')).toMatch(/polkit-agent-helper-1\[\d+\]: pam_unix\(polkit-1:auth\): authentication failure; .*user=user/);
  });
});

describe('systemctl reset-failed', () => {
  it('puts the restart counter back to 0, as service_reset_failed does', async () => {
    await run("printf '[Service]\\nExecStart=/bin/false\\nRestart=on-failure\\nRestartSec=1\\n' | sudo tee /etc/systemd/system/loop.service");
    await run('sudo systemctl daemon-reload; sudo systemctl start loop; sleep 30');
    expect(await run('systemctl show -p NRestarts loop')).not.toBe('NRestarts=0');
    await run('sudo systemctl reset-failed loop');
    expect(await run('systemctl show -p NRestarts loop')).toBe('NRestarts=0');
  });
});
