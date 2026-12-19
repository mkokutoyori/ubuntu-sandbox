/**
 * Fail2banAgent: the sshd jail counts the auth.log lines its filter matches, the way fail2ban 0.11.2 does (filter.d/sshd.conf in
 * normal mode, failmanager.py tickets, action.d/iptables-multiport.conf). Rewritten when the agent moved from the SSH bus events to
 * the log lines: the cases are the same, the failures are fed as the lines sshd writes. The first case is the witness: same lab, it
 * proves the ban falls on the maxretry-th failure and that the REJECT rule is set.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { Fail2banAgent, DEFAULT_FAIL2BAN_SSHD_JAIL } from '@/network/protocols/ssh/security/Fail2banAgent';
import { VirtualTimeScheduler } from '@/events/Scheduler';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function syslogStamp(at: number): string {
  const d = new Date(at);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${MONTHS[d.getUTCMonth()]} ${String(d.getUTCDate()).padStart(2, ' ')} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

interface Lab {
  readonly agent: Fail2banAgent;
  readonly scheduler: VirtualTimeScheduler;
  readonly iptables: string[][];
  readonly log: string[];
  setActive(active: boolean): void;
  fail(ip: string): void;
  append(line: string): void;
}

const BAN = (ip: string): string[] => ['-w', '-I', 'f2b-sshd', '1', '-s', ip, '-j', 'REJECT', '--reject-with', 'icmp-port-unreachable'];

function build(jail = { ...DEFAULT_FAIL2BAN_SSHD_JAIL, maxretry: 3, findtimeSeconds: 60, bantimeSeconds: 120 }): Lab {
  const scheduler = new VirtualTimeScheduler();
  const iptables: string[][] = [];
  const log: string[] = [];
  const chains = new Set<string>();
  const files = new Map<string, string>();
  const listeners = new Map<string, Array<() => void>>();
  let active = true;
  let pid = 100;
  const agent = new Fail2banAgent(
    {
      execute: (args) => {
        iptables.push(args);
        if (args[1] === '-N') chains.add(args[2]);
        return { exitCode: 0 };
      },
      hasChain: (name) => chains.has(name),
    },
    { appendLog: (line) => { log.push(line); } },
    {
      jail, isActive: () => active, scheduler, clock: () => scheduler.now(),
      logs: {
        read: (path) => files.get(path) ?? null,
        onWrite: (path, listener) => {
          listeners.set(path, [...(listeners.get(path) ?? []), listener]);
          return () => undefined;
        },
      },
    },
  );
  const append = (line: string): void => {
    files.set('/var/log/auth.log', `${files.get('/var/log/auth.log') ?? ''}${line}\n`);
    for (const listener of listeners.get('/var/log/auth.log') ?? []) listener();
  };
  return {
    agent, scheduler, iptables, log, append,
    setActive: (value) => { active = value; },
    fail: (ip) => {
      pid += 1;
      append(`${syslogStamp(scheduler.now())} srv sshd[${pid}]: Failed password for bob from ${ip} port 4242 ssh2`);
    },
  };
}

describe('Fail2banAgent counts the failures its filter finds', () => {
  let lab: Lab;
  beforeEach(() => { lab = build(); });

  it('bans the address on the maxretry-th failure and not before (witness)', () => {
    lab.fail('10.0.0.9');
    lab.fail('10.0.0.9');
    expect(lab.agent.bannedIps()).toEqual([]);
    lab.fail('10.0.0.9');
    expect(lab.agent.bannedIps()).toEqual(['10.0.0.9']);
    expect(lab.iptables).toContainEqual(BAN('10.0.0.9'));
  });

  it('writes one Found line per failure, then the Ban', () => {
    for (let i = 0; i < 3; i += 1) lab.fail('10.0.0.9');
    expect(lab.log.filter((line) => /fail2ban\.filter {9}\[1717\]: INFO {4}\[sshd\] Found 10\.0\.0\.9 - 1970-01-01 00:00:00$/.test(line))).toHaveLength(3);
    expect(lab.log[lab.log.length - 1]).toMatch(/fail2ban\.actions {8}\[1717\]: NOTICE {2}\[sshd\] Ban 10\.0\.0\.9$/);
  });

  it('counts each address on its own', () => {
    lab.fail('10.0.0.9');
    lab.fail('10.0.0.8');
    lab.fail('10.0.0.9');
    lab.fail('10.0.0.8');
    expect(lab.agent.bannedIps()).toEqual([]);
    lab.fail('10.0.0.9');
    expect(lab.agent.bannedIps()).toEqual(['10.0.0.9']);
  });

  it('forgets failures older than findtime', () => {
    lab.fail('10.0.0.9');
    lab.fail('10.0.0.9');
    lab.scheduler.advance(61_000);
    lab.fail('10.0.0.9');
    expect(lab.agent.bannedIps()).toEqual([]);
  });

  it('sees nothing while the fail2ban service is not running', () => {
    lab.setActive(false);
    for (let i = 0; i < 5; i += 1) lab.fail('10.0.0.9');
    expect(lab.agent.bannedIps()).toEqual([]);
    expect(lab.log).toEqual([]);
    expect(lab.iptables).toEqual([]);
  });

  it('lifts the ban by itself after bantime and removes the rule', () => {
    for (let i = 0; i < 3; i += 1) lab.fail('10.0.0.9');
    lab.scheduler.advance(119_000);
    expect(lab.agent.bannedIps()).toEqual(['10.0.0.9']);
    lab.scheduler.advance(2_000);
    expect(lab.agent.bannedIps()).toEqual([]);
    expect(lab.iptables).toContainEqual(['-w', '-D', 'f2b-sshd', '-s', '10.0.0.9', '-j', 'REJECT', '--reject-with', 'icmp-port-unreachable']);
    expect(lab.log[lab.log.length - 1]).toContain('[sshd] Unban 10.0.0.9');
  });

  it('forceUnban lifts a ban at once and says whether there was one', () => {
    for (let i = 0; i < 3; i += 1) lab.fail('10.0.0.9');
    expect(lab.agent.forceUnban('10.0.0.9')).toBe(true);
    expect(lab.agent.forceUnban('10.0.0.9')).toBe(false);
    expect(lab.agent.bannedIps()).toEqual([]);
  });

  it('counts every failure it saw, banned or not', () => {
    lab.fail('10.0.0.9');
    lab.fail('10.0.0.8');
    expect(lab.agent.totalFailed()).toBe(2);
    expect(lab.agent.currentlyFailed()).toBe(2);
  });

  it('reports the jail bantime, not the length of the last ban', () => {
    expect(lab.agent.bantimeSeconds()).toBe(120);
  });

  it('creates the jail chain once and jumps INPUT traffic for the port into it', () => {
    for (let i = 0; i < 3; i += 1) lab.fail('10.0.0.9');
    for (let i = 0; i < 3; i += 1) lab.fail('10.0.0.8');
    expect(lab.iptables.filter((args) => args[1] === '-N')).toHaveLength(1);
    expect(lab.iptables).toContainEqual(['-w', '-I', 'INPUT', '-p', 'tcp', '-m', 'multiport', '--dports', 'ssh', '-j', 'f2b-sshd']);
  });

  it('does not count a publickey refusal of a valid user, nor the close of the connection', () => {
    for (let i = 0; i < 5; i += 1) {
      lab.append(`${syslogStamp(lab.scheduler.now())} srv sshd[${200 + i}]: Failed publickey for bob from 10.0.0.7 port 4242 ssh2: ED25519 SHA256:abc`);
      lab.append(`${syslogStamp(lab.scheduler.now())} srv sshd[${200 + i}]: Connection closed by authenticating user bob 10.0.0.7 port 4242 [preauth]`);
    }
    expect(lab.agent.bannedIps()).toEqual([]);
    expect(lab.agent.totalFailed()).toBe(0);
  });
});
