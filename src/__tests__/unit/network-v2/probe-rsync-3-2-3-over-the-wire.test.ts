/**
 * rsync 3.2.3 (jammy): the programme, its remote-shell mode and its daemon.
 *
 * Authority: the sources of tag v3.2.3 (options.c, flist.c, generator.c, receiver.c, sender.c, hlink.c, acls.c,
 * main.c, clientserver.c, authenticate.c, access.c, log.c, loadparm.c), read for the messages, the option table,
 * the quick check, the itemized flags and the daemon conversation; rsync.service of the jammy package.
 *
 * Before: `rsync` was a stub that printed the same byte counts for every call, never compared a file, had no
 * daemon, and `systemctl start rsync` opened nothing. Measured with `git stash` on the thirteen cases: twelve
 * fall. The one that passes either way is the witness ("the laboratory": ping, ssh and an unlistened port 873).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';

let client: LinuxServer;
let server: LinuxServer;
let cable: Cable;
const near = (line: string): Promise<string> => client.executeCommand(line);
const far = (line: string): Promise<string> => server.executeCommand(line);

async function framesDuring(work: () => Promise<unknown>): Promise<number> {
  const count = (): number => client.getPort('eth0')!.getCounters().framesOut;
  const before = count();
  await work();
  return count() - before;
}

beforeEach(async () => {
  client = new LinuxServer('linux-server', 'A', 0, 0);
  server = new LinuxServer('linux-server', 'B', 0, 0);
  client.powerOn();
  server.powerOn();
  cable = new Cable('c');
  cable.connect(client.getPort('eth0')!, server.getPort('eth0')!);
  await near('ip addr add 10.0.0.1/24 dev eth0; ip link set eth0 up');
  await far('ip addr add 10.0.0.2/24 dev eth0; ip link set eth0 up');
  await near('mkdir -p src/sub; echo hello > src/a.txt; echo world > src/sub/b.txt; ln -s a.txt src/l; chmod 600 src/sub/b.txt');
});

const daemonFile = `cat > /etc/rsyncd.conf <<'EOF'
uid = root
gid = root
[pub]
  path = /srv/pub
  comment = Public files
  exclude = *.key
[up]
  path = /srv/up
  read only = no
  auth users = alice
  secrets file = /etc/rsyncd.secrets
  list = no
[far]
  path = /srv/pub
  hosts allow = 192.0.2.0/24
EOF`;

async function startDaemon(): Promise<void> {
  await far('mkdir -p /srv/pub /srv/up; echo doc > /srv/pub/doc.txt; echo secret > /srv/pub/x.key; echo alice:sesame > /etc/rsyncd.secrets; chmod 600 /etc/rsyncd.secrets');
  await far(daemonFile);
  await far('systemctl enable --now rsync');
}

describe('rsync between two directories', () => {
  it('copies what is missing, then nothing, then only what changed', async () => {
    const first = await near('rsync -av src/ dst/');
    expect(first).toMatch(/^sending incremental file list\ncreated directory dst\n\.\/\na\.txt\nl -> a\.txt\nsub\/\nsub\/b\.txt\n\nsent \d+ bytes  received \d+ bytes  [\d,.]+ bytes\/sec\ntotal size is 17  speedup is 0\.\d\d$/);
    expect(await near('diff -r src dst && stat -c %a dst/sub/b.txt')).toBe('600');
    expect(await near('rsync -a -i src/ dst/')).toBe('');
    await near('echo more >> src/a.txt; echo stale > dst/old');
    expect(await near('rsync -ai --delete src/ dst/')).toMatch(/^\*deleting {3}old\n>f\.s[.t]\.{6} a\.txt$/);
    expect(await near('ls dst')).not.toContain('old');
  });

  it('does nothing with -n and says so', async () => {
    expect(await near('rsync -avn src/ dst/')).toMatch(/ \(DRY RUN\)$/);
    expect(await near('ls dst')).toContain('No such file or directory');
  });

  it('sends only the blocks the other side lacks', async () => {
    await near('seq 1 20000 > src/big; rsync -a src/ dst; echo changed >> src/big');
    const report = await near('rsync -a --no-whole-file --stats src/ dst');
    const literal = Number(/Literal data: ([\d,]+) bytes/.exec(report)?.[1].replace(',', ''));
    expect(literal).toBeLessThan(800);
    expect(report).toMatch(/Matched data: 10\d,\d{3} bytes/);
    expect(await near('cmp src/big dst/big && echo same')).toBe('same');
  });

  it('filters, prunes and hard-links against an earlier copy', async () => {
    await near('rsync -a src/ day1; echo new > src/n');
    expect(await near('rsync -ai --link-dest=../day1 src/ day2')).toMatch(/^(\.d\S+ \.\/\n|cd\S+ \.\/\n)?>f\+{9} n$/);
    expect(await near('stat -c "%h %F" day2/a.txt day2/n day2/l')).toBe('2 regular file\n1 regular file\n2 symbolic link');
    expect(await near('ln src/l hard; ln -L src/l real; stat -c %F hard real')).toBe('symbolic link\nregular file');
    await near("rsync -am --include='*/' --include='b*' --exclude='*' src/ only");
    expect(await near('find only -type f')).toBe('only/sub/b.txt');
  });

  it('keeps hard links, ACLs and file capabilities when asked', async () => {
    await near('ln src/a.txt src/z; useradd -m eve; setfacl -m u:eve:rw src/a.txt; cp /bin/ping src/p; setcap cap_net_raw=ep src/p');
    expect(await near('rsync -aHAXi src/ kept')).toContain('hf+++++++++ z => a.txt');
    expect(await near('stat -c %h kept/z; getfacl -c kept/a.txt | grep eve; getcap kept/p')).toBe('2\nuser:eve:rw-\nkept/p cap_net_raw=ep');
    await near('rsync -a src/ plain');
    expect(await near('stat -c %h plain/z; getfacl -c plain/a.txt | grep eve; getcap plain/p')).toBe('1');
    expect(await near('rsync -aHAXi src/ kept')).toBe('');
  });

  it('refuses in the words of rsync, with its exit statuses', async () => {
    expect(await near('rsync nofile dst; echo $?')).toBe([
      'rsync: [sender] link_stat "/root/nofile" failed: No such file or directory (2)',
      'rsync error: some files/attrs were not transferred (see previous errors) (code 23) at main.c(1330) [sender=3.2.3]', '23'].join('\n'));
    expect(await near('rsync --foo; echo $?')).toBe('rsync: --foo: unknown option\nrsync error: syntax or usage error (code 1) at main.c(1795) [client=3.2.3]\n1');
    expect(await near('rsync -av a:b c:d; echo $?')).toContain('The source and destination cannot both be remote.');
  });
});

