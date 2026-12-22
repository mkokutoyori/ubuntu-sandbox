/*
 * `apt list`, `apt list NAME`, `apt search`, `apt show` and `apt policy` answered with a usage line. The catalogue and the archive
 * were there (apt-cache, `apt list --installed`): the verbs now read them. `sudo -l` ended without a line end.
 *
 * Authority: apt 2.4, apt-private/private-output.cc (ListSingleVersion: `[upgradable from: …]`, `[installed,…]`), private-search.cc
 * and private-cmndline (`E: Invalid operation`).
 *
 * Measured against the commit before (b865a949d, in a worktree): 6 of the 7 cases fall. Passes either way:
 * `apt list --installed` (witness).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = (command: string): Promise<string> => server.executeCommand(command);

beforeAll(() => {
  server = new LinuxServer('linux-server', 'S', 0, 0);
  server.powerOn();
});

describe('apt', () => {
  it('list names what is installed, what can be upgraded and what is only in the archive', async () => {
    const lines = (await run('apt list')).split('\n');
    expect(lines[0]).toBe('Listing... Done');
    expect(lines).toContainEqual(expect.stringMatching(/^apache2\/jammy-updates,jammy-security \S+ amd64 \[upgradable from: 2\.4\.52-1ubuntu4\]$/));
    expect(lines).toContainEqual(expect.stringMatching(/^at\/jammy,now \S+ amd64 \[installed\]$/));
    expect(lines).toContain('fail2ban/jammy 0.11.2-6 all');
  });
  it('list takes patterns', async () => {
    expect((await run("apt list 'fail*'")).split('\n')).toEqual(['Listing... Done', 'fail2ban/jammy 0.11.2-6 all']);
  });
  it('search shows the summary under the package', async () => {
    expect(await run('apt search fail2ban')).toBe('Sorting... Done\nFull Text Search... Done\nfail2ban/jammy 0.11.2-6 all\n  ban hosts that cause multiple authentication errors\n');
  });
  it('show and policy answer as apt-cache', async () => {
    expect(await run('apt show nginx')).toBe(await run('apt-cache show nginx'));
    expect(await run('apt policy nginx')).toBe(await run('apt-cache policy nginx'));
  });
  it('refuses a verb it does not know', async () => {
    expect(await run('apt-get list; echo $?')).toBe('E: Invalid operation list\n100');
  });
  it('witness: list --installed', async () => {
    expect(await run('apt list --installed')).toMatch(/^Listing\.\.\. Done\n(?:.*\n)*apache2\/jammy,now 2\.4\.52-1ubuntu4 amd64 \[installed,upgradable to: /);
  });
});

describe('sudo -l', () => {
  it('ends its last line', async () => {
    expect(await run('sudo -l; echo fin')).toMatch(/\n {4}.*ALL\nfin$/);
  });
});
