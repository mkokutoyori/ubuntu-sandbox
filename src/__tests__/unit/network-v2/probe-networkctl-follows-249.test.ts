/**
 * Probe — networkctl reads what systemd-networkd 249 wrote, and says what networkctl.c says.
 *
 * Source: systemd v249, src/network/networkctl.c (help, options, verbs, list, status, lldp, label, messages), networkd-link.c
 * (link_update_operstate, link_check_ready), networkd-state-file.c (/run/systemd/netif), networkd-json.c (--json), format-table.c
 * (alignment, ellipsis), networkd-link-bus.c (unmanaged links), sd-lldp.c (LLDP=routers-only); linux v5.15 net/ipv6/addrlabel.c.
 *
 * Measured before: unknown options were ignored, `cat`/`edit` were served, the status fields were invented ("Hardware Address",
 * "Address Source", "Warning", addresses with a prefix length), no journal tail, no --json, no /run/systemd/netif, the address
 * labels of RFC 3484, "Permission denied" where the kernel and polkit answer otherwise, and a networkd that was stopped left its
 * links "pending" (a state it cannot hold: it removes its link files on exit).
 *
 * Discriminated against the parent commit (src/network checked out from it): 20 of the 21 cases fall. Passing either way: the
 * WITNESS, `ip -br link` and `networkctl list` naming the same links.
 */
import { describe, it, expect } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { Cable } from '@/network/hardware/Cable';

const PATH = '/etc/systemd/network/10-eth0.network';

async function lab(network?: string) {
  const pc = new LinuxPC('linux-pc', 'PC1');
  const sw = new CiscoSwitch('switch-cisco', 'SW1', 8);
  pc.powerOn();
  sw.powerOn();
  new Cable('c1').connect(pc.getPorts()[0], sw.getPorts()[0]);
  const run = (line: string) => pc.executeCommand(line);
  if (network !== undefined) {
    await run(`sudo sh -c "printf '${network}' > ${PATH}"`);
    await run('sudo networkctl reload');
  }
  return { pc, sw, run };
}

const STATIC = '[Match]\\nName=eth0\\n[Network]\\nAddress=192.168.50.10/24\\nGateway=192.168.50.1\\nDNS=9.9.9.9 1.1.1.1\\nDomains=lab.local ~corp.example\\nNTP=192.168.50.2\\n';
const field = (text: string, key: string) => new RegExp(`^ *${key}: (.*)$`, 'm').exec(text)?.[1];

describe('command line', () => {
  it('--help is the text of networkctl.c', async () => {
    const { run } = await lab();
    const help = await run('networkctl --help');
    expect(help).toContain('  label                  Show current address label entries in the kernel\n  delete DEVICES...      Delete virtual netdevs\n');
    expect(help).toContain('  -s --stats             Show detailed link statics\n');
    expect(help).toMatch(/\nSee the networkctl\(1\) man page for details\.$/);
  });

  it('getopt and verb errors', async () => {
    const { run } = await lab();
    expect(await run('networkctl --zorglub; echo rc=$?')).toBe("networkctl: unrecognized option '--zorglub'\nrc=1");
    expect(await run('networkctl -n x status')).toBe("Failed to parse lines 'x'");
    expect(await run('networkctl --json=xml')).toBe('Unknown argument to --json= switch: xml');
    expect(await run('networkctl cat')).toBe('Unknown command verb cat.');
    expect(await run('networkctl up')).toBe('Too few arguments.');
    expect(await run('networkctl reload eth0')).toBe('Too many arguments.');
  });

  it('an exact pattern must match, a glob may match nothing, an index is a name', async () => {
    const { run } = await lab();
    expect(await run('networkctl list eth9; echo rc=$?')).toBe('Interface "eth9" not found.\nrc=1');
    expect(await run('networkctl list wl*')).toBe('No interfaces matched.\nIDX LINK TYPE OPERATIONAL SETUP\n\n0 links listed.');
    expect(await run('networkctl --no-legend list 1')).toBe('  1 lo loopback carrier unmanaged');
  });
});

