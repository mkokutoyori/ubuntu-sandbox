/**
 * Probe: `systemd-analyze verify` and `dot`, and the journal lines for a unit file systemd cannot read in full.
 *
 * Authority: systemd v249.11, src/analyze/analyze-verify.c, src/analyze/analyze.c (`dot`), src/shared/conf-parser.c (`next_assignment`,
 * `parse_line`), src/core/load-fragment-gperf.gperf.in (the key names), src/core/transaction.c.
 *
 * Measured before the change: both verbs answered `Unknown command verb`, and a misspelt key (`Typ=`) or section (`[Servce]`) was dropped
 * without a word at `systemctl daemon-reload`.
 * Discriminated against the parent tree: 14 of the 16 cases fall. The two that pass either way are the witnesses, named as such.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = (line: string): Promise<string> => server.executeCommand(line);
const write = (path: string, ...lines: string[]): Promise<string> => run(`printf '%s\\n' ${lines.map((line) => `'${line}'`).join(' ')} > ${path}`);

beforeEach(() => {
  server = new LinuxServer('linux-server', 'SRV');
  server.powerOn();
});

describe('systemd-analyze verify', () => {
  it('says nothing about a sound unit', async () => {
    await write('/root/good.service', '[Unit]', 'Description=Good', '[Service]', 'ExecStart=/usr/bin/sleep 5', '[Install]', 'WantedBy=multi-user.target');
    expect(await run('systemd-analyze verify /root/good.service 2>&1; echo rc=$?')).toBe('rc=0');
  });

  it('reports keys and sections it does not know, in the order of the file, without failing', async () => {
    await write('/root/a.service', '[Unit]', 'Zorg=1', '[Servce]', 'A=1', '[Service]', 'Typ=oneshot', 'X-Own=1', 'ExecStart=/usr/bin/true', 'BusPolicy=a');
    expect(await run('systemd-analyze verify /root/a.service 2>&1; echo rc=$?')).toBe([
      "/root/a.service:2: Unknown key name 'Zorg' in section 'Unit', ignoring.",
      "/root/a.service:3: Unknown section 'Servce'. Ignoring.",
      "/root/a.service:6: Unknown key name 'Typ' in section 'Service', ignoring.",
      '/root/a.service:9: Support for option BusPolicy= has been removed and it is ignored',
      'rc=0',
    ].join('\n'));
  });

  it('takes a relative path and reads the drop-ins beside the file', async () => {
    await run('mkdir -p /root/a.service.d');
    await write('/root/a.service', '[Service]', 'ExecStart=/usr/bin/true');
    await write('/root/a.service.d/x.conf', '[Service]', 'Nope=1');
    expect(await run('cd /root; systemd-analyze verify ./a.service 2>&1')).toBe("/root/a.service.d/x.conf:2: Unknown key name 'Nope' in section 'Service', ignoring.");
  });

  it('names a program that is absent and one that cannot be executed', async () => {
    await write('/root/a.service', '[Service]', 'ExecStart=/usr/bin/nothere', 'ExecReload=/etc/hosts');
    expect(await run('systemd-analyze verify /root/a.service 2>&1; echo rc=$?')).toBe(
      'a.service: Command /usr/bin/nothere is not executable: No such file or directory\n'
      + 'a.service: Command /etc/hosts is not executable: Permission denied\nrc=1');
  });

  it('leaves out a command whose failure is ignored', async () => {
    await write('/root/a.service', '[Service]', 'ExecStartPre=-/usr/bin/nothere', 'ExecStart=/usr/bin/true');
    expect(await run('systemd-analyze verify /root/a.service 2>&1; echo rc=$?')).toBe('rc=0');
  });

  it('refuses a unit whose requirement is absent, and only that', async () => {
    await write('/root/a.service', '[Unit]', 'Wants=other.service', 'Requires=nope.service', '[Service]', 'ExecStart=/usr/bin/true');
    expect(await run('systemd-analyze verify /root/a.service 2>&1; echo rc=$?')).toBe('a.service: Failed to create a.service/start: Unit nope.service not found.\nrc=1');
  });

  it('finds a requirement in the directory of the file', async () => {
    await write('/root/a.service', '[Unit]', 'Requires=b.service', '[Service]', 'ExecStart=/usr/bin/true');
    await write('/root/b.service', '[Service]', 'ExecStart=/usr/bin/true', 'Typo=1');
    expect(await run('systemd-analyze verify /root/a.service 2>&1; echo rc=$?')).toBe("/root/b.service:3: Unknown key name 'Typo' in section 'Service', ignoring.\nrc=0");
  });

  it('refuses a unit whose settings do not hold together', async () => {
    await write('/root/b.service', '[Service]', 'Type=oneshot');
    expect(await run('systemd-analyze verify /root/b.service 2>&1; echo rc=$?')).toBe(
      'b.service: Service has no ExecStart=, ExecStop=, or SuccessAction=. Refusing.\nUnit b.service has a bad unit file setting.\nrc=1');
  });

  it('refuses what is not a unit name and a file that does not exist', async () => {
    expect(await run('systemd-analyze verify /root/zz.txt /root/none.service 2>&1; echo rc=$?')).toBe(
      'Failed to prepare filename /root/zz.txt: Invalid argument\nUnit none.service not found.\nrc=1');
  });

  it('asks man for the pages of Documentation=, unless --man=no', async () => {
    await write('/root/a.service', '[Unit]', 'Documentation=man:zorglub(8)', '[Service]', 'ExecStart=/usr/bin/true');
    expect(await run('systemd-analyze verify /root/a.service 2>&1; echo rc=$?')).toBe("a.service: Command 'man zorglub(8)' failed with code 16\nrc=1");
    expect(await run('systemd-analyze verify --man=no /root/a.service 2>&1; echo rc=$?')).toBe('rc=0');
    expect(await run('systemd-analyze verify --man=perhaps /root/a.service 2>&1')).toBe('Failed to parse boolean argument to --man: perhaps.');
  });

  it('warns that a socket has no service', async () => {
    await write('/root/lone.socket', '[Socket]', 'ListenStream=9000');
    expect(await run('systemd-analyze verify /root/lone.socket 2>&1; echo rc=$?')).toBe('lone.socket: service lone.service not loaded, socket cannot be started.\nrc=1');
  });
});

describe('the journal after daemon-reload', () => {
  it('names the keys and sections systemd ignores, as warnings', async () => {
    await write('/etc/systemd/system/a.service', '[Service]', 'Typ=oneshot', 'ExecStart=/usr/bin/true', '[Servce]');
    await run('systemctl daemon-reload');
    const shown = await run('journalctl -p warning -o cat | grep a.service');
    expect(shown).toBe("/etc/systemd/system/a.service:2: Unknown key name 'Typ' in section 'Service', ignoring.\n/etc/systemd/system/a.service:4: Unknown section 'Servce'. Ignoring.");
    expect(await run('journalctl -p err -o cat | grep a.service')).toBe('');
  });

  it('witness: the units the machine ships are read without a complaint', async () => {
    expect(await run('systemctl daemon-reload; journalctl -o cat | grep -c "Unknown "')).toBe('0');
  });
});

describe('systemd-analyze dot', () => {
  it('draws the edges of the units that match', async () => {
    const graph = await run('systemd-analyze dot ssh.service 2>/dev/null');
    expect(graph.split('\n')[0]).toBe('digraph systemd {');
    expect(graph.split('\n').at(-1)).toBe('}');
    expect(graph).toContain('\t"multi-user.target"->"ssh.service" [color="grey66"];');
    expect(graph).toContain('\t"ssh.service"->"sysinit.target" [color="black"];');
    expect(graph).toContain('\t"ssh.service"->"network.target" [color="green"];');
    expect(graph.split('\n').slice(1, -1).every((line) => line.includes('"ssh.service"'))).toBe(true);
  });

  it('narrows to orders or requirements, and to destinations', async () => {
    expect(await run('systemd-analyze dot --order ssh.service 2>/dev/null | grep -c color=')).toBe(await run('systemd-analyze dot ssh.service 2>/dev/null | grep -c green'));
    const towards = await run('systemd-analyze dot --require --from-pattern=ssh.service --to-pattern="shutdown.*" 2>/dev/null');
    expect(towards).toBe('digraph systemd {\n\t"ssh.service"->"shutdown.target" [color="red"];\n}');
  });

  it('witness: systemctl show gives the same requirements', async () => {
    expect(await run('systemctl show -p Requires --value ssh')).toContain('sysinit.target');
  });
});
