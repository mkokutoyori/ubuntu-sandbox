/**
 * vsftpd opens the socket its configuration asks for, a `::` socket serves
 * IPv4 clients as mapped addresses, and the daemon keeps /var/log/vsftpd.log.
 *
 * Measured before: `listen` and `listen_ipv6` were read and ignored, the
 * service always held 0.0.0.0:21, the TCP stack had no dual-stack socket, and
 * no log file was ever written. A refused configuration failed the job, where
 * a Type=simple unit starts and its main process then exits with status 2.
 *
 * Authority: vsftpd 3.0.5 (archive.ubuntu.com, vsftpd_3.0.5.orig.tar.gz):
 * standalone.c, main.c and tunables.c for the listening socket and its
 * refusals, logging.c, prelogin.c, postlogin.c and privops.c for the lines,
 * twoprocess.c for the process numbers (isolate is on by default, so the
 * session counts its processes from 1 in its own namespace), sysutil.c for the
 * date. Linux ipv6(7): a socket bound to :: takes IPv4 clients as
 * ::ffff:a.b.c.d, and shares its port space with IPv4 unless IPV6_V6ONLY.
 * iproute2 5.15 ss.c writes a dual-stack wildcard `*`; net-tools inet6.c
 * strips the ::ffff: prefix.
 *
 * Discrimination (worktree of the parent commit): 9 of the 11 cases fall. The
 * two others are witnesses: both families were served by the lenient 0.0.0.0
 * socket, and that socket already kept the port.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { FtpClientSession } from '@/network/ftp/FtpClientSession';

let server: LinuxServer;
let client: LinuxServer;
const on = async (machine: LinuxServer, command: string): Promise<string> => (await machine.executeCommand(command)).replace(/\n$/, '');
const configure = (lines: string): Promise<string> => on(server, `printf '${lines}' > /etc/vsftpd.conf; systemctl restart vsftpd`);
const log = (): Promise<string> => on(server, 'cat /var/log/vsftpd.log');
const STAMP = '[A-Z][a-z]{2} [A-Z][a-z]{2} [ \\d]\\d \\d\\d:\\d\\d:\\d\\d \\d{4}';

beforeEach(async () => {
  server = new LinuxServer('linux-server', 'ftp', 0, 0);
  client = new LinuxServer('linux-server', 'pc', 0, 0);
  new Cable('c').connect(server.getPort('eth0')!, client.getPort('eth0')!);
  await on(server, 'ip addr add 10.0.0.2/24 dev eth0; ip -6 addr add 2001:db8::2/64 dev eth0; ip link set eth0 up');
  await on(client, 'ip addr add 10.0.0.1/24 dev eth0; ip -6 addr add 2001:db8::1/64 dev eth0; ip link set eth0 up');
  await on(server, 'apt install -y vsftpd; useradd -m alice; echo alice:Alice-2024 | chpasswd; echo hello > /home/alice/note.txt; chown -R alice:alice /home/alice');
});

describe('the listening socket of vsftpd', () => {
  it('is one dual-stack socket with the configuration of the package', async () => {
    expect(await on(server, "ss -ltn 'sport = :21' | tail -n +2")).toMatch(/^LISTEN\s+0\s+32\s+\*:21\s+\*:\*\s*$/);
    expect(await on(server, 'ss -ltn4 | grep -c ":21 "')).toBe('0');
    expect(await on(server, 'netstat -ltn | grep ":21 "')).toMatch(/^tcp6 +0 +0 :::21 +:::\* +LISTEN/);
  });

  it('serves both families', async () => {
    expect(await on(client, 'curl -s ftp://alice:Alice-2024@10.0.0.2/note.txt')).toBe('hello');
    expect(await on(client, 'curl -s "ftp://alice:Alice-2024@[2001:db8::2]/note.txt"')).toBe('hello');
  });

  it('shows an IPv4 client as a mapped address', async () => {
    await on(client, 'nc 10.0.0.2 21 < /dev/zero & sleep 1');
    expect(await on(server, 'ss -tn | grep ":21 "')).toMatch(/\[::ffff:10\.0\.0\.2\]:21\s+\[::ffff:10\.0\.0\.1\]:\d+/);
    expect(await on(server, 'netstat -tn | grep ":21 "')).toMatch(/^tcp6 .* 10\.0\.0\.2:21 +10\.0\.0\.1:\d+ +ESTABLISHED/);
  });

  it('is IPv4 only with listen=YES, and follows listen_address and listen_port', async () => {
    await configure('listen=YES\\nlocal_enable=YES\\n');
    expect(await on(server, 'ss -ltn | grep ":21 "')).toMatch(/0\.0\.0\.0:21/);
    expect(await on(client, 'curl -s "ftp://[2001:db8::2]/"; echo $?')).toMatch(/[1-9]\d*$/);
    await configure('listen=YES\\nlisten_address=10.0.0.2\\nlisten_port=2121\\nlocal_enable=YES\\n');
    expect(await on(server, 'ss -ltn | grep 21')).toMatch(/10\.0\.0\.2:2121/);
    expect(await on(client, 'curl -s ftp://alice:Alice-2024@10.0.0.2:2121/note.txt')).toBe('hello');
  });

  it('is refused when both families are asked for, or none', async () => {
    await configure('listen=YES\\nlisten_ipv6=YES\\n');
    expect(await on(server, 'systemctl is-active vsftpd')).not.toBe('active');
    expect(await on(server, 'journalctl -u vsftpd -o cat | tail -n 2')).toBe("vsftpd.service: Main process exited, code=exited, status=2/INVALIDARGUMENT\nvsftpd.service: Failed with result 'exit-code'.");
    await configure('listen=NO\\n');
    expect(await on(server, 'systemctl is-active vsftpd')).not.toBe('active');
  });

  it('keeps an IPv4 socket away from its port', async () => {
    expect(await on(server, 'timeout 1 nc -l 0.0.0.0 21')).toContain('Address already in use');
  });
});

describe('/var/log/vsftpd.log', () => {
  it('writes the connection, the login and the transfer of an IPv4 client', async () => {
    await on(client, 'curl -s ftp://alice:Alice-2024@10.0.0.2/note.txt');
    const lines = (await log()).split('\n');
    expect(lines[0]).toMatch(new RegExp(`^${STAMP} \\[pid 2\\] CONNECT: Client "::ffff:10\\.0\\.0\\.1"$`));
    expect(lines[1]).toMatch(new RegExp(`^${STAMP} \\[pid 1\\] \\[alice\\] OK LOGIN: Client "::ffff:10\\.0\\.0\\.1"$`));
    expect(lines[2]).toMatch(new RegExp(`^${STAMP} \\[pid 3\\] \\[alice\\] OK DOWNLOAD: Client "::ffff:10\\.0\\.0\\.1", "/home/alice/note\\.txt", 6 bytes, 0\\.06Kbyte/sec$`));
    expect(await on(server, 'stat -c "%a %U" /var/log/vsftpd.log')).toBe('600 root');
  });

  it('writes a refused login and a missing file', async () => {
    await on(client, 'curl -s ftp://alice:wrong@10.0.0.2/note.txt');
    const session = new FtpClientSession(client.getTcpStack(), '10.0.0.2', '10.0.0.1');
    session.connect();
    session.sendCommand({ verb: 'USER', argument: 'alice' });
    session.sendCommand({ verb: 'PASS', argument: 'Alice-2024' });
    session.enterPassiveMode();
    session.sendCommand({ verb: 'RETR', argument: 'none' });
    expect(await log()).toMatch(/\[pid 1\] \[alice\] FAIL LOGIN: Client "::ffff:10\.0\.0\.1"$/m);
    expect(await log()).toMatch(/\[pid 3\] \[alice\] FAIL DOWNLOAD: Client "::ffff:10\.0\.0\.1", "\/home\/alice\/none", 0\.00Kbyte\/sec$/m);
  });

  it('writes the address of an IPv6 client, and an upload', async () => {
    await on(server, 'echo write_enable=YES >> /etc/vsftpd.conf; systemctl restart vsftpd');
    await on(client, 'echo data > up; curl -s -T up "ftp://alice:Alice-2024@[2001:db8::2]/up"');
    expect(await log()).toMatch(/OK UPLOAD: Client "2001:db8::1", "\/home\/alice\/up", 5 bytes, 0\.05Kbyte\/sec$/m);
  });

  it('does not exist without xferlog_enable, and changes place and format when asked', async () => {
    await configure('listen=YES\\nlocal_enable=YES\\n');
    await on(client, 'curl -s ftp://alice:Alice-2024@10.0.0.2/note.txt');
    expect(await on(server, 'ls /var/log/vsftpd.log')).toContain('No such file');
    await configure('listen=YES\\nlocal_enable=YES\\nxferlog_enable=YES\\nxferlog_std_format=YES\\n');
    await on(client, 'curl -s ftp://alice:Alice-2024@10.0.0.2/note.txt');
    expect(await on(server, 'cat /var/log/xferlog')).toMatch(new RegExp(`^${STAMP} 1 10\\.0\\.0\\.1 6 /home/alice/note\\.txt b _ o r alice ftp 0 \\* c$`));
  });

  it('goes to syslog with syslog_enable, and writes the dialogue with log_ftp_protocol', async () => {
    await configure('listen=YES\\nlocal_enable=YES\\nxferlog_enable=YES\\nlog_ftp_protocol=YES\\nsyslog_enable=YES\\n');
    await on(client, 'curl -s ftp://alice:Alice-2024@10.0.0.2/note.txt');
    const journal = await on(server, 'journalctl -t vsftpd -o cat');
    expect(journal).toMatch(/^\[alice\] FTP command: Client "10\.0\.0\.1", "PASS <password>"$/m);
    expect(journal).toMatch(/^FTP response: Client "10\.0\.0\.1", "220 \(vsFTPd 3\.0\.5\)"$/m);
    expect(await on(server, 'ls /var/log/vsftpd.log')).toContain('No such file');
  });
});
