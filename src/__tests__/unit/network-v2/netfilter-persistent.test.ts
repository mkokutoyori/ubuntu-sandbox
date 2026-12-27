/**
 * netfilter-persistent — PRD-Iptables-UFW.md §2.1 items B.5/B.6 (Phase 7).
 *
 * Raw `iptables -A ...` rules configured outside of `ufw` survive a reboot
 * only through the jammy packages `iptables-persistent` and
 * `netfilter-persistent` 1.0.16, which are not installed on a fresh Ubuntu
 * server: `apt install iptables-persistent` lays down their own scripts
 * (`/usr/sbin/netfilter-persistent`, `plugins.d/15-ip4tables`,
 * `25-ip6tables`), which the bash interpreter runs as they are, and the
 * unit's start runs `netfilter-persistent start`. This file once pinned a
 * stand-in preinstalled on every machine (with its own `Saving netfilter
 * rules...` texts) and `ufw` writing `/etc/iptables/rules.v4` on every
 * change; neither exists on a real machine, ufw keeps its rules in
 * `/etc/ufw/user.rules`.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

describe('netfilter-persistent', () => {
  let server: LinuxServer;

  beforeEach(async () => {
    server = new LinuxServer('linux-server', 'SRV1');
    await server.executeCommand('apt install -y iptables-persistent');
  });

  describe('ufw keeps its own files', () => {
    it('a ufw action writes /etc/ufw/user.rules and leaves /etc/iptables/rules.v4 alone', async () => {
      const before = await server.executeCommand('cat /etc/iptables/rules.v4');
      await server.executeCommand('ufw allow 22/tcp');

      expect(await server.executeCommand('cat /etc/ufw/user.rules')).toContain('--dport 22');
      expect(await server.executeCommand('cat /etc/iptables/rules.v4')).toBe(before);
    });

    it('rules.v6 is written from the live ip6tables engine by netfilter-persistent save', async () => {
      await server.executeCommand('ip6tables -A INPUT -p tcp --dport 8080 -j ACCEPT');
      await server.executeCommand('netfilter-persistent save');

      const v6 = await server.executeCommand('cat /etc/iptables/rules.v6');
      expect(v6).toContain('8080');
    });
  });

  describe('netfilter-persistent save|reload|flush', () => {
    it('save dumps the current live iptables/ip6tables rule sets to disk', async () => {
      await server.executeCommand('iptables -A INPUT -p tcp --dport 9999 -j ACCEPT');
      await server.executeCommand('ip6tables -A INPUT -p tcp --dport 8888 -j ACCEPT');

      const out = await server.executeCommand('netfilter-persistent save');
      expect(out.split('\n')).toEqual([
        'run-parts: executing /usr/share/netfilter-persistent/plugins.d/15-ip4tables save',
        'run-parts: executing /usr/share/netfilter-persistent/plugins.d/25-ip6tables save',
      ]);

      const v4 = await server.executeCommand('cat /etc/iptables/rules.v4');
      const v6 = await server.executeCommand('cat /etc/iptables/rules.v6');
      expect(v4).toContain('9999');
      expect(v6).toContain('8888');
    });

    it('reload restores rules from disk into the live engines', async () => {
      await server.executeCommand('iptables -A INPUT -p tcp --dport 7000 -j ACCEPT');
      await server.executeCommand('netfilter-persistent save');

      // Simulate the rule having been lost from the live engine (e.g. a
      // stray flush) while the persisted file still has it.
      await server.executeCommand('iptables -F INPUT');
      let listing = await server.executeCommand('iptables -L INPUT -n');
      expect(listing).not.toContain('7000');

      const out = await server.executeCommand('netfilter-persistent reload');
      expect(out).toContain('run-parts: executing /usr/share/netfilter-persistent/plugins.d/15-ip4tables start');

      listing = await server.executeCommand('iptables -L INPUT -n');
      expect(listing).toContain('7000');
    });

    it('flush clears the live rule sets in both address families', async () => {
      await server.executeCommand('iptables -A INPUT -p tcp --dport 6000 -j ACCEPT');
      await server.executeCommand('ip6tables -A INPUT -p tcp --dport 6001 -j ACCEPT');

      const out = await server.executeCommand('netfilter-persistent flush');
      expect(out).toContain('run-parts: executing /usr/share/netfilter-persistent/plugins.d/15-ip4tables flush');

      const v4 = await server.executeCommand('iptables -L INPUT -n');
      const v6 = await server.executeCommand('ip6tables -L INPUT -n');
      expect(v4).not.toContain('6000');
      expect(v6).not.toContain('6001');
    });

    it('answers an unknown subcommand with its usage line, and exit status 0 as its script does', async () => {
      const out = await server.executeCommand('netfilter-persistent bogus; echo "status $?"');
      expect(out).toBe('Usage: /usr/sbin/netfilter-persistent (start|stop|restart|reload|flush|save)\nstatus 0');
    });
  });

  describe('reboot persistence for raw rules configured outside ufw', () => {
    it('a raw iptables rule set with netfilter-persistent survives a reboot', async () => {
      await server.executeCommand('iptables -A INPUT -p tcp --dport 5000 -j ACCEPT');
      await server.executeCommand('netfilter-persistent save');

      await server.executeCommand('reboot');

      const listing = await server.executeCommand('iptables -L INPUT -n');
      expect(listing).toMatch(/ACCEPT.*dpt:5000/);
    });

    it('a raw ip6tables rule set with netfilter-persistent survives a reboot', async () => {
      await server.executeCommand('ip6tables -A INPUT -p tcp --dport 5001 -j ACCEPT');
      await server.executeCommand('netfilter-persistent save');

      await server.executeCommand('reboot');

      const listing = await server.executeCommand('ip6tables -L INPUT -n');
      expect(listing).toMatch(/ACCEPT.*dpt:5001/);
    });

    it('a raw rule never saved does not survive a reboot (matches real iptables non-persistence without the package)', async () => {
      await server.executeCommand('iptables -A INPUT -p tcp --dport 5555 -j ACCEPT');
      // No `netfilter-persistent save` — nothing was ever written to disk.

      await server.executeCommand('reboot');

      const listing = await server.executeCommand('iptables -L INPUT -n');
      expect(listing).not.toContain('5555');
    });
  });

  describe('systemd coherence', () => {
    it('systemctl status netfilter-persistent reports active once the package is installed, and after a reboot', async () => {
      expect(await server.executeCommand('systemctl is-active netfilter-persistent')).toBe('active');
      await server.executeCommand('reboot');
      expect(await server.executeCommand('systemctl is-active netfilter-persistent')).toBe('active');
    });

    it('a fresh server has neither the command nor the unit', async () => {
      const fresh = new LinuxServer('linux-server', 'SRV2');
      expect(await fresh.executeCommand('netfilter-persistent save')).toBe('-bash: netfilter-persistent: command not found');
      expect(await fresh.executeCommand('systemctl status netfilter-persistent')).toBe('Unit netfilter-persistent.service could not be found.');
    });

    it('systemctl restart netfilter-persistent reloads the saved rule set into the live engine', async () => {
      await server.executeCommand('iptables -A INPUT -p tcp --dport 4000 -j ACCEPT');
      await server.executeCommand('netfilter-persistent save');
      await server.executeCommand('iptables -F INPUT');

      await server.executeCommand('systemctl restart netfilter-persistent');

      const listing = await server.executeCommand('iptables -L INPUT -n');
      expect(listing).toMatch(/ACCEPT.*dpt:4000/);
    });
  });
});
