/*
 * Probe: `copy` between the ASA and ftp:, http:, scp:, smb: and tftp: servers, `copy /pcap capture:`, `verify`, `show file`,
 * `tftp-server` with `configure net` and `write net`, `ssh stricthostkeycheck`, and the questions a terminal asks before a file moves.
 * Authority: official_docs/cisco/asa, command reference (copy, verify, show file, tftp-server, configure net, write net, ssh
 * stricthostkeycheck, delete), and published ASA transcripts for the order of the questions and the lines of a finished copy.
 * On the previous sources 14 of the 15 cases fall; the one that passes is the witness, which only needs the lab.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { AsaShell } from '@/network/devices/firewall/vendors/asa/AsaShell';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxSftpFSAdapter } from '@/network/protocols/ssh/sftp/LinuxSftpFSAdapter';
import { TftpServer } from '@/network/tftp/TftpSession';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { answeredOn } from '../../../support/interactionPlan';
import { restoreProductionDefaults } from '../../../support/productionDefaults';

interface Cli { executeCommand(line: string): Promise<string> }

async function type(device: Cli, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
}

const REFUSED = /ERROR: %|% Invalid|% Incomplete/;
const MD5_OF_HELLO = 'b1946ac92492d2347c6235b4d2611184';

beforeEach(() => {
  restoreProductionDefaults();
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter();
});

async function lab() {
  const fw = new AsaFirewall('firewall-cisco', 'HQ', 0, 0);
  const server = new LinuxServer('linux-server', 'SRV', 0, 0);
  server.powerOn();
  new Cable('out').connect(fw.getPort('GigabitEthernet0/1')!, server.getPort('eth0')!);
  await type(server, 'sudo ip addr add 203.0.113.10/24 dev eth0', 'sudo ip link set eth0 up');
  await type(fw, 'enable', 'configure terminal', 'interface GigabitEthernet0/1', 'nameif outside', 'ip address 203.0.113.1 255.255.255.0', 'no shutdown', 'exit');
  const root = async (command: string): Promise<string> => {
    const machine = server as unknown as { executor: { runAsUser<T>(user: string, work: () => Promise<T>): Promise<T> } };
    return String(await machine.executor.runAsUser('root', () => server.executeCommand(command))).trim();
  };
  await root("useradd -m ops; echo 'ops:s3cret' | chpasswd; echo hello > /home/ops/hello.txt; chown ops:ops /home/ops/hello.txt");
  const shell = new AsaShell(fw);
  shell.execute('enable');
  shell.execute('configure terminal');
  const dialogue = (line: string, ...answers: string[]): Promise<string[]> => answeredOn((typed) => fw.executeCommand(typed), shell.interactionPlanFor(line), ...answers);
  return { fw, server, root, shell, dialogue };
}

type Lab = Awaited<ReturnType<typeof lab>>;

async function withTftp(built: Lab): Promise<Lab & { stop: () => void }> {
  await built.root('mkdir -p /srv/tftp; chmod 777 /srv/tftp; cp /home/ops/hello.txt /srv/tftp/hello.txt');
  const { vfs } = (built.server as unknown as { executor: { vfs: ConstructorParameters<typeof LinuxSftpFSAdapter>[0] } }).executor;
  const service = new TftpServer(built.server, { fs: new LinuxSftpFSAdapter(vfs, 0, 0), rootPath: '/srv/tftp' });
  service.start();
  return { ...built, stop: () => { service.stop(); } };
}

describe('copying with a server', () => {
  it('witness: the lab carries traffic', async () => {
    const { fw } = await lab();
    expect(await type(fw, 'ping 203.0.113.10')).toContain('100 percent');
  });

  it('TFTP: brings a file and sends the configuration with its checksum', async () => {
    const { fw, root } = await withTftp(await lab());
    expect(await type(fw, 'copy tftp://203.0.113.10/hello.txt disk0:/h.txt'))
      .toBe('Accessing tftp://203.0.113.10/hello.txt...\n!\nWriting file disk0:/h.txt...\n!\n6 bytes copied in 0.210 secs');
    expect(await type(fw, 'more h.txt')).toBe('hello\n');
    expect(await type(fw, 'copy running-config tftp:203.0.113.10/hq.cfg;int=outside')).toMatch(/^\nCryptochecksum: [0-9a-f]{8} [0-9a-f]{8} [0-9a-f]{8} [0-9a-f]{8}\n!+\n\d+ bytes copied in 0\.210 secs$/);
    expect(await root('cat /srv/tftp/hq.cfg')).toContain('hostname HQ');
    expect(await type(fw, 'copy tftp://203.0.113.10/none.txt disk0:/n.txt')).toMatch(/^%Error opening tftp:\/\/203\.0\.113\.10\/none\.txt \(/);
  });

  it('FTP: ignores the password of the URL and asks for it, in both transfer types', async () => {
    const { fw, root, dialogue } = await lab();
    await root("apt install -y vsftpd; sed -i 's/^#write_enable=YES/write_enable=YES/' /etc/vsftpd.conf; systemctl restart vsftpd");
    expect(await type(fw, 'copy ftp://ops:s3cret@203.0.113.10/hello.txt disk0:/h.txt')).toMatch(/^%Error opening ftp:\/\/203\.0\.113\.10\/hello\.txt \(/);
    const said = await dialogue('copy /noconfirm ftp://ops:wrong@203.0.113.10/hello.txt disk0:/h.txt', 's3cret');
    expect(said).toContain('Source password []? ');
    expect(said).not.toContain('Source filename [hello.txt]? ');
    expect(await type(fw, 'more h.txt')).toBe('hello\n');
    await dialogue('copy /noconfirm disk0:/h.txt ftp://ops@203.0.113.10/ascii.txt;type=an', 's3cret');
    expect(await root('cat /home/ops/ascii.txt')).toBe('hello');
    expect(await type(fw, 'copy ftp://203.0.113.10/x;type=zz disk0:/x')).toMatch(REFUSED);
  });

  it('HTTP: brings a file, and says what a missing one is', async () => {
    const { fw, root } = await lab();
    await root('apt install -y nginx; cp /home/ops/hello.txt /var/www/html/hello.txt; systemctl start nginx');
    expect(await type(fw, 'copy http://203.0.113.10/hello.txt disk0:/h.txt')).toContain('6 bytes copied');
    expect(await type(fw, 'more h.txt')).toBe('hello\n');
    expect(await type(fw, 'copy http://203.0.113.10/none.txt disk0:/n.txt')).toMatch(/^%Error opening http:\/\/203\.0\.113\.10\/none\.txt \(/);
  });

  it('SCP: asks whether the host key is trusted, once, then copies both ways', async () => {
    const { fw, root, dialogue } = await lab();
    await root('systemctl start ssh');
    expect(await type(fw, 'copy scp://ops:s3cret@203.0.113.10/hello.txt disk0:/h.txt')).toContain('Host key verification failed');
    const said = await dialogue('copy scp://ops@203.0.113.10//home/ops/hello.txt disk0:', 'yes', '', '', 's3cret', '', '');
    const text = said.join('\n');
    expect(text).toMatch(/^The authenticity of host '203\.0\.113\.10 \(203\.0\.113\.10\)' can't be established\.\n(RSA|ECDSA|ED25519) key fingerprint is ([0-9a-f]{2}:){15}[0-9a-f]{2}\.\nAre you sure you want to continue connecting \(yes\/no\)\? \nWarning: Permanently added '203\.0\.113\.10' \(\1\) to the list of known hosts\./);
    expect(said.filter((line) => line.endsWith('? ') && line.includes('['))).toEqual([
      'Address or name of remote host [203.0.113.10]? ', 'Source username [ops]? ', 'Source password []? ', 'Source filename [/home/ops/hello.txt]? ', 'Destination filename [hello.txt]? ',
    ]);
    expect(await type(fw, 'more hello.txt')).toBe('hello\n');
    expect(await type(fw, 'copy disk0:/hello.txt scp://ops:s3cret@203.0.113.10/back.txt')).toContain('6 bytes copied');
    expect(await root('cat /home/ops/back.txt')).toBe('hello');
    expect(await type(fw, 'copy scp://ops:wrong@203.0.113.10/hello.txt disk0:/w.txt')).toContain('(Permission denied)');
  });

  it('SCP: takes any new key without a question once the check is off, and refuses an unwanted one', async () => {
    const { fw, root, dialogue } = await lab();
    await root('systemctl start ssh');
    const refused = await dialogue('copy /noconfirm scp://ops:s3cret@203.0.113.10/hello.txt disk0:/h.txt', 'no');
    expect(refused.join('\n')).not.toContain('Permanently added');
    expect(await type(fw, 'more h.txt')).toContain('No such file');
    await type(fw, 'no ssh stricthostkeycheck');
    expect(await type(fw, 'show running-config ssh')).toContain('no ssh stricthostkeycheck');
    expect(await type(fw, 'copy scp://ops:s3cret@203.0.113.10/hello.txt disk0:/h.txt')).toContain('6 bytes copied');
  });

  it('SMB: brings a file and sends one', async () => {
    const { fw, server, root } = await lab();
    await root('mkdir -p /srv/work; chown ops /srv/work; cp /home/ops/hello.txt /srv/work/hello.txt');
    server.writeFileFromEditor('/etc/samba/smb.conf', '[global]\n   workgroup = LAB\n\n[work]\n   path = /srv/work\n   writable = yes\n   valid users = ops\n');
    await root('systemctl start smbd');
    expect(await type(fw, 'copy smb://ops:s3cret@203.0.113.10/work/hello.txt disk0:/h.txt')).toContain('6 bytes copied');
    expect(await type(fw, 'more h.txt')).toBe('hello\n');
    expect(await type(fw, 'copy disk0:/h.txt smb://ops:s3cret@203.0.113.10/work/back.txt')).toContain('6 bytes copied');
    expect(await root('cat /srv/work/back.txt')).toBe('hello');
    expect(await type(fw, 'copy smb://ops:bad@203.0.113.10/work/hello.txt disk0:/z.txt')).toContain('(Permission denied)');
    expect(await type(fw, 'copy smb://ops:s3cret@203.0.113.10/work/none.txt disk0:/z.txt')).toContain('(No such file or directory)');
  });

  it('refuses a copy between two servers, an unknown interface and an unknown host', async () => {
    const { fw } = await lab();
    expect(await type(fw, 'copy tftp://203.0.113.10/a http://203.0.113.10/a')).toMatch(REFUSED);
    expect(await type(fw, 'copy tftp://203.0.113.10/a;int=nowhere disk0:/a')).toMatch(REFUSED);
    expect(await type(fw, 'copy tftp://nobody.example/a disk0:/a')).toBe('?Invalid host address or name\n%Error parsing filename (No such device)');
  });

  it('sends through the interface that is named, not through the route', async () => {
    const { fw } = await withTftp(await lab());
    await type(fw, 'interface GigabitEthernet0/2', 'nameif spare', 'ip address 198.51.100.1 255.255.255.0', 'no shutdown', 'exit');
    expect(await type(fw, 'copy spare tftp://203.0.113.10/hello.txt disk0:/s.txt')).toMatch(/^%Error opening/);
    expect(await type(fw, 'copy outside tftp://203.0.113.10/hello.txt disk0:/o.txt')).toContain('6 bytes copied');
  });
});

describe('the default TFTP server', () => {
  it('completes configure net, write net and copy tftp:', async () => {
    const { fw, root } = await withTftp(await lab());
    await type(fw, 'tftp-server outside 203.0.113.10 hq.cfg');
    expect(await type(fw, 'show running-config tftp-server')).toBe('tftp-server outside 203.0.113.10 hq.cfg');
    expect(await type(fw, 'write net')).toContain('bytes copied');
    expect(await root('cat /srv/tftp/hq.cfg')).toContain('tftp-server outside 203.0.113.10 hq.cfg');
    await root("echo 'name 10.9.9.9 fromnet' > /srv/tftp/other.cfg");
    await type(fw, 'configure net 203.0.113.10:/other.cfg');
    expect(await type(fw, 'show running-config name')).toContain('name 10.9.9.9 fromnet');
    expect(await type(fw, 'copy tftp: disk0:/kept.cfg')).toContain('bytes copied');
    await type(fw, 'no tftp-server');
    expect(await type(fw, 'show running-config tftp-server')).toBe('');
    expect(await type(fw, 'write net')).toMatch(REFUSED);
  });
});

describe('captures, checksums and file views', () => {
  it('writes a raw capture that tcpdump reads', async () => {
    const { fw, root } = await withTftp(await lab());
    await type(fw, 'capture CAP interface outside', 'ping 203.0.113.10');
    expect(await type(fw, 'copy /pcap capture:CAP tftp://203.0.113.10/cap.pcap')).toContain('bytes copied');
    expect(await root('tcpdump -n -r /srv/tftp/cap.pcap')).toContain('203.0.113.1 > 203.0.113.10: ICMP echo request');
    expect(await type(fw, 'copy /pcap capture:NONE disk0:/n.pcap')).toMatch(REFUSED);
    expect(await type(fw, 'copy /pcap running-config disk0:/n.pcap')).toMatch(REFUSED);
  });

  it('computes and compares a checksum, on the flash and on a server', async () => {
    const { fw } = await withTftp(await lab());
    await type(fw, 'copy tftp://203.0.113.10/hello.txt disk0:/h.txt');
    expect(await type(fw, 'verify /md5 h.txt')).toBe(`!Done!\nverify /MD5 (disk0:/h.txt) = ${MD5_OF_HELLO}`);
    expect(await type(fw, 'verify /md5 tftp://203.0.113.10/hello.txt')).toContain(MD5_OF_HELLO);
    expect(await type(fw, `verify /md5 h.txt ${MD5_OF_HELLO}`)).toBe(`!Done!\nVerified (disk0:/h.txt) = ${MD5_OF_HELLO}`);
    expect(await type(fw, 'verify /md5 h.txt 00')).toBe(`!Done!\n%Error verifying disk0:/h.txt\nComputed signature  = ${MD5_OF_HELLO}\nSubmitted signature = 00`);
    expect(await type(fw, 'verify /sha-512 h.txt')).toMatch(/^!Done!\nverify \/SHA-512 \(disk0:\/h\.txt\) = [0-9a-f]{128}$/);
    expect(await type(fw, 'verify h.txt')).toBe('%ERROR: Signature algorithm not supported for file disk0:/h.txt.');
    expect(await type(fw, 'verify /md5 none.txt')).toContain('No such file or directory');
  });

  it('shows the file system, the descriptors and a file', async () => {
    const { fw } = await withTftp(await lab());
    await type(fw, 'copy tftp://203.0.113.10/hello.txt disk0:/h.txt');
    expect(await type(fw, 'show file system')).toMatch(/^File Systems:\n\n {3}Size\(b\) {5}Free\(b\) {4}Type Flags Prefixes\n\* \d+ +\d+ +disk {4}rw {5}disk0: flash:$/);
    expect(await type(fw, 'show file descriptors')).toBe('No open file descriptors');
    expect(await type(fw, 'show file information disk0:/h.txt')).toBe('disk0:/h.txt:\n  type is ascii text\n  file size is 6 bytes');
  });
});

describe('the questions of a terminal', () => {
  it('asks for both names, and before writing over a file', async () => {
    const { fw, dialogue } = await lab();
    const said = await dialogue('copy running-config disk0:/a.cfg', '', '');
    expect(said).toContain('Source filename [running-config]? ');
    expect(said).toContain('Destination filename [a.cfg]? ');
    const kept = await dialogue('copy startup-config disk0:/a.cfg', '', 'n');
    expect(kept).toContain('%Warning:There is a file already existing with this name');
    expect(kept).toContain('Do you want to over write? [confirm]');
    expect(kept.join('\n')).not.toContain('copied');
    expect(await type(fw, 'more a.cfg')).toContain('hostname HQ');
    expect((await dialogue('copy running-config startup-config', '')).join('\n')).toContain('Source filename [running-config]? \nBuilding configuration');
  });

  it('confirms a deletion and asks for the names of the others', async () => {
    const { fw, shell, dialogue } = await lab();
    await type(fw, 'copy running-config disk0:/a.cfg');
    expect(await dialogue('delete a.cfg', '', 'n')).toEqual(['', 'Delete filename [a.cfg]? ', '', 'Delete disk0:/a.cfg? [confirm]']);
    expect(await type(fw, 'dir')).toContain('a.cfg');
    await dialogue('rename a.cfg b.cfg', '', 'c.cfg');
    await dialogue('delete c.cfg', '', '');
    expect(await type(fw, 'dir')).not.toContain('.cfg');
    expect(await dialogue('mkdir d', '')).toEqual(['', 'Create directory filename [d]? ', 'Created dir disk0:/d']);
    expect(await dialogue('rmdir d', '')).toEqual(['', 'Remove directory filename [d]? ']);
    expect(shell.interactionPlanFor('delete /noconfirm a.cfg')).toBeNull();
    expect(shell.interactionPlanFor('copy /noconfirm running-config disk0:/a.cfg')).toBeNull();
  });
});
