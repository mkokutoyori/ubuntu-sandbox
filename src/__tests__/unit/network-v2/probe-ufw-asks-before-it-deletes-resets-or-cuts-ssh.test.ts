/*
 * ufw 0.36.1 (ufw_0.36.1-4ubuntu0.1, Ubuntu 22.04) asks before three commands, as
 * ufw/frontend.py does: `delete NUM` prints "Deleting:\n <rule>\nProceed with operation
 * (y|n)? " (delete_rule), `reset` prints "Resetting all rules to installed defaults. …"
 * word-wrapped at 75 columns (reset, util.wrap_text), and `enable` asks "Command may
 * disrupt existing ssh connections. …" only when an ancestor of the process is sshd
 * (continue_under_ssh, util.under_ssh). Each reads one line of standard input and
 * answers "Aborted" unless it is y or yes; `--force` / `-f` (parser.py parse_command)
 * skips the question. `delete NUM` removes that one rule, not its IPv6 twin
 * (set_rule on the rule's own ip_version). `reset` renames the six *.rules files to
 * <file>.<%Y%m%d_%H%M%S> and copies /usr/share/ufw/iptables back, leaving
 * /etc/default/ufw alone (backend_iptables.reset). `show added` prints each rule's
 * get_command (parser.py UFWCommandRule.get_command) once, "(None)" when empty.
 *
 * Measured with `git stash push -u -- src/network`: 11 of 14 cases fall before the fix.
 * Witnesses passing either way: "enable at the console does not ask" (no sshd ancestor,
 * and the old code never asked), "an out-of-range number is refused before any
 * question" (the old code already gave delete_rule's error) and "show added prints the
 * extended form" (the old renderer already wrote the same words for that rule).
 */
import { describe, it, expect } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask } from '@/network/core/types';

function lab(): { client: LinuxPC; server: LinuxServer } {
  const client = new LinuxPC('CLI');
  const server = new LinuxServer('linux-server', 'SRV');
  const sw = new CiscoSwitch('switch-cisco', 'SW', 4);
  client.powerOn();
  server.powerOn();
  new Cable('a').connect(client.getPort('eth0')!, sw.getPort('FastEthernet0/1')!);
  new Cable('b').connect(server.getPort('eth0')!, sw.getPort('FastEthernet0/2')!);
  const mask = new SubnetMask('255.255.255.0');
  client.getPort('eth0')!.configureIP(new IPAddress('10.0.0.1'), mask);
  server.getPort('eth0')!.configureIP(new IPAddress('10.0.0.2'), mask);
  return { client, server };
}

async function twoRules(server: LinuxServer): Promise<void> {
  await server.executeCommand('ufw allow 21/tcp');
  await server.executeCommand('ufw allow 80/tcp');
}

const STAMP = /^\d{8}_\d{6}$/;

