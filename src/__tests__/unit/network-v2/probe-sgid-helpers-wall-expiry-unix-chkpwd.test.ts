/**
 * The SGID programs of a jammy image beside chage and crontab. Sources read outside the repository: the jammy debs passwd
 * 1:4.8.1-2ubuntu2, bsdutils 1:2.37.2-4ubuntu3 and libpam-modules-bin 1.4.0-11ubuntu2 (modes and groups read with
 * dpkg-deb -c: expiry root:shadow 2755, wall root:tty 2755, unix_chkpwd and pam_extrausers_chkpwd root:shadow 2755;
 * logger and script belong to bsdutils); util-linux v2.37.2 term-utils/wall.c and ttymsg.c (the banner "Broadcast message
 * from %s@%s (%s) (%s):" padded to column 79 with two BEL, the blank lines, --nobanner for root only, "will not read %s -
 * use stdin." for a set-group-ID caller, a tty the caller cannot open skipped in silence); shadow 4.8.1 src/expiry.c,
 * libmisc/age.c and isexpired.c (usage, "Your password will expire in %ld days.", the exit status of isexpired);
 * linux-pam v1.4.0 modules/pam_unix/unix_chkpwd.c and passverify.c (the tty refusal and its sleep, the password read up
 * to a NUL, chkexpiry printing the days left, PAM_AUTH_ERR 7, PAM_AUTHINFO_UNAVAIL 9, the authpriv log lines).
 * Measured before: the four programs did not exist (command not found) and `find / -perm -2000` listed chage and crontab
 * only.
 * Discriminated with git stash on src/network: 6 of the 6 cases fall.
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

async function lab(): Promise<LinuxServer> {
  const machine = new LinuxServer('linux-server', 'SRV');
  machine.powerOn();
  await machine.executeCommand('useradd -m camille; echo camille:Secret2024! | chpasswd');
  return machine;
}

describe('the SGID helpers of jammy', () => {
  it('are installed with their group and mode', async () => {
    const s = await lab();
    expect(await s.executeCommand("stat -c '%A %U:%G %n' /usr/bin/expiry /usr/bin/wall /usr/sbin/unix_chkpwd /usr/sbin/pam_extrausers_chkpwd")).toBe([
      '-rwxr-sr-x root:shadow /usr/bin/expiry',
      '-rwxr-sr-x root:tty /usr/bin/wall',
      '-rwxr-sr-x root:shadow /usr/sbin/unix_chkpwd',
      '-rwxr-sr-x root:shadow /usr/sbin/pam_extrausers_chkpwd',
    ].join('\n'));
    expect(await s.executeCommand("dpkg -l bsdutils libpam-modules-bin | tail -2 | awk '{print $1, $2, $3}'")).toBe(
      'ii bsdutils 1:2.37.2-4ubuntu3\nii libpam-modules-bin 1.4.0-11ubuntu2',
    );
  });

  it('wall writes its banner and message to every terminal', async () => {
    const s = await lab();
    const written: string[] = [];
    s.getBus().subscribe('linux.tty.written', (event: { payload: { text: string } }) => { written.push(event.payload.text); });
    expect(await s.executeCommand('wall "maintenance a 22h"; echo $?')).toBe('0');
    const blank = `${' '.repeat(79)}\r\n`;
    expect(written).toHaveLength(1);
    expect(written[0]).toMatch(new RegExp(`^\\r ${' '.repeat(78)}\\r\\nBroadcast message from root@SRV \\(pts/0\\) \\(\\w{3} \\w{3} [ \\d]\\d \\d\\d:\\d\\d:\\d\\d \\d{4}\\): *\\x07\\x07\\r\\n`));
    expect(written[0].endsWith(`${blank}maintenance a 22h\r\n${blank}`)).toBe(true);
  });

  it('wall refuses a file to a set-group-ID caller and nobanner to a user', async () => {
    const s = await lab();
    expect(await s.executeCommand('su camille -c "wall /etc/hostname"; echo $?')).toBe('wall: will not read /etc/hostname - use stdin.\n1');
    expect(await s.executeCommand('su camille -c "wall -n bonjour"')).toBe('wall: --nobanner is available only for root');
  });

  it('expiry -c warns inside the warning period and answers by exit status', async () => {
    const s = await lab();
    await s.executeCommand('chage -M 10 -W 7 -d $(( $(date +%s) / 86400 - 5 )) camille');
    expect(await s.executeCommand('su camille -c "expiry -c"; echo $?')).toBe('Your password will expire in 5 days.\n0');
    expect(await s.executeCommand('expiry -c -f; echo $?')).toMatch(/^expiry: options -c and -f conflict\nUsage: expiry \[options\]\n[\s\S]*\n2$/);
  });

  it('unix_chkpwd checks a NUL-terminated password and refuses a terminal', async () => {
    const s = await lab();
    expect(await s.executeCommand("printf 'Secret2024!\\0' | /usr/sbin/unix_chkpwd camille nullok; echo $?")).toBe('0');
    expect(await s.executeCommand("printf 'faux\\0' | /usr/sbin/unix_chkpwd camille nullok; echo $?")).toBe('7');
    expect(await s.executeCommand('/usr/sbin/unix_chkpwd camille nullok; echo $?')).toBe(
      'This binary is not designed for running in this way\n-- the system administrator has been informed\n4',
    );
    expect(await s.executeCommand('grep unix_chkpwd /var/log/auth.log | cut -d" " -f5-')).toBe(
      'unix_chkpwd[' + (await s.executeCommand("grep 'password check failed' /var/log/auth.log | sed 's/.*unix_chkpwd\\[\\([0-9]*\\)\\].*/\\1/'")) + ']: password check failed for user (camille)\n'
        + 'unix_chkpwd[' + (await s.executeCommand("grep 'inappropriate' /var/log/auth.log | sed 's/.*unix_chkpwd\\[\\([0-9]*\\)\\].*/\\1/'")) + ']: inappropriate use of Unix helper binary [UID=0]',
    );
  });

  it('pam_extrausers_chkpwd knows only the extrausers database', async () => {
    const s = await lab();
    expect(await s.executeCommand("printf 'Secret2024!\\0' | /usr/sbin/pam_extrausers_chkpwd camille nullok; echo $?")).toBe('9');
  });
});
