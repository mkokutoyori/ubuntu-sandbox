/*
 * Probe — systemctl typed by an ordinary user asks polkit.
 *
 * Measured first: any account could restart ssh, mask cron or enable a unit without a password: the caller was never looked at.
 *
 * Authority: systemd v249, src/core/org.freedesktop.systemd1.policy.in (auth_admin, auth_admin_keep for the active local session),
 * dbus-unit.c (the messages), systemctl-start-unit.c, systemctl-enable.c, systemctl-daemon-reload.c; policykit-1 0.105 (jammy),
 * src/polkitagent/polkitagenttextlistener.c and polkitagenthelper-pam.c (the dialogue), debian/ (AdminIdentities: the sudo group).
 *
 * timedatectl and localectl ask the same authority: src/timedate/timedatectl.c, timedated.c, org.freedesktop.timedate1.policy,
 * src/locale/localectl.c, org.freedesktop.locale1.policy.
 *
 * Discrimination (the probe run on the parent commit): 7 of the 9 cases fall. Passing either way: "sudo is not concerned" and
 * "looking needs no password", the WITNESSES.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';
import { reinstallDefaultShells } from '@/shell';

const key = (name: string) => ({ key: name, ctrlKey: false, altKey: false, metaKey: false, shiftKey: false });
const settle = () => new Promise((resolve) => setTimeout(resolve, 300));

let machine: LinuxPC;

beforeEach(() => {
  reinstallDefaultShells();
  machine = new LinuxPC('linux-pc', 'PC1', 0, 0);
  machine.powerOn();
});

function terminal() {
  const session = new LinuxTerminalSession('t', machine);
  const since = async (act: () => void): Promise<string> => {
    const before = session.lines.length;
    act();
    session.handleKey(key('Enter'));
    await settle();
    return session.lines.slice(before).map((line) => line.text.replace(/\x1b\[[0-9;]*m/g, '')).join('\n');
  };
  return {
    session,
    type: (command: string) => since(() => session.setInput(command)),
    answer: async (password: string): Promise<string> => {
      const chosen = await since(() => session.setInputBuf('1'));
      return `${chosen}\n${await since(() => session.setPasswordBuf(password))}`;
    },
  };
}

const activeSince = (): Promise<string> => machine.executeCommand('systemctl show -p MainPID cron');

describe('without a terminal nobody can answer', () => {
  it('a unit job is refused and the daemon keeps running', async () => {
    const before = await activeSince();
    expect(await machine.executeCommand('systemctl restart cron; echo $?')).toBe(
      "Failed to restart cron.service: Interactive authentication required.\nSee system logs and 'systemctl status cron.service' for details.\n1",
    );
    expect(await activeSince()).toBe(before);
  });

  it('the unit files and the manager are guarded too', async () => {
    expect(await machine.executeCommand('systemctl mask cron')).toBe('Failed to mask unit: Interactive authentication required.');
    expect(await machine.executeCommand('systemctl daemon-reload')).toBe('Failed to reload daemon: Interactive authentication required.');
    expect(await machine.executeCommand('service cron stop')).toMatch(/^Failed to stop cron\.service: Interactive authentication required\./);
  });

  it('the clock and the locale have the same guard, and the status says the refusal', async () => {
    expect(await machine.executeCommand('timedatectl set-timezone Europe/Paris; echo $?')).toBe('Failed to set time zone: Interactive authentication required.\n1');
    expect((await machine.executeCommand('timedatectl set-ntp false')).trim()).toBe('Failed to set ntp: Interactive authentication required.');
    expect((await machine.executeCommand('localectl set-keymap fr')).trim()).toBe('Failed to set keymap: Interactive authentication required.');
    expect(await machine.executeCommand('sudo timedatectl set-timezone Europe/Paris; cat /etc/timezone')).toBe('Europe/Paris');
  });

  it('set-time waits for the synchronization to be off', async () => {
    expect(await machine.executeCommand("sudo timedatectl set-time '2027-01-02 03:04:05'; echo $?")).toBe('Failed to set time: Automatic time synchronization is enabled\n1');
    await machine.executeCommand("sudo timedatectl set-ntp false; sudo timedatectl set-time '2027-01-02 03:04:05'");
    expect((await machine.executeCommand('date +%F')).trim()).toBe('2027-01-02');
  });

  it('WITNESS: looking needs no password', async () => {
    expect(await machine.executeCommand('systemctl is-active cron')).toBe('active');
  });

  it('WITNESS: sudo is not concerned', async () => {
    expect(await machine.executeCommand('sudo systemctl restart cron; echo $?')).toBe('0');
  });
});

describe('on a terminal the agent asks', () => {
  it('the right password lets the job run, and holds for this systemctl alone, the process polkit asked about', async () => {
    const { type, answer } = terminal();
    const before = await activeSince();
    const asked = await type('systemctl restart cron');
    expect(asked).toContain("==== AUTHENTICATING FOR org.freedesktop.systemd1.manage-units ===\nAuthentication is required to restart 'cron.service'.\nMultiple identities can be used for authentication:\n 1.  user\n");
    expect(await answer('admin')).toContain('==== AUTHENTICATION COMPLETE ===');
    expect(await activeSince()).not.toBe(before);
    expect(await type('systemctl stop cron')).toContain('AUTHENTICATING');
    expect(await machine.executeCommand('systemctl is-active cron')).toBe('active');
  });

  it('a wrong password is refused', async () => {
    const { type, answer } = terminal();
    await type('systemctl stop cron');
    const told = await answer('nope');
    expect(told).toContain('==== AUTHENTICATION FAILED ===');
    expect(told).toContain('Failed to stop cron.service: Access denied');
    expect(await machine.executeCommand('systemctl is-active cron')).toBe('active');
  });

  it('disable asks once: managing the unit files implies reloading the manager', async () => {
    const { type, answer } = terminal();
    await type('systemctl disable rsyslog');
    const told = await answer('admin');
    expect(told).not.toContain('org.freedesktop.systemd1.reload-daemon');
    expect(told).toContain('Removed /etc/systemd/system/multi-user.target.wants/rsyslog.service.');
  });

  it('the init script comes first: update-rc.d reloads the manager, then cannot rename the links of root', async () => {
    const { type, answer } = terminal();
    expect(await type('systemctl disable cron')).toContain('==== AUTHENTICATING FOR org.freedesktop.systemd1.reload-daemon ===');
    const told = await answer('admin');
    expect(told).not.toContain('manage-unit-files');
    expect(told).toContain('update-rc.d: error: Permission denied');
    expect(await machine.executeCommand('systemctl is-enabled cron')).toBe('enabled');
  });
});
