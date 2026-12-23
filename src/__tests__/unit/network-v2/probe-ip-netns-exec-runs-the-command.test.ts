/**
 * Probe: `ip netns exec NAME cmd ...` runs cmd inside the namespace as iproute2 does.
 *
 * Authority: iproute2 6.1.0 (Debian 6.1.0-3, the release Ubuntu 24.04 ships), read from sources.debian.org:
 * ip/ipnetns.c (do_netns: invalid_name, the verb order resolved with matches(), usage(), netns_exec:
 * "No netns name specified", "No command specified", "ip must return the status of the child"),
 * lib/exec.c (cmd_exec: setup then execvp, "exec of \"%s\" failed: %s" and _exit(1)), lib/namespace.c
 * (netns_switch: "Cannot open network namespace \"%s\": %s"), lib/utils.c (matches), ip/ip.c (do_cmd negates
 * the verb's status, so -1 exits 255).
 *
 * Measured before the fix: every exec answered `[object Promise]` (the two async bridges preferred
 * runWithStatusSync, which stringified the Promise of the nested run), the inner command lost its options and
 * its quoting (`ip -V` ran as `ip`, `echo "a  b" c` printed `a b c`), a pipe never reached it (`ip` is a
 * command that never reads stdin), its status was not returned, and the missing-argument, invalid-name and
 * help texts were invented. sshpass, the other wrapper that dispatches an inner argv, dropped a pipe the same
 * way: the inner dispatch reads piped content as a trailing word, which neither re-appended. 16 of the 17
 * cases fall on the base; only the WITNESS (add then list) passes either way.
 */
import { describe, it, expect } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';

async function machineWithNamespace(): Promise<LinuxPC> {
  const pc = new LinuxPC('PC1', 0, 0);
  await pc.executeCommand('sudo ifconfig eth0 10.0.0.1 netmask 255.255.255.0');
  await pc.executeCommand('sudo ip netns add ns1');
  return pc;
}

describe('sudo ip netns exec runs the command inside the namespace', () => {
  it('WITNESS: a namespace added is listed', async () => {
    const pc = await machineWithNamespace();
    expect(await pc.executeCommand('ip netns list')).toBe('ns1');
  });

  it('the nested command answers, not a Promise', async () => {
    const pc = await machineWithNamespace();
    expect(await pc.executeCommand('sudo ip netns exec ns1 ip route add 192.168.10.0/24 via 10.0.0.253; echo rc=$?')).toBe('rc=0');
    expect(await pc.executeCommand('sudo ip netns exec ns1 ip route show')).toContain('192.168.10.0/24');
    expect(await pc.executeCommand('ip route show')).not.toContain('192.168.10.0/24');
  });

  it('the status of ip is the status of the child', async () => {
    const pc = await machineWithNamespace();
    expect(await pc.executeCommand('sudo ip netns exec ns1 sh -c "exit 3"; echo rc=$?')).toBe('rc=3');
  });

  it('the child receives its argv word for word', async () => {
    const pc = await machineWithNamespace();
    expect(await pc.executeCommand('sudo ip netns exec ns1 echo "a  b" c')).toBe('a  b c');
  });

  it('the options of the child stay the child\'s', async () => {
    const pc = await machineWithNamespace();
    expect(await pc.executeCommand('sudo ip netns exec ns1 ls -d /tmp')).toBe('/tmp');
  });

  it('a pipe reaches the child', async () => {
    const pc = await machineWithNamespace();
    expect(await pc.executeCommand('printf "b\\na\\n" | sudo ip netns exec ns1 sort')).toBe('a\nb');
  });

  it('a command substitution captures the child', async () => {
    const pc = await machineWithNamespace();
    expect(await pc.executeCommand('x=$(sudo ip netns exec ns1 echo inner); echo "[$x]"')).toBe('[inner]');
  });

  it('exec is reached by abbreviation, as matches() resolves it', async () => {
    const pc = await machineWithNamespace();
    expect(await pc.executeCommand('ip netns e ns1 echo hi')).toBe('hi');
  });

  it('an unknown namespace is refused on stderr with status 255', async () => {
    const pc = await machineWithNamespace();
    expect(await pc.executeCommand('sudo ip netns exec nope true')).toBe('Cannot open network namespace "nope": No such file or directory');
    expect(await pc.executeCommand('sudo ip netns exec nope true 2>/dev/null; echo rc=$?')).toBe('rc=255');
  });

  it('a program that cannot be executed fails as execvp does, status 1', async () => {
    const pc = await machineWithNamespace();
    expect(await pc.executeCommand('sudo ip netns exec ns1 /nonexistent; echo rc=$?')).toBe('exec of "/nonexistent" failed: No such file or directory\nrc=1');
  });

  it('exec without a command', async () => {
    const pc = await machineWithNamespace();
    expect(await pc.executeCommand('sudo ip netns exec ns1; echo rc=$?')).toBe('No command specified\nrc=255');
  });

  it('exec without a namespace', async () => {
    const pc = await machineWithNamespace();
    expect(await pc.executeCommand('sudo ip netns exec; echo rc=$?')).toBe('No netns name specified\nrc=255');
  });

  it('add without a name', async () => {
    const pc = await machineWithNamespace();
    expect(await pc.executeCommand('sudo ip netns add; echo rc=$?')).toBe('No netns name specified\nrc=255');
  });

  it('a name holding a slash is invalid', async () => {
    const pc = await machineWithNamespace();
    expect(await pc.executeCommand('sudo ip netns add a/b; echo rc=$?')).toBe('Invalid netns name "a/b"\nrc=255');
  });

  it('adding an existing namespace fails with status 255', async () => {
    const pc = await machineWithNamespace();
    expect(await pc.executeCommand('sudo ip netns add ns1; echo rc=$?')).toBe('Cannot create namespace file "/var/run/netns/ns1": File exists\nrc=255');
  });

  it('help prints the usage of ipnetns.c and exits 255', async () => {
    const pc = await machineWithNamespace();
    const lines = (await pc.executeCommand('ip netns help; echo rc=$?')).split('\n');
    expect(lines[0]).toBe('Usage:\tip netns list');
    expect(lines[7]).toBe('\tip [-all] netns exec [NAME] cmd ...');
    expect(lines[10]).toBe('NETNSID := auto | POSITIVE-INT');
    expect(lines[11]).toBe('rc=255');
  });

  it('sshpass hands a pipe to a command that is not ssh', async () => {
    const pc = await machineWithNamespace();
    expect(await pc.executeCommand('echo piped | sshpass -p pw cat')).toBe('piped');
  });
});