describe('list', () => {
  it('names the links `ip` names (witness)', async () => {
    const { run } = await lab();
    const names = (text: string, column: number) => text.split('\n').filter((line) => /\b(lo|eth\d)\b/.test(line)).map((line) => line.trim().split(/\s+/)[column]);
    expect(names(await run('networkctl --no-legend'), 1)).toEqual(names(await run('ip -br link'), 0));
  });

  it('right-aligns the index and colours the states on a terminal', async () => {
    const { run } = await lab(STATIC);
    expect((await run('networkctl')).split('\n').slice(0, 3)).toEqual([
      'IDX LINK TYPE     OPERATIONAL SETUP', '  1 lo   loopback carrier     unmanaged', '  2 eth0 ether    routable    configured']);
    expect(await run('SYSTEMD_COLORS=1 networkctl --no-legend list eth0')).toBe(
      '  2 eth0 ether \x1b[0;1;32mroutable\x1b[0m \x1b[0;1;32mconfigured\x1b[0m');
  });

  it('a link-local address is degraded, a cable that never came is configuring, one that left stays configured', async () => {
    const { run, sw } = await lab();
    const state = async (link: string) => (await run(`networkctl --no-legend list ${link}`)).trim().split(/\s+/).slice(3).join(' ');
    expect(await state('eth0')).toBe('degraded configuring');
    expect(await state('eth1')).toBe('no-carrier configuring');
    await run(`sudo sh -c "printf '${STATIC}' > ${PATH}"`);
    await run('sudo networkctl reload');
    for (const line of ['enable', 'configure terminal', 'interface FastEthernet0/1', 'shutdown', 'end']) await sw.executeCommand(line);
    expect(await state('eth0')).toBe('no-carrier configured');
  });

  it('a bond and a VLAN carry their device type, and enslave', async () => {
    const { run } = await lab();
    await run('sudo ip link add bond0 type bond mode active-backup');
    await run('sudo ip link add link eth0 name eth0.7 type vlan id 7');
    expect(await run('networkctl --no-legend list bond0')).toMatch(/bond0 bond off unmanaged$/);
    expect(field(await run('networkctl -n0 status bond0'), 'Mode')).toBeDefined();
    expect(field(await run('networkctl -n0 status eth0.7'), 'VLan Id')).toBe('7');
  });
});

describe('status', () => {
  it('prints the fields of a link in the order of link_status_one()', async () => {
    const { pc, run } = await lab(STATIC);
    const keys = (await run('networkctl -n0 status eth0')).split('\n').slice(1).map((line) => line.trim().split(':')[0]);
    expect(keys).toEqual([
      'Link File', 'Network File', 'Type', 'State', 'Online state', 'Path', 'Driver', ...(keys.includes('Vendor') ? ['Vendor', 'Model'] : []), 'HW Address', 'MTU',
      'QDisc', 'Auto negotiation', 'Speed', 'Duplex', 'Port', 'Address', expect.stringMatching(/^fe80/), 'Gateway', 'DNS', '1.1.1.1', 'Search Domains',
      'Route Domains', 'NTP', 'Activation Policy', 'Required For Online']);
    const text = await run('networkctl -n0 status eth0');
    expect(field(text, 'Network File')).toBe(PATH);
    expect(field(text, 'State')).toBe('routable (configured)');
    expect(field(text, 'HW Address')).toBe(pc.getPorts()[0].getMAC().toString());
    expect(field(text, 'Address')).toBe('192.168.50.10');
    expect(field(text, 'Route Domains')).toBe('corp.example');
  });

  it('lo has no link file, no hardware and an unknown online state', async () => {
    const { run } = await lab();
    expect(await run('networkctl status lo')).toBe([
      '● 1: lo         ', '     Link File: n/a', '  Network File: n/a', '          Type: loopback', '         State: carrier (unmanaged)',
      '  Online state: unknown', '           MTU: 65536', '         QDisc: noqueue', '       Address: 127.0.0.1', '                ::1'].join('\n'));
  });

  it('without a link, describes the system and names the interface of each address', async () => {
    const { run } = await lab(STATIC);
    const lines = (await run('networkctl -n0 status')).split('\n');
    expect(lines.slice(0, 3)).toEqual(['●          State: routable', '    Online state: partial', '         Address: 192.168.50.10 on eth0']);
    expect(lines).toContain('         Gateway: 192.168.50.1 on eth0');
  });

  it('ends with the journal of the link, -n bounds it, and a reader without rights sees none', async () => {
    const { run } = await lab();
    const tail = (text: string) => text.split('\n').filter((line) => line.includes('systemd-networkd['));
    expect(tail(await run('sudo networkctl status eth0')).at(-1)).toMatch(/PC1 systemd-networkd\[\d+\]: eth0: Gained carrier$/);
    expect(tail(await run('sudo networkctl status eth1'))).toEqual([]);
    expect(tail(await run('sudo networkctl -n 1 status eth0'))).toHaveLength(1);
    expect(tail(await run('sudo networkctl --lines=0 status eth0'))).toEqual([]);
  });

  it('-s adds the counters of `ip -s link`', async () => {
    const { run } = await lab();
    const received = /RX:.*\n\s+(\d+)\s+(\d+)/.exec(await run('ip -s link show eth0'))!;
    const text = await run('networkctl -s -n0 status eth0');
    expect([field(text, 'Rx Bytes'), field(text, 'Rx Packets')]).toEqual([received[1], received[2]]);
  });

  it('RequiredForOnline= decides the online state', async () => {
    const { run } = await lab('[Match]\\nName=eth0\\n[Link]\\nRequiredForOnline=no\\n[Network]\\nAddress=10.0.0.5/24\\n');
    const text = await run('networkctl -n0 status eth0');
    expect([field(text, 'Online state'), field(text, 'Required For Online')]).toEqual(['unknown', 'no']);
  });
});

