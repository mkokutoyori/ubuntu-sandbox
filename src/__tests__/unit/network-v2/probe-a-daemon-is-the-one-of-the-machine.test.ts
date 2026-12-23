/**
 * What a program leaves in the machine is still there for the next program.
 *
 * Measured before: each command received its own view of the machine, and
 * two programs kept their state under that view: hostnamed logged again a
 * name already set, and `macchanger -r` drew the same address every time.
 *
 * Discrimination (worktree of the parent commit): 2 of the 3 cases fall.
 * The witness passes either way.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = (command: string): Promise<string> => server.executeCommand(command);

beforeEach(() => {
  server = new LinuxServer('linux-server', 'vm', 0, 0);
});

describe('two commands meet the same machine', () => {
  it('hostnamed does not log a name already set', async () => {
    await run('hostnamectl hostname clinic');
    await run('hostnamectl hostname clinic');
    expect(await run("journalctl -u systemd-hostnamed --no-pager -o cat | grep -c 'Hostname set to <clinic>'")).toBe('1');
  });

  it('macchanger -r does not draw the same address twice', async () => {
    const drawn = async (): Promise<string> => /New MAC: +(\S+)/.exec(await run('macchanger -r eth0'))?.[1] ?? '';
    const first = await drawn();
    expect(first).toMatch(/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/);
    expect(await drawn()).not.toBe(first);
  });

  it('WITNESS: a file written by one is read by the other', async () => {
    await run('hostnamectl hostname clinic');
    expect(await run('cat /etc/hostname')).toBe('clinic');
  });
});