describe('rsync over ssh', () => {
  beforeEach(async () => { await far('useradd -m carol; echo carol:pw | chpasswd'); });

  it('the laboratory answers, and nothing listens on 873', async () => {
    expect(await near('ping -c 1 10.0.0.2')).toContain('0% packet loss');
    expect(await near('sshpass -p pw ssh -o StrictHostKeyChecking=no carol@10.0.0.2 whoami')).toContain('carol');
    expect(await far('ss -ltn')).not.toContain(':873');
  });

  it('pushes and pulls as the remote account', async () => {
    expect(await near('sshpass -p pw rsync -az src/ carol@10.0.0.2:copy/; echo $?')).toBe('0');
    expect(await far('stat -c "%U %a" /home/carol/copy/sub/b.txt; cat /home/carol/copy/a.txt')).toBe('carol 600\nhello');
    expect(await near('sshpass -p pw rsync -ai carol@10.0.0.2:copy/ back/')).toContain('>f+++++++++ sub/b.txt');
    expect(await near('diff -r src back && echo same')).toBe('same');
    expect(await near('sshpass -p pw rsync -a src/ carol@10.0.0.2:/opt/x/; echo $?')).toContain('rsync: [Receiver] mkdir "/opt/x" failed: Permission denied (13)');
    expect(await near('sshpass -p pw rsync -a src/ carol@10.0.0.2:/root/x/; echo $?')).toContain('rsync: [Receiver] ERROR: cannot stat destination "/root/x/": Permission denied (13)');
  });

  it('puts the file on the wire: a large one costs frames that an unchanged one does not', async () => {
    await near('head -c 60000 /dev/urandom > src/big');
    const push = (): Promise<string> => near('sshpass -p pw rsync -a src/ carol@10.0.0.2:copy/');
    const whole = await framesDuring(push);
    const unchanged = await framesDuring(push);
    expect(whole - unchanged).toBeGreaterThan(35);
  });

  it('asks for the password on the terminal', async () => {
    const program = (client as unknown as { rsyncOnTerminal(args: string[]): ((terminal: { print(line: string): void; ask(prompt: string, hidden: boolean): Promise<string> }) => Promise<unknown>) | null })
      .rsyncOnTerminal(['-a', 'src/a.txt', 'carol@10.0.0.2:t.txt']);
    const prompts: string[] = [];
    await program?.({ print: () => undefined, ask: async (prompt) => { prompts.push(prompt); return prompt.includes('password') ? 'pw' : 'yes'; } });
    expect(prompts[prompts.length - 1]).toBe("carol@10.0.0.2's password: ");
    expect(await far('cat /home/carol/t.txt')).toBe('hello');
  });
});