describe('lldp and label', () => {
  it('hides a neighbour when LLDP=no and shows it to the default routers-only', async () => {
    const { run, sw } = await lab();
    for (const line of ['enable', 'configure terminal', 'lldp run', 'end']) await sw.executeCommand(line);
    const shown = await run('networkctl lldp');
    expect(shown.split('\n')[0]).toBe('LINK             CHASSIS ID        SYSTEM NAME      CAPS        PORT ID           PORT DESCRIPTION');
    expect(shown).toContain('\n\nCapability Flags:\nb - Bridge');
    expect(field(await run('networkctl -n0 status eth0'), 'Connected To')).toMatch(/^SW1 on port /);
    await run(`sudo sh -c "printf '[Match]\\nName=eth0\\n[Network]\\nLLDP=no\\n' > ${PATH}"`);
    await run('sudo networkctl reload');
    expect(await run('networkctl lldp')).toContain('\n0 neighbors listed.');
  });

  it('label prints the table of the kernel, sorted by label', async () => {
    const { run } = await lab();
    expect((await run('networkctl label')).split('\n')).toEqual([
      'LABEL  PREFIX/PREFIXLEN', '    0           ::1/128', '    1              ::/0', '    2         2002::/16', '    3             ::/96',
      '    4 ::ffff:0.0.0.0/96', '    5          fc00::/7', '    6         2001::/32', '    7      2001:10::/28', '   11         fec0::/10', '   12         3ffe::/16']);
  });
});

describe('verbs that act', () => {
  it('the kernel refuses up, down and delete to a user, polkit the calls to networkd', async () => {
    const { run } = await lab();
    expect(await run('networkctl down eth0')).toBe('Failed to bring down interface eth0: Operation not permitted');
    expect(await run('networkctl delete eth0')).toBe('Failed to delete interface eth0: Operation not permitted');
    expect(await run('sudo networkctl delete eth0')).toBe('Failed to delete interface eth0: Operation not supported');
    expect(await run('networkctl reload < /dev/null | cat')).toMatch(/^Failed to reload network settings: Permission denied$/m);
    expect(await run('sudo networkctl up eth9')).toBe('Failed to resolve interface "eth9": No such device');
  });

  it('an unmanaged link cannot be renewed', async () => {
    const { run } = await lab();
    expect(await run('sudo networkctl renew lo')).toBe(
      'Failed to renew dynamic configuration of interface lo: Interface lo is not managed by systemd-networkd');
  });

  it('a .network file counts only once networkd has loaded it', async () => {
    const { run } = await lab();
    await run(`sudo sh -c "printf '${STATIC}' > ${PATH}"`);
    expect(field(await run('networkctl -n0 status eth0'), 'Network File')).not.toBe(PATH);
    await run('sudo networkctl reload');
    expect(field(await run('networkctl -n0 status eth0'), 'Network File')).toBe(PATH);
  });
});

describe('/run/systemd/netif and the daemon', () => {
  it('networkd writes the state networkctl reads', async () => {
    const { run } = await lab(STATIC);
    expect((await run('cat /run/systemd/netif/state')).split('\n').slice(0, 2)).toEqual(['# This is private data. Do not parse.', 'OPER_STATE=routable']);
    expect(await run('cat /run/systemd/netif/links/2')).toContain(
      `REQUIRED_OPER_STATE_FOR_ONLINE=degraded\nREQUIRED_FAMILY_FOR_ONLINE=any\nACTIVATION_POLICY=up\nNETWORK_FILE=${PATH}\nDNS=9.9.9.9 1.1.1.1\nNTP=192.168.50.2\n`);
  });

  it('stopped, networkd is started again by the bus; disabled, its links are gone; after a reboot networkctl warns', async () => {
    const server = new LinuxServer('linux-server', 'SRV');
    server.powerOn();
    const run = (line: string) => server.executeCommand(line);
    await run('systemctl stop systemd-networkd');
    await run('networkctl list');
    expect(await run('systemctl is-active systemd-networkd')).toBe('active');
    await run('systemctl disable --now systemd-networkd');
    expect(await run('networkctl --no-legend list eth0')).toBe('  2 eth0 ether n/a unmanaged');
    expect(await run('networkctl --json=short')).toBe('Failed to get description: Unit dbus-org.freedesktop.network1.service not found.');
    server.powerOff();
    server.powerOn();
    expect((await run('networkctl list')).split('\n').slice(0, 2)).toEqual(['WARNING: systemd-networkd is not running, output will be incomplete.', '']);
  });

  it('--json prints the description of networkd', async () => {
    const { run } = await lab(STATIC);
    const [link] = (JSON.parse(`[${await run('networkctl --json=short status eth0')}]`)) as Record<string, unknown>[];
    expect(link).toMatchObject({ Index: 2, Name: 'eth0', AlternativeNames: [], Type: 'ether', SetupState: 'configured', OperationalState: 'routable', NetworkFile: PATH });
    expect(await run('networkctl --json=pretty list lo')).toMatch(/^\{\n\t"Index" : 1,\n\t"Name" : "lo",\n/);
  });
});
