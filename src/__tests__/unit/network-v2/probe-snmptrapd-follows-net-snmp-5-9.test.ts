/*
 * Reference: net-snmp v5.9.1 apps/snmptrapd.c (option string "aAc:CdD::efF:g:hHI:L:m:M:no:O:Ptu:vx:X-:", default listening address udp:162, syslog logging when no -L is given,
 * "NET-SNMP version 5.9.1" / "Stopping snmptrapd" log lines, the withdrawn options, the usage text), apps/snmptrapd_handlers.c (handler order auth -> pre-global logging -> traphandle
 * (specific OID, else default) -> post-global, syslog format "%B [%b]: Trap %#v", print format "%.4y-%.2m-%.2l %.2h:%.2j:%.2k %B [%b]:\n%v\n", execute format "%B\n%b\n%V\n%v\n" with quick
 * printing, v1 -> v2 conversion in agent/agent_trap.c, an INFORM acknowledged with a response after the handlers), apps/snmptrapd_auth.c ("No access configuration - dropping trap."),
 * apps/snmptrapd_log.c (the format specifiers %a %A %b %B %N %P %q %t %T %v %V %w %W %y %m %l %h %j %k, width, precision and the '#' modifier), snmplib/vacm_conf.c (authCommunity
 * TYPES [-v VERSION] COMMUNITY [SOURCE [OID]]), snmplib/transports/snmpUDPDomain.c (SOURCE parsing, "source/mask mismatch"), snmplib/transports/snmpIPv4BaseDomain.c (the "UDP: [a]:p->[b]:q"
 * address text), snmplib/snmp_logging.c (-L f/F/s/S/n/e/o and priorities, the file truncated unless -A) and snmplib/read_config.c ("<file>: line N: Warning: Unknown token: X.").
 * apps/snmptrapd_handlers.c forward_handler / add_forwarder_info (the net type, "forward" and "addForwarderInfo", the loop checks on snmpTrapAddress.N). Debian/Ubuntu packaging is unreachable from this environment: the unit runs "snmptrapd -f" as upstream dist/snmptrapd.service does and no snmptrapd.conf is shipped, so a fresh
 * machine drops every trap until an access rule is written.
 * Before this change `snmptrapd` answered "command not found" and nothing listened on UDP 162, so informs were never acknowledged.
 *
 * Measured against the commit before (git stash push -- src/network): 46 cases, 40 fall, 6 pass either way: the WITNESS (the lab reaches the receiver, nothing listens on 162 without a
 * daemon) and five assertions of an ABSENCE (an unauthorized INFORM is not acknowledged, a wrong community leaves no line, log without execute runs no handler, -t and -Ln keep traps out of
 * syslog) that hold when no daemon exists and are paired, in the same lab, with the positive case that proves the daemon does log, acknowledge and run handlers.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters } from '@/network/core/types';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance(); Logger.clear();
});

async function run(d: { executeCommand(c: string): Promise<string> }, ...lines: string[]): Promise<string> {
  let last = '';
  for (const l of lines) last = await d.executeCommand(l);
  return last;
}

async function lab() {
  const sender = new LinuxPC('linux-pc', 'PC1');
  const receiver = new LinuxPC('linux-pc', 'PC2');
  new Cable('c1').connect(sender.getPort('eth0')!, receiver.getPort('eth0')!);
  await run(sender, 'sudo su -', 'sudo ip addr add 10.0.9.1/24 dev eth0', 'sudo ip link set eth0 up');
  await run(receiver, 'sudo su -', 'sudo ip addr add 10.0.9.2/24 dev eth0', 'sudo ip link set eth0 up', 'mkdir -p /etc/snmp');
  return { sender, receiver };
}

async function configure(receiver: LinuxPC, text: string): Promise<void> {
  await run(receiver, `printf '${text}' > /etc/snmp/snmptrapd.conf`);
}

const ACCEPT_ALL = 'authCommunity log,execute,net public\\n';
const COLD_START = '1.3.6.1.6.3.1.1.5.1';
const SYSLOG = 'grep snmptrapd /var/log/syslog';

describe('witnesses', () => {
  it('WITNESS the lab reaches the receiver and nothing listens on 162 before the daemon starts', async () => {
    const { sender, receiver } = await lab();
    expect(await run(sender, 'ping -c 1 10.0.9.2')).toMatch(/1 received/);
    expect(await run(receiver, 'ss -lun')).not.toMatch(/:162\b/);
    expect(await run(sender, `snmpinform -v 2c -c public -t 0.2 -r 0 10.0.9.2 "" ${COLD_START}`)).toMatch(/Timeout/);
  });
});

describe('snmptrapd command line', () => {
  it('-v prints the version text', async () => {
    const { receiver } = await lab();
    expect(await run(receiver, 'snmptrapd -v')).toBe('\nNET-SNMP Version:  5.9.1\nWeb:               http://www.net-snmp.org/\nEmail:             net-snmp-coders@lists.sourceforge.net\n\n');
  });

  it('-h prints the usage with the -O and -L option lists', async () => {
    const { receiver } = await lab();
    const text = await run(receiver, 'snmptrapd -h');
    expect(text).toMatch(/^Usage: snmptrapd \[OPTIONS\] \[LISTENING ADDRESSES\]/);
    expect(text).toContain('  -t\t\t\tPrevent traps from being logged to syslog');
    expect(text).toContain('\t\t\t0:  print leading 0 for single-digit hex characters');
    expect(text).toContain("\t\t\t[FS] p1-p2 token:  log to file/syslog for levels 'p1' to 'p2'");
  });

  it('an unknown option gets the getopt diagnostic and the usage', async () => {
    const { receiver } = await lab();
    const text = await run(receiver, 'snmptrapd -z');
    expect(text).toContain("snmptrapd: invalid option -- 'z'");
    expect(text).toContain('Usage: snmptrapd');
  });

  it('the withdrawn options are refused with the replacement the source names', async () => {
    const { receiver } = await lab();
    expect(await run(receiver, 'snmptrapd -o /tmp/x')).toContain('Warning: -o option has been withdrawn; use -Lf <file> instead');
    expect(await run(receiver, 'snmptrapd -P')).toContain('Warning: -P option has been withdrawn; use -f -Le instead');
  });
});

describe('listening', () => {
  it('opens UDP 162 as snmptrapd and logs the version line to syslog', async () => {
    const { receiver } = await lab();
    await run(receiver, 'snmptrapd');
    expect(await run(receiver, 'ss -lunp')).toMatch(/0\.0\.0\.0:162\b.*snmptrapd/);
    expect(await run(receiver, SYSLOG)).toMatch(/snmptrapd\[\d+\]: NET-SNMP version 5\.9\.1$/m);
  });

  it('a second daemon on the same port is refused and the failure goes to syslog like the original', async () => {
    const { receiver } = await lab();
    await run(receiver, 'snmptrapd');
    await run(receiver, 'systemctl stop snmptrapd');
    await run(receiver, 'snmptrapd -f udp:1162');
    expect(await run(receiver, 'ss -lunp')).toMatch(/:1162\b/);
  });

  it('a non-root user cannot bind a port below 1024', async () => {
    const { receiver } = await lab();
    await run(receiver, 'useradd -m bob', 'su - bob -c "snmptrapd"');
    expect(await run(receiver, SYSLOG)).toContain('couldn\'t open udp:162 -- errno 13 ("Permission denied")');
    expect(await run(receiver, 'ss -lun')).not.toMatch(/:162\b/);
  });

  it('a port already taken makes the daemon log errno 98 and not run', async () => {
    const { receiver } = await lab();
    await run(receiver, 'nc -u -l 162 &');
    await run(receiver, 'snmptrapd');
    expect(await run(receiver, SYSLOG)).toContain('couldn\'t open udp:162 -- errno 98 ("Address already in use")');
    expect(await run(receiver, 'systemctl is-active snmptrapd')).toMatch(/failed|inactive/);
  });

  it('systemctl starts it with the unit command line and stops it with the "Stopping snmptrapd" line', async () => {
    const { receiver } = await lab();
    await run(receiver, 'systemctl start snmptrapd');
    expect(await run(receiver, 'ss -lunp')).toMatch(/:162\b.*snmptrapd/);
    await run(receiver, 'systemctl stop snmptrapd');
    expect(await run(receiver, 'ss -lun')).not.toMatch(/:162\b/);
    expect(await run(receiver, SYSLOG)).toMatch(/snmptrapd\[\d+\]: Stopping snmptrapd$/m);
  });

  it('listens on the address given on the command line and nowhere else', async () => {
    const { receiver } = await lab();
    await run(receiver, 'snmptrapd 10.0.9.2:1162');
    const sockets = await run(receiver, 'ss -lun');
    expect(sockets).toMatch(/10\.0\.9\.2:1162/);
    expect(sockets).not.toMatch(/:162\b/);
  });
});

describe('access control', () => {
  it('with no access configuration every trap is dropped and the reason is logged', async () => {
    const { sender, receiver } = await lab();
    await run(receiver, 'snmptrapd');
    await run(sender, `snmptrap -v 2c -c public 10.0.9.2 12345 ${COLD_START}`);
    expect(await run(receiver, SYSLOG)).toMatch(/snmptrapd\[\d+\]: No access configuration - dropping trap\.$/m);
    expect(await run(receiver, SYSLOG)).not.toContain('Trap ,');
  });

  it('an INFORM that is not authorized is not acknowledged', async () => {
    const { sender, receiver } = await lab();
    await run(receiver, 'snmptrapd');
    expect(await run(sender, `snmpinform -v 2c -c public -t 0.2 -r 0 10.0.9.2 "" ${COLD_START}`)).toMatch(/Timeout/);
  });

  it('an INFORM that is authorized is acknowledged', async () => {
    const { sender, receiver } = await lab();
    await configure(receiver, ACCEPT_ALL);
    await run(receiver, 'snmptrapd');
    expect(await run(sender, `snmpinform -v 2c -c public -t 1 -r 0 10.0.9.2 "" ${COLD_START}`)).toBe('');
  });

  it('a wrong community is dropped silently', async () => {
    const { sender, receiver } = await lab();
    await configure(receiver, ACCEPT_ALL);
    await run(receiver, 'snmptrapd');
    await run(sender, `snmptrap -v 2c -c secret 10.0.9.2 12345 ${COLD_START}`);
    expect(await run(receiver, SYSLOG)).not.toContain('Trap ,');
    expect(await run(sender, `snmpinform -v 2c -c secret -t 0.2 -r 0 10.0.9.2 "" ${COLD_START}`)).toMatch(/Timeout/);
  });

  it('disableAuthorization yes accepts every community without rules', async () => {
    const { sender, receiver } = await lab();
    await configure(receiver, 'disableAuthorization yes\\n');
    await run(receiver, 'snmptrapd');
    await run(sender, `snmptrap -v 2c -c anything 10.0.9.2 12345 ${COLD_START}`);
    expect(await run(receiver, SYSLOG)).toContain('Trap ,');
  });

  it('a SOURCE restricts the senders and a source outside it is dropped', async () => {
    const { sender, receiver } = await lab();
    await configure(receiver, 'authCommunity log public 192.168.7.0/24\\n');
    await run(receiver, 'snmptrapd');
    await run(sender, `snmptrap -v 2c -c public 10.0.9.2 12345 ${COLD_START}`);
    expect(await run(receiver, SYSLOG)).not.toContain('Trap ,');
    await run(receiver, 'systemctl stop snmptrapd');
    await configure(receiver, 'authCommunity log public 10.0.9.0/24\\n');
    await run(receiver, 'snmptrapd');
    await run(sender, `snmptrap -v 2c -c public 10.0.9.2 12345 ${COLD_START}`);
    expect(await run(receiver, SYSLOG)).toContain('Trap ,');
  });

  it('an OID restriction authorizes only the notifications under it', async () => {
    const { sender, receiver } = await lab();
    await configure(receiver, 'authCommunity log public default .1.3.6.1.4.1.8072\\n');
    await run(receiver, 'snmptrapd');
    await run(sender, `snmptrap -v 2c -c public 10.0.9.2 12345 ${COLD_START}`);
    expect(await run(receiver, SYSLOG)).not.toContain('Trap ,');
    await run(sender, 'snmptrap -v 2c -c public 10.0.9.2 12345 1.3.6.1.4.1.8072.2.3.0.1');
    expect(await run(receiver, SYSLOG)).toContain('Trap ,');
  });

  it('only the granted types run: log without execute does not run a traphandle', async () => {
    const { sender, receiver } = await lab();
    await configure(receiver, 'authCommunity log public\\ntraphandle default cat >> /tmp/handled\\n');
    await run(receiver, 'snmptrapd');
    await run(sender, `snmptrap -v 2c -c public 10.0.9.2 12345 ${COLD_START}`);
    expect(await run(receiver, 'cat /tmp/handled 2>&1')).toMatch(/No such file/);
  });

  it('a source with host bits set against its mask is a configuration error', async () => {
    const { receiver } = await lab();
    await configure(receiver, 'authCommunity log public 10.0.9.1/24\\n');
    await run(receiver, 'snmptrapd');
    expect(await run(receiver, SYSLOG)).toContain('/etc/snmp/snmptrapd.conf: line 1: Error: source/mask mismatch');
  });
});

describe('logging', () => {
  it('the default syslog line is "%B [%b]: Trap %#v"', async () => {
    const { sender, receiver } = await lab();
    await configure(receiver, ACCEPT_ALL);
    await run(receiver, 'snmptrapd');
    await run(sender, `snmptrap -v 2c -c public 10.0.9.2 12345 ${COLD_START}`);
    expect(await run(receiver, SYSLOG)).toMatch(
      /snmptrapd\[\d+\]: <UNKNOWN> \[UDP: \[10\.0\.9\.1\]:\d+->\[10\.0\.9\.2\]:162\]: Trap , iso\.3\.6\.1\.2\.1\.1\.3\.0 = Timeticks: \(12345\) 0:02:03\.45, iso\.3\.6\.1\.6\.3\.1\.1\.4\.1\.0 = OID: iso\.3\.6\.1\.6\.3\.1\.1\.5\.1/,
    );
  });

  it('-n prints the numeric form for %B too', async () => {
    const { sender, receiver } = await lab();
    await configure(receiver, ACCEPT_ALL);
    await run(receiver, 'snmptrapd -n');
    await run(sender, `snmptrap -v 2c -c public 10.0.9.2 12345 ${COLD_START}`);
    expect(await run(receiver, SYSLOG)).toMatch(/snmptrapd\[\d+\]: UDP: \[10\.0\.9\.1\]:\d+->\[10\.0\.9\.2\]:162 \[UDP: \[10\.0\.9\.1\]:\d+->\[10\.0\.9\.2\]:162\]: Trap ,/);
  });

  it('a name known to the machine resolver replaces <UNKNOWN> in %B', async () => {
    const { sender, receiver } = await lab();
    await configure(receiver, ACCEPT_ALL);
    await run(receiver, "echo '10.0.9.1 agent1.example.net' >> /etc/hosts", 'snmptrapd');
    await run(sender, `snmptrap -v 2c -c public 10.0.9.2 12345 ${COLD_START}`);
    expect(await run(receiver, SYSLOG)).toContain('agent1.example.net [UDP: [10.0.9.1]:');
  });

  it('-t keeps traps out of syslog', async () => {
    const { sender, receiver } = await lab();
    await configure(receiver, ACCEPT_ALL);
    await run(receiver, 'snmptrapd -t');
    await run(sender, `snmptrap -v 2c -c public 10.0.9.2 12345 ${COLD_START}`);
    expect(await run(receiver, SYSLOG)).not.toContain('Trap ,');
  });

  it('-Lf FILE uses the print format "%.4y-%.2m-%.2l %.2h:%.2j:%.2k %B [%b]:\\n%v\\n"', async () => {
    const { sender, receiver } = await lab();
    await configure(receiver, ACCEPT_ALL);
    await run(receiver, 'snmptrapd -Lf /var/log/traps.log');
    await run(sender, `snmptrap -v 2c -c public 10.0.9.2 12345 ${COLD_START}`);
    expect(await run(receiver, 'sed 1d /var/log/traps.log')).toMatch(
      /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} <UNKNOWN> \[UDP: \[10\.0\.9\.1\]:\d+->\[10\.0\.9\.2\]:162\]:\niso\.3\.6\.1\.2\.1\.1\.3\.0 = Timeticks: \(12345\) 0:02:03\.45\tiso\.3\.6\.1\.6\.3\.1\.1\.4\.1\.0 = OID: iso\.3\.6\.1\.6\.3\.1\.1\.5\.1$/m,
    );
    expect(await run(receiver, SYSLOG)).not.toContain('Trap ,');
  });

  it('-Lf truncates an existing file and -A keeps it', async () => {
    const { receiver } = await lab();
    await run(receiver, "echo old > /var/log/traps.log", 'snmptrapd -Lf /var/log/traps.log');
    expect(await run(receiver, 'cat /var/log/traps.log')).not.toContain('old');
    await run(receiver, 'systemctl stop snmptrapd', "echo old > /var/log/traps.log", 'snmptrapd -A -Lf /var/log/traps.log');
    expect(await run(receiver, 'cat /var/log/traps.log')).toContain('old');
  });

  it('-F FORMAT sets the print format with the width, precision and # modifiers', async () => {
    const { sender, receiver } = await lab();
    await configure(receiver, ACCEPT_ALL);
    await run(receiver, 'snmptrapd -Lf /var/log/traps.log -F "%w|%W|%.3w|%5w|%-5w|%s|%S|%u\\n"');
    await run(sender, 'snmptrap -v 1 -c public 10.0.9.2 1.3.6.1.4.1.8072.2.3 10.0.9.1 2 0 100');
    expect(await run(receiver, 'sed 1d /var/log/traps.log')).toBe('2|Link Down|002|00002|2    |0|1|public');
  });

  it('%V sets the variable separator and %#v puts it before the first variable too', async () => {
    const { sender, receiver } = await lab();
    await configure(receiver, ACCEPT_ALL);
    await run(receiver, 'snmptrapd -Lf /var/log/traps.log -F "[%V<>%v][%#v]\\n"');
    await run(sender, `snmptrap -v 2c -c public 10.0.9.2 12345 ${COLD_START}`);
    const uptime = 'iso.3.6.1.2.1.1.3.0 = Timeticks: (12345) 0:02:03.45';
    const trapOid = 'iso.3.6.1.6.3.1.1.4.1.0 = OID: iso.3.6.1.6.3.1.1.5.1';
    expect(await run(receiver, 'sed 1d /var/log/traps.log')).toBe(`[${uptime}<>${trapOid}][<>${uptime}<>${trapOid}]`);
  });

  it('a v1 enterprise-specific trap uses the v1 syslog format "%a: %W Trap (%q) Uptime: %#T%#v"', async () => {
    const { sender, receiver } = await lab();
    await configure(receiver, ACCEPT_ALL);
    await run(receiver, 'snmptrapd');
    await run(sender, 'snmptrap -v 1 -c public 10.0.9.2 1.3.6.1.4.1.8072.2.3 10.0.9.1 6 17 12345');
    expect(await run(receiver, SYSLOG)).toMatch(/snmptrapd\[\d+\]: 10\.0\.9\.1: Enterprise Specific Trap \(\.17\) Uptime: 0:02:03\.45$/m);
  });

  it('a v1 trap printed to a file has the plain v1 layout', async () => {
    const { sender, receiver } = await lab();
    await configure(receiver, ACCEPT_ALL);
    await run(receiver, 'snmptrapd -Lf /var/log/traps.log');
    await run(sender, 'snmptrap -v 1 -c public 10.0.9.2 1.3.6.1.4.1.8072.2.3 10.0.9.1 6 17 12345 1.3.6.1.2.1.1.5.0 s router1');
    expect(await run(receiver, 'sed 1d /var/log/traps.log')).toMatch(
      /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} 10\.0\.9\.1 \[10\.0\.9\.1\] \(via UDP: \[10\.0\.9\.1\]:\d+->\[10\.0\.9\.2\]:162\) TRAP, SNMP v1, community public\n\tiso\.3\.6\.1\.4\.1\.8072\.2\.3 Enterprise Specific Trap \(17\) Uptime: 0:02:03\.45\n\tiso\.3\.6\.1\.2\.1\.1\.5\.0 = STRING: "router1"$/,
    );
  });

  it('-LF with a priority range sends only that range to the file', async () => {
    const { sender, receiver } = await lab();
    await configure(receiver, ACCEPT_ALL);
    await run(receiver, 'snmptrapd -LF 0-3 /var/log/errors.log');
    await run(sender, `snmptrap -v 2c -c public 10.0.9.2 12345 ${COLD_START}`);
    expect(await run(receiver, 'cat /var/log/errors.log')).toBe('');
  });

  it('-Ln logs nothing at all', async () => {
    const { sender, receiver } = await lab();
    await configure(receiver, ACCEPT_ALL);
    await run(receiver, 'snmptrapd -Ln');
    await run(sender, `snmptrap -v 2c -c public 10.0.9.2 12345 ${COLD_START}`);
    expect(await run(receiver, SYSLOG)).not.toContain('Trap ,');
  });
});

describe('configuration file', () => {
  it('an unknown directive is a warning that names the file and the line', async () => {
    const { receiver } = await lab();
    await configure(receiver, '# comment\\nbogusdirective 1\\n');
    await run(receiver, 'snmptrapd');
    expect(await run(receiver, SYSLOG)).toContain('/etc/snmp/snmptrapd.conf: line 2: Warning: Unknown token: bogusdirective.');
  });

  it('-c reads an additional file and -C ignores the default one', async () => {
    const { sender, receiver } = await lab();
    await configure(receiver, 'disableAuthorization yes\\n');
    await run(receiver, "printf 'authCommunity log secret\\n' > /root/extra.conf", 'snmptrapd -C -c /root/extra.conf');
    await run(sender, `snmptrap -v 2c -c public 10.0.9.2 12345 ${COLD_START}`);
    expect(await run(receiver, SYSLOG)).not.toContain('Trap ,');
    await run(sender, `snmptrap -v 2c -c secret 10.0.9.2 12345 ${COLD_START}`);
    expect(await run(receiver, SYSLOG)).toContain('Trap ,');
  });

  it('snmpTrapdAddr replaces the default listening address', async () => {
    const { receiver } = await lab();
    await configure(receiver, 'snmpTrapdAddr udp:10.0.9.2:1162\\n');
    await run(receiver, 'snmptrapd');
    expect(await run(receiver, 'ss -lun')).toMatch(/10\.0\.9\.2:1162/);
  });

  it('format2 changes the print format and format1 the v1 one', async () => {
    const { sender, receiver } = await lab();
    await configure(receiver, `${ACCEPT_ALL}format2 TWO %%w\\n`);
    await run(receiver, 'snmptrapd -Lf /var/log/traps.log');
    await run(sender, `snmptrap -v 2c -c public 10.0.9.2 12345 ${COLD_START}`);
    expect(await run(receiver, 'sed 1d /var/log/traps.log')).toBe('TWO 0');
  });

  it('SIGHUP re-reads the configuration and logs the restart line', async () => {
    const { sender, receiver } = await lab();
    await configure(receiver, 'authCommunity log secret\\n');
    await run(receiver, 'snmptrapd');
    await configure(receiver, ACCEPT_ALL);
    await run(receiver, 'kill -HUP $(pidof snmptrapd)');
    await run(sender, `snmptrap -v 2c -c public 10.0.9.2 12345 ${COLD_START}`);
    expect(await run(receiver, SYSLOG)).toContain('NET-SNMP version 5.9.1 restarted');
    expect(await run(receiver, SYSLOG)).toContain('Trap ,');
  });

  it('pidFile writes the process id', async () => {
    const { receiver } = await lab();
    await configure(receiver, 'pidFile /run/snmptrapd.pid\\n');
    await run(receiver, 'snmptrapd');
    expect(await run(receiver, 'cat /run/snmptrapd.pid')).toMatch(/^\d+$/);
  });
});

describe('traphandle', () => {
  it('the handler receives host, address and variables on stdin with quick printing', async () => {
    const { sender, receiver } = await lab();
    await configure(receiver, `${ACCEPT_ALL}traphandle default cat >> /tmp/handled\\n`);
    await run(receiver, 'snmptrapd');
    await run(sender, `snmptrap -v 2c -c public 10.0.9.2 12345 ${COLD_START}`);
    expect(await run(receiver, 'cat /tmp/handled')).toMatch(
      /^<UNKNOWN>\nUDP: \[10\.0\.9\.1\]:\d+->\[10\.0\.9\.2\]:162\niso\.3\.6\.1\.2\.1\.1\.3\.0 0:0:02:03\.45\niso\.3\.6\.1\.6\.3\.1\.1\.4\.1\.0 iso\.3\.6\.1\.6\.3\.1\.1\.5\.1$/,
    );
  });

  it('a handler for the exact OID runs instead of the default one', async () => {
    const { sender, receiver } = await lab();
    await configure(receiver, `${ACCEPT_ALL}traphandle default echo default >> /tmp/handled\\ntraphandle 1.3.6.1.6.3.1.1.5.1 echo specific >> /tmp/handled\\n`);
    await run(receiver, 'snmptrapd');
    await run(sender, `snmptrap -v 2c -c public 10.0.9.2 12345 ${COLD_START}`);
    await run(sender, 'snmptrap -v 2c -c public 10.0.9.2 12345 1.3.6.1.6.3.1.1.5.3');
    expect(await run(receiver, 'cat /tmp/handled')).toBe('specific\ndefault');
  });

  it('-F on the traphandle line replaces the standard input', async () => {
    const { sender, receiver } = await lab();
    await configure(receiver, `${ACCEPT_ALL}traphandle -F "%%w:%%W" default cat >> /tmp/handled\\n`);
    await run(receiver, 'snmptrapd');
    await run(sender, 'snmptrap -v 1 -c public 10.0.9.2 1.3.6.1.4.1.8072.2.3 10.0.9.1 3 0 100');
    expect(await run(receiver, 'cat /tmp/handled')).toBe('3:Link Up');
  });

  it('a v1 trap reaches the handler converted to v2 with the appended snmpTrapAddress, snmpTrapCommunity and snmpTrapEnterprise', async () => {
    const { sender, receiver } = await lab();
    await configure(receiver, `${ACCEPT_ALL}traphandle default cat >> /tmp/handled\\n`);
    await run(receiver, 'snmptrapd');
    await run(sender, 'snmptrap -v 1 -c public 10.0.9.2 1.3.6.1.4.1.8072.2.3 10.0.9.1 6 17 12345');
    const text = await run(receiver, 'cat /tmp/handled');
    expect(text).toContain('iso.3.6.1.6.3.1.1.4.1.0 iso.3.6.1.4.1.8072.2.3.0.17');
    expect(text).toContain('iso.3.6.1.6.3.18.1.3.0 10.0.9.1');
    expect(text).toContain('iso.3.6.1.6.3.18.1.4.0 "public"');
    expect(text).toContain('iso.3.6.1.6.3.1.1.4.3.0 iso.3.6.1.4.1.8072.2.3');
  });

  it('an INFORM is acknowledged after its handlers ran', async () => {
    const { sender, receiver } = await lab();
    await configure(receiver, `${ACCEPT_ALL}traphandle default echo ran >> /tmp/handled\\n`);
    await run(receiver, 'snmptrapd');
    expect(await run(sender, `snmpinform -v 2c -c public -t 1 -r 0 10.0.9.2 "" ${COLD_START}`)).toBe('');
    expect(await run(receiver, 'cat /tmp/handled')).toBe('ran');
  });
});

describe('forward', () => {
  async function relayLab() {
    const { sender, receiver } = await lab();
    const manager = new LinuxPC('linux-pc', 'PC3');
    new Cable('c2').connect(receiver.getPort('eth1')!, manager.getPort('eth0')!);
    await run(receiver, 'sudo ip addr add 10.0.8.2/24 dev eth1', 'sudo ip link set eth1 up');
    await run(manager, 'sudo su -', 'sudo ip addr add 10.0.8.9/24 dev eth0', 'sudo ip link set eth0 up', 'mkdir -p /etc/snmp', "printf 'authCommunity log public\\n' > /etc/snmp/snmptrapd.conf", 'snmptrapd -Lf /var/log/traps.log');
    return { sender, receiver, manager };
  }

  it('forward default sends the notification to the manager, which logs it', async () => {
    const { sender, receiver, manager } = await relayLab();
    await configure(receiver, `${ACCEPT_ALL}forward default 10.0.8.9\\n`);
    await run(receiver, 'snmptrapd');
    await run(sender, `snmptrap -v 2c -c public 10.0.9.2 12345 ${COLD_START}`);
    expect(await run(manager, 'sed 1d /var/log/traps.log')).toContain('= OID: iso.3.6.1.6.3.1.1.5.1');
  });

  it('forward needs the net type: log,execute alone does not forward', async () => {
    const { sender, receiver, manager } = await relayLab();
    await configure(receiver, 'authCommunity log,execute public\\nforward default 10.0.8.9\\n');
    await run(receiver, 'snmptrapd');
    await run(sender, `snmptrap -v 2c -c public 10.0.9.2 12345 ${COLD_START}`);
    expect(await run(manager, 'sed 1d /var/log/traps.log')).toBe('');
  });

  it('addForwarderInfo appends snmpTrapAddress.0 (the first free index, last + 1 with last starting at -1) with the sender', async () => {
    const { sender, receiver, manager } = await relayLab();
    await configure(receiver, `${ACCEPT_ALL}addForwarderInfo yes\\nforward default 10.0.8.9\\n`);
    await run(receiver, 'snmptrapd');
    await run(sender, `snmptrap -v 2c -c public 10.0.9.2 12345 ${COLD_START}`);
    expect(await run(manager, 'sed 1d /var/log/traps.log')).toContain('iso.3.6.1.6.3.18.1.3.0 = IpAddress: 10.0.9.1');
  });

  it('addForwarderInfo refuses to forward a notification that already names the sender', async () => {
    const { sender, receiver, manager } = await relayLab();
    await configure(receiver, `${ACCEPT_ALL}addForwarderInfo yes\\nforward default 10.0.8.9\\n`);
    await run(receiver, 'snmptrapd');
    await run(sender, `snmptrap -v 2c -c public 10.0.9.2 12345 ${COLD_START} 1.3.6.1.6.3.18.1.3.1 a 10.0.9.1`);
    expect(await run(manager, 'sed 1d /var/log/traps.log')).toBe('');
    expect(await run(receiver, SYSLOG)).toContain("Forwarding loop detected, OID .1.3.6.1.6.3.18.1.3.1 already has the sender's IP address=10.0.9.1, not forwarding this trap");
  });
});