describe('rsync --daemon', () => {
  it('listens on 873 for the unit, lists its modules and serves them', async () => {
    await startDaemon();
    expect(await far('systemctl is-active rsync; ss -ltnp | grep -c :873')).toBe('active\n1');
    expect(await near('rsync 10.0.0.2::')).toBe('pub            \tPublic files\nfar            \t');
    expect(await near('rsync -a rsync://10.0.0.2/pub/ got; ls got')).toBe('doc.txt');
    const seen = await framesDuring(() => near('rsync 10.0.0.2::pub'));
    expect(seen).toBeGreaterThan(4);
    await far('systemctl stop rsync');
    expect(await near('rsync 10.0.0.2::; echo $?')).toMatch(/^rsync: \[Receiver\] failed to connect to 10\.0\.0\.2 \(10\.0\.0\.2\): Connection refused \(111\)\n.*\n10$/);
  });

  it('decides on read only, hosts allow, the module name and the secret', async () => {
    await startDaemon();
    expect(await near('rsync -a src/ 10.0.0.2::pub')).toContain('ERROR: module is read only');
    expect(await near('rsync 10.0.0.2::far')).toContain('@ERROR: access denied to far from UNKNOWN (10.0.0.1)');
    expect(await near('rsync 10.0.0.2::zip')).toContain("@ERROR: Unknown module 'zip'");
    expect(await near('RSYNC_PASSWORD=bad rsync -a src/ alice@10.0.0.2::up; echo $?')).toMatch(/^@ERROR: auth failed on module up\n.*\(code 5\).*\n5$/);
    expect(await far('ls /srv/up')).toBe('');
    expect(await near('RSYNC_PASSWORD=sesame rsync -a src/ alice@10.0.0.2::up; echo $?')).toBe('0');
    expect(await far('cat /srv/up/sub/b.txt')).toBe('world');
    const journal = await far('journalctl -t rsyncd -o cat');
    expect(journal).toContain('auth failed on module up from UNKNOWN (10.0.0.1) for alice: password mismatch');
    expect(journal).toContain('rsync to up/ from alice@UNKNOWN (10.0.0.1)');
  });

  it('is also a programme: --daemon with a pid file and a log file, until it is killed', async () => {
    await far('mkdir -p /srv; echo t > /srv/t');
    await far("printf 'pid file=/run/rsyncd.pid\\nlog file=/var/log/rsyncd.log\\nport=8730\\n[m]\\npath=/srv\\n' > /etc/rsyncd.conf; rsync --daemon");
    expect(await near('rsync --port=8730 10.0.0.2::m/t copy; cat copy')).toBe('t');
    expect(await far('grep -c "rsync on m/t from UNKNOWN (10.0.0.1)" /var/log/rsyncd.log')).toBe('1');
    await far('kill $(cat /run/rsyncd.pid)');
    expect(await near('rsync --port=8730 10.0.0.2::m/t copy')).toContain('Connection refused (111)');
  });
});