describe('ufw asks before it deletes, resets or cuts ssh', () => {
  it('delete NUM answered y removes that rule only, after the question', async () => {
    const { server } = lab();
    await twoRules(server);
    expect(await server.executeCommand('echo y | ufw delete 1'))
      .toBe('Deleting:\n allow 21/tcp\nProceed with operation (y|n)? Rules updated');
    const added = await server.executeCommand('ufw show added');
    expect(added).toBe("Added user rules (see 'ufw status' for running firewall):\nufw allow 80/tcp\nufw allow 21/tcp");
  });

  it('delete NUM keeps the IPv6 twin of the rule it removes', async () => {
    const { server } = lab();
    await twoRules(server);
    await server.executeCommand('ufw enable');
    await server.executeCommand('ufw --force delete 1');
    const status = await server.executeCommand('ufw status numbered');
    expect(status).toMatch(/\[ 1\] 80\/tcp\s+ALLOW IN\s+Anywhere\s*\n\[ 2\] 21\/tcp \(v6\)\s+ALLOW IN\s+Anywhere \(v6\)/);
  });

  it('delete NUM with no answer on standard input is aborted and deletes nothing', async () => {
    const { server } = lab();
    await twoRules(server);
    expect(await server.executeCommand('ufw delete 1 < /dev/null'))
      .toBe('Deleting:\n allow 21/tcp\nProceed with operation (y|n)? Aborted');
    expect(await server.executeCommand('ufw show added')).toContain('ufw allow 21/tcp');
  });

  it('delete NUM answered n is aborted', async () => {
    const { server } = lab();
    await twoRules(server);
    expect(await server.executeCommand('echo n | ufw delete 2')).toMatch(/\? Aborted$/);
  });

  it('--force deletes without asking, and the live message names the IPv6 rule', async () => {
    const { server } = lab();
    await twoRules(server);
    await server.executeCommand('ufw enable');
    expect(await server.executeCommand('ufw --force delete 1')).toBe('Rule deleted');
    expect(await server.executeCommand('ufw -f delete 2')).toBe('Rule deleted (v6)');
  });

  it('an out-of-range number is refused before any question', async () => {
    const { server } = lab();
    await twoRules(server);
    expect(await server.executeCommand('ufw delete 9')).toBe("ERROR: Could not find rule '9'");
  });

  it('the terminal asks the question and runs the deletion forced', async () => {
    const { server } = lab();
    await twoRules(server);
    const plan = server.interactionPlanFor('ufw delete 1', { currentUser: 'root', currentUid: 0 });
    expect(plan?.steps.slice(0, 2).map((step) => (step.kind === 'output' ? step.lines : step.kind === 'text' ? step.prompt : step.kind)))
      .toEqual([['Deleting:', ' allow 21/tcp'], 'Proceed with operation (y|n)? ']);
  });

  it('through sudo the terminal asks the password, then the question', async () => {
    const pc = new LinuxPC('linux-pc', 'PC1');
    await pc.executeCommand('sudo ufw allow 21/tcp');
    const plan = pc.interactionPlanFor('sudo ufw delete 1', { currentUser: 'user', currentUid: 1000 });
    expect(plan?.steps.map((step) => step.kind)).toEqual(['password', 'output', 'text', 'run']);
  });

  it('show added says (None) when there is no rule', async () => {
    const { server } = lab();
    expect(await server.executeCommand('ufw show added'))
      .toBe("Added user rules (see 'ufw status' for running firewall):\n(None)");
  });

  it('show added prints the extended form', async () => {
    const { server } = lab();
    await server.executeCommand('ufw allow from 192.168.10.0/24 to any port 22 proto tcp');
    expect(await server.executeCommand('ufw show added'))
      .toBe("Added user rules (see 'ufw status' for running firewall):\nufw allow from 192.168.10.0/24 to any port 22 proto tcp");
  });

  it('reset answered y backs the six files up and puts the packaged ones back', async () => {
    const { server } = lab();
    await twoRules(server);
    await server.executeCommand('ufw enable');
    const out = await server.executeCommand('echo y | ufw reset');
    const lines = out.split('\n');
    expect(lines[0]).toMatch(/^Resetting all rules to installed defaults\. Proceed with operation \(y\|n\)\? Backing up 'user\.rules' to '\/etc\/ufw\/user\.rules\.\d{8}_\d{6}'$/);
    const names = lines.map((line) => /Backing up '([^']+)' to '\/etc\/ufw\/\1\.(\d{8}_\d{6})'/.exec(line)).filter((m) => m !== null);
    expect(names.map((m) => m![1])).toEqual(['user.rules', 'before.rules', 'after.rules', 'user6.rules', 'before6.rules', 'after6.rules']);
    expect(names[0]![2]).toMatch(STAMP);
    expect(await server.executeCommand('cat /etc/ufw/user.rules')).toBe(await server.executeCommand('cat /usr/share/ufw/iptables/user.rules'));
    expect(await server.executeCommand('ufw status')).toBe('Status: inactive');
  });

  it('reset leaves the default policies of /etc/default/ufw alone', async () => {
    const { server } = lab();
    await server.executeCommand('ufw default allow incoming');
    await server.executeCommand('echo y | ufw reset');
    expect(await server.executeCommand('grep ^DEFAULT_INPUT_POLICY /etc/default/ufw')).toBe('DEFAULT_INPUT_POLICY="ACCEPT"');
  });

  it('enable at the console does not ask', async () => {
    const { server } = lab();
    expect(await server.executeCommand('ufw enable < /dev/null')).toBe('Firewall is active and enabled on system startup');
  });

  it('enable through ssh asks, and reset through ssh warns about ssh in a 75-column wrap', async () => {
    const { client, server } = lab();
    await server.executeCommand('useradd -m -s /bin/bash alice');
    await server.executeCommand('echo "alice:alicepw" | chpasswd');
    await server.executeCommand("echo 'alice ALL=(ALL) NOPASSWD:ALL' > /etc/sudoers.d/alice");
    const ssh = 'sshpass -p alicepw ssh -o StrictHostKeyChecking=no alice@10.0.0.2';
    const remote = async (command: string): Promise<string> =>
      (await client.executeCommand(`${ssh} "${command}" 2>/dev/null`)).replace(/^Warning: Permanently added .*\n/, '');
    expect(await remote('sudo ufw enable < /dev/null'))
      .toBe('Command may disrupt existing ssh connections. Proceed with operation (y|n)? Aborted');
    expect(await remote('sudo ufw reset < /dev/null'))
      .toBe('Resetting all rules to installed defaults. This may disrupt existing ssh\nconnections. Proceed with operation (y|n)? Aborted');
  });
});
