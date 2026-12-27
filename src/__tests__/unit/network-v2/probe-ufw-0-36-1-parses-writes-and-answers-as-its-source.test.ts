/**
 * ufw, ported from ufw 0.36.1 (/usr/lib/python3/dist-packages/ufw/{parser,
 * common,applications,util,backend,backend_iptables,frontend}.py and
 * /lib/ufw/ufw-init, ufw-init-functions of the jammy package), the programs
 * iptables-restore from iptables 1.8.7 (iptables/xtables-restore.c).
 *
 * Run on the tree before the port: 12 of 15 cases fall. "WITNESS", "asks
 * before it deletes a number" and "keeps the answers it had" pass either way:
 * the replaced class already asked that question and gave those answers.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { MACAddress, resetCounters } from '@/network/core/types';

let server: LinuxServer;
const run = async (command: string): Promise<string> => (await server.executeCommand(command)).replace(/\n$/, '');
const TABLE = ['', 'To                         Action      From', '--                         ------      ----'];

beforeEach(() => {
  resetCounters();
  MACAddress.resetCounter();
  server = new LinuxServer('linux-server', 'SRV1');
});

describe('ufw 0.36.1', () => {
  it('WITNESS: a rule lets the port in once the firewall is active', async () => {
    await run('ufw allow 22/tcp');
    expect(await run('ufw enable')).toBe('Firewall is active and enabled on system startup');
    expect(await run('iptables -S ufw-user-input')).toBe('-N ufw-user-input\n-A ufw-user-input -p tcp -m tcp --dport 22 -j ACCEPT');
  });

  it('writes user.rules as _write_rules does, tuples and limit chains included', async () => {
    await run("ufw limit 22/tcp comment 'admin only'");
    await run('ufw route allow in on eth0 out on eth1 to 10.0.0.5 port 443 proto tcp');
    await run('ufw allow log 53');
    const text = await run('cat /etc/ufw/user.rules');
    expect(text.slice(text.indexOf('### RULES'), text.indexOf('### LOGGING')).split('\n')).toEqual([
      '### RULES ###', '',
      '### tuple ### limit tcp 22 0.0.0.0/0 any 0.0.0.0/0 in comment=61646d696e206f6e6c79',
      '-A ufw-user-input -p tcp --dport 22 -m conntrack --ctstate NEW -m recent --set',
      '-A ufw-user-input -p tcp --dport 22 -m conntrack --ctstate NEW -m recent --update --seconds 30 --hitcount 6 -j ufw-user-limit',
      '-A ufw-user-input -p tcp --dport 22 -j ufw-user-limit-accept', '',
      '### tuple ### route:allow tcp 443 10.0.0.5 any 0.0.0.0/0 in_eth0!out_eth1',
      '-A ufw-user-forward -i eth0 -o eth1 -p tcp -d 10.0.0.5 --dport 443 -j ACCEPT', '',
      '### tuple ### allow_log any 53 0.0.0.0/0 any 0.0.0.0/0 in',
      ...['tcp', 'udp'].flatMap((protocol) => [
        `-A ufw-user-logging-input -p ${protocol} --dport 53 -m conntrack --ctstate NEW -m limit --limit 3/min --limit-burst 10 -j LOG --log-prefix "[UFW ALLOW] "`,
        `-A ufw-user-logging-input -p ${protocol} --dport 53 -j RETURN`,
        `-A ufw-user-input -p ${protocol} --dport 53 -j ufw-user-logging-input`,
        `-A ufw-user-input -p ${protocol} --dport 53 -j ACCEPT`,
      ]),
      '', '### END RULES ###', '', '',
    ]);
    expect(text.slice(text.indexOf('### RATE'))).toBe([
      '### RATE LIMITING ###', '-A ufw-user-limit -m limit --limit 3/minute -j LOG --log-prefix "[UFW LIMIT BLOCK] "',
      '-A ufw-user-limit -j REJECT', '-A ufw-user-limit-accept -j ACCEPT', '### END RATE LIMITING ###', 'COMMIT',
    ].join('\n'));
  });

  it('reads its rules back from the file, and says which tuples it skips', async () => {
    await run(`sed -i 's/^### RULES ###/### RULES ###\\n\\n### tuple ### deny tcp 23 0.0.0.0\\/0 any 0.0.0.0\\/0 in\\n### tuple ### deny tcp\\n### tuple ### deny tcp 99999 0.0.0.0\\/0 any 0.0.0.0\\/0 in/' /etc/ufw/user.rules`);
    expect(await run('ufw show added')).toBe([
      'WARN: Skipping malformed tuple (bad length): deny tcp', '',
      'WARN: Skipping malformed tuple: deny tcp 99999 0.0.0.0/0 any 0.0.0.0/0 in', '',
      "Added user rules (see 'ufw status' for running firewall):", 'ufw deny 23/tcp',
    ].join('\n'));
  });

  it('shows the plain, verbose and numbered views of the same rules', async () => {
    await run('ufw enable; ufw allow OpenSSH; ufw deny from 10.0.0.0/8; ufw allow out on eth0 to any port 53');
    expect(await run('ufw status')).toBe([
      'Status: active', ...TABLE,
      'OpenSSH                    ALLOW       Anywhere                  ', 'Anywhere                   DENY        10.0.0.0/8                ',
      'OpenSSH (v6)               ALLOW       Anywhere (v6)             ', '',
      '53                         ALLOW OUT   Anywhere on eth0          ', '53 (v6)                    ALLOW OUT   Anywhere (v6) on eth0     ',
    ].join('\n'));
    expect(await run('ufw status verbose')).toBe([
      'Status: active', 'Logging: on (low)', 'Default: deny (incoming), allow (outgoing), disabled (routed)', 'New profiles: skip', ...TABLE,
      '22/tcp (OpenSSH)           ALLOW IN    Anywhere                  ', 'Anywhere                   DENY IN     10.0.0.0/8                ',
      '22/tcp (OpenSSH (v6))      ALLOW IN    Anywhere (v6)             ', '',
      '53                         ALLOW OUT   Anywhere on eth0          ', '53 (v6)                    ALLOW OUT   Anywhere (v6) on eth0     ',
    ].join('\n'));
    expect(await run('ufw status numbered')).toContain('[ 5] 53 (v6)                    ALLOW OUT   Anywhere (v6) on eth0      (out)');
  });

  it('refuses what the parser refuses, in its words and with its status', async () => {
    const answers: ReadonlyArray<readonly [string, string]> = [
      ['ufw', 'ERROR: not enough args'],
      ['ufw allow 70000', 'ERROR: Bad port'],
      ['ufw allow 22 proto tcp', 'ERROR: Wrong number of arguments'],
      ['ufw allow proto tcp port 22', "ERROR: Need 'to' or 'from' clause"],
      ['ufw allow from 10.0.0.300', 'ERROR: Bad source address'],
      ['ufw allow from fe80::1 to 10.0.0.1', "ERROR: Mixed IP versions for 'from' and 'to'"],
      ['ufw allow from any app OpenSSH proto tcp', 'ERROR: Improper rule syntax'],
      ['ufw allow 80,443', "ERROR: Must specify 'tcp' or 'udp' with multiple ports"],
      ['ufw insert 0 allow 22', "ERROR: Cannot insert rule at position '0'"],
      ['ufw insert 9 allow 22', "ERROR: Invalid position '9'"],
      ['ufw route delete 1', "ERROR: 'route delete NUM' unsupported. Use 'delete NUM' instead."],
      ['ufw allow in on eth0:1 to any', "ERROR: Bad interface name: can't use interface aliases"],
      ['ufw delete 4', "ERROR: Could not find rule '4'"],
      ['ufw allow nosuch', "ERROR: Could not find a profile matching 'nosuch'"],
    ];
    for (const [command, refusal] of answers) expect([command, await run(`${command}; echo $?`)]).toEqual([command, `${refusal}\n1`]);
    expect((await run('ufw allow; echo $?')).split('\n').slice(0, 5)).toEqual(['ERROR: Invalid syntax', '', 'Usage: ufw COMMAND', '', 'Commands:']);
  });

  it('answers version and help to anyone, and asks root for the rest', async () => {
    await run('useradd -m dana');
    expect(await run("su dana -c 'ufw version'")).toBe('ufw 0.36.1\nCopyright 2008-2021 Canonical Ltd.');
    expect(await run("su dana -c 'ufw status; echo $?'")).toBe('ERROR: You need to be root to run this script\n1');
  });

  it('dry-run prints the file it would write and changes nothing', async () => {
    const before = await run('cat /etc/ufw/user.rules');
    const shown = await run('ufw --dry-run allow 80/tcp');
    expect(shown).toContain('### tuple ### allow tcp 80 0.0.0.0/0 any 0.0.0.0/0 in\n-A ufw-user-input -p tcp --dport 80 -j ACCEPT\n');
    expect(shown.endsWith('COMMIT\nRules updated\nRules updated (v6)')).toBe(true);
    expect(await run('cat /etc/ufw/user.rules')).toBe(before);
    expect(await run('ufw --dry-run enable')).toBe('> running ufw-init\nFirewall is active and enabled on system startup');
  });

  it('asks before it deletes a number, and reads the answer on its input', async () => {
    await run('ufw allow 22/tcp; ufw allow 80/tcp');
    const question = 'Deleting:\n allow 22/tcp\nProceed with operation (y|n)? ';
    expect(await run('echo n | ufw delete 1')).toBe(`${question}Aborted`);
    expect(await run('echo y | ufw delete 1')).toBe(`${question}Rules updated`);
    expect(await run('ufw --force delete 1')).toBe('Rules updated');
    expect(await run('ufw show added')).toBe("Added user rules (see 'ufw status' for running firewall):\nufw allow 22/tcp\nufw allow 80/tcp");
  });

  it('lists the profiles of the installed packages, and only those', async () => {
    expect((await run('ufw app list')).split('\n')).toEqual([
      'Available applications:', ...['Apache', 'Apache Full', 'Apache Secure', 'Nginx Full', 'Nginx HTTP', 'Nginx HTTPS', 'OpenSSH', 'Postfix',
        'Postfix SMTPS', 'Postfix Submission', 'Samba'].map((name) => `  ${name}`),
    ]);
    expect(await run("ufw app info 'Nginx Full'")).toBe(
      'Profile: Nginx Full\nTitle: Web Server (Nginx, HTTP + HTTPS)\nDescription: Small, but very powerful and efficient web server\n\nPorts:\n  80,443/tcp');
    await run('apt-get purge -y nginx; apt-get install -y bind9');
    expect(await run('ufw app list')).not.toContain('Nginx');
    expect(await run('ufw app info Bind9')).toContain('\n\nPort:\n  53');
    await run("printf '[Broken]\\ntitle=x\\n' > /etc/ufw/applications.d/broken");
    expect((await run('ufw app list')).split('\n')[0]).toBe(`WARN: "Profile 'Broken' missing required field 'description'"`);
  });

  it('updates the rules of a profile that changed', async () => {
    await run('ufw enable; ufw allow OpenSSH');
    await run("sed -i 's/22/2222/' /etc/ufw/applications.d/openssh-server");
    expect(await run('ufw app update OpenSSH')).toBe("Rules updated for profile 'OpenSSH'\nFirewall reloaded");
    expect(await run('iptables -S ufw-user-input')).toContain('--dport 2222');
  });

  it('runs the real ufw-init, whose status and failures it reports', async () => {
    expect(await run('/lib/ufw/ufw-init status; echo $?')).toBe('Firewall is not running\n3');
    await run('ufw enable');
    expect(await run('/lib/ufw/ufw-init status; echo $?')).toBe('Firewall is running\n0');
    expect(await run('/lib/ufw/ufw-init start')).toBe("Firewall already started, use 'force-reload'");
    await run('ufw disable');
    await run("sed -i 's/^COMMIT/-A ufw-before-input -j NOPE\\nCOMMIT/' /etc/ufw/before.rules");
    const refused = await run('ufw enable; echo $?');
    expect(refused).toMatch(/^ERROR: problem running ufw-init\niptables-restore v1\.8\.7 \(nf_tables\): \nline \d+: RULE_APPEND failed \(No such file or directory\): rule in chain ufw-before-input\n\nProblem running '\/etc\/ufw\/before.rules'\n\n1$/);
    expect(await run('grep ^ENABLED /etc/ufw/ufw.conf')).toBe('ENABLED=no');
  });

  it('systemctl stop ufw takes the rules away and start puts them back', async () => {
    await run('ufw enable; systemctl stop ufw');
    expect(await run('ufw status')).toBe('Status: inactive');
    await run('systemctl start ufw');
    expect(await run('ufw status')).toBe('Status: active');
  });

  it('warns about files others may write, and refuses a read-only one', async () => {
    await run('chmod o+w /etc/ufw/user.rules; chown dana /etc/default/ufw 2>/dev/null; chattr +i /etc/ufw/user.rules');
    expect(await run('ufw allow 22')).toBe("WARN: /etc/ufw/user.rules is world writable!\nERROR: '/etc/ufw/user.rules' is not writable");
  });

  it('iptables-restore applies a table at COMMIT, or not at all', async () => {
    const table = (last: string): string => `printf '*filter\\n:INPUT DROP [0:0]\\n-A INPUT -p tcp --dport 22 -j ACCEPT\\n${last}COMMIT\\n'`;
    expect(await run(`${table('-A INPUT -j NOPE\\n')} | iptables-restore; echo $?`)).toMatch(/line 4: RULE_APPEND failed \(No such file or directory\): rule in chain INPUT\n4$/);
    expect(await run('iptables -S INPUT')).toBe('-P INPUT ACCEPT');
    await run(`${table('')} > /tmp/r; iptables-restore --test /tmp/r`);
    expect(await run('iptables -S INPUT')).toBe('-P INPUT ACCEPT');
    await run('iptables -N MINE; iptables-restore /tmp/r');
    expect(await run('iptables -S')).toBe('-P INPUT DROP\n-P FORWARD ACCEPT\n-P OUTPUT ACCEPT\n-A INPUT -p tcp -m tcp --dport 22 -j ACCEPT');
  });

  it('keeps the answers it had', async () => {
    expect(await run('ufw status')).toBe('Status: inactive');
    expect(await run('ufw reload')).toBe('Firewall not enabled (skipping reload)');
    expect(await run('ufw logging off')).toBe('Logging disabled');
  });
});
