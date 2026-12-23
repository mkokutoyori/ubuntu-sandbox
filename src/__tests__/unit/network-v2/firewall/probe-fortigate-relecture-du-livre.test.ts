/*
 * Probe: defects read in the printed outputs of the FortiGate book.
 *  - in flow mode a URL or a file blocked over clear HTTP left the client waiting until its own timeout. The administration guide 7.6.2 shows a
 *    replacement message in both modes (page 931220) and says that flow inspection issues a reset packet (page 659145). An IPS signature still
 *    drops in silence (`action="dropped"`).
 *  - a session refused by a policy was logged twice: `deny`, then `action="timeout"` when its entry left the session table.
 *  - `diagnose sys ha checksum cluster` typed on the secondary said 0 for both members, under the wording of older versions; the guide (page
 *    "Verify that the checksums match") prints `is_manage_primary()`, a line `all:` and no blank line.
 *  - `diagnose vpn ike gateway list` printed 0.0.0.0 for the local address, and a dial-up entry even when nobody was connected; the guide prints one
 *    gateway per client, `<phase1>_0`, with both addresses and `eap-user:` for IKEv2.
 *  - the responder of an IKE exchange recorded its first interface as the local end, not the address the peer had dialled.
 *  - `curl -v 2>&1` printed the body before the dialogue that precedes it.
 *  - `ip addr` printed `dynamic scope global` and `valid_lft forever` for a DHCP address; iproute2 prints `scope global dynamic` and the lease left.
 * Discriminated with git stash on src/network: 11 of 14 fall; the 3 that pass either way are the cases named `witness`.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { fortigateEapDialupGateway, EAP_USER, EAP_PASSWORD } from '@/__tests__/support/fortigateEapDialupLab';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

interface Cmd { executeCommand(command: string): Promise<string> }
async function type(device: Cmd, commands: readonly string[]): Promise<string> {
  const out: string[] = [];
  for (const command of commands) out.push(await device.executeCommand(command));
  return out.join('\n');
}

const CLIENT = '192.168.10.10';
const SERVER = '192.168.20.10';

const POLICY = (...extra: string[]) => ['config firewall policy', 'edit 2', 'set srcintf "port2"', 'set dstintf "port3"', 'set srcaddr "all"',
  'set dstaddr "all"', 'set service "ALL"', 'set schedule "always"', 'set action accept', 'set nat enable', ...extra, 'next', 'end'];
const URL_FILTER = ['config webfilter urlfilter', 'edit 1', 'set name "L"', 'config entries', 'edit 1', 'set url "*forbidden*"', 'set type wildcard',
  'set action block', 'next', 'end', 'next', 'end', 'config webfilter profile', 'edit "WF"', 'config web', 'set urlfilter-table 1', 'end', 'next', 'end'];
const FILE_FILTER = ['config file-filter profile', 'edit "FF"', 'config rules', 'edit "exe"', 'set action block', 'set file-type "exe"', 'next', 'end', 'next', 'end'];

async function lab(policy: readonly string[]) {
  const fgt = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const pc = new LinuxPC('linux-pc', 'PC', -200, 0);
  const srv = new LinuxServer('linux-server', 'SRV', 200, 0);
  new Cable('lan').connect(pc.getPort('eth0')!, fgt.getPort('port2')!);
  new Cable('dmz').connect(fgt.getPort('port3')!, srv.getPort('eth0')!);
  await type(pc, [`sudo ip addr add ${CLIENT}/24 dev eth0`, 'sudo ip link set eth0 up', 'sudo ip route add default via 192.168.10.1']);
  await type(srv, [`sudo ip addr add ${SERVER}/24 dev eth0`, 'sudo ip link set eth0 up', 'sudo ip route add default via 192.168.20.1',
    'systemctl start nginx', "printf 'MZ-program' > /var/www/html/photo.jpg", 'printf clean-page > /var/www/html/clean.txt']);
  await type(fgt, [
    'config system interface', 'edit port2', 'set mode static', 'set ip 192.168.10.1 255.255.255.0', 'next',
    'edit port3', 'set mode static', 'set ip 192.168.20.1 255.255.255.0', 'next', 'end', ...policy]);
  return { fgt, pc, srv, get: (path: string) => pc.executeCommand(`curl -sS --max-time 3 http://${SERVER}/${path}`) };
}

describe('flow mode answers what it blocks over clear HTTP', () => {
  const FLOW = ['set utm-status enable', 'set inspection-mode flow'];

  it('a forbidden URL receives the replacement page, and the server never sees the request', async () => {
    const { srv, get } = await lab([...URL_FILTER, ...POLICY(...FLOW, 'set webfilter-profile "WF"')]);
    expect(await get('forbidden')).toContain('Web Page Blocked');
    expect(await srv.executeCommand('cat /var/log/nginx/access.log')).not.toContain('forbidden');
  });

  it('a forbidden file receives the replacement page in place of its content', async () => {
    const { get } = await lab([...FILE_FILTER, ...POLICY(...FLOW, 'set file-filter-profile "FF"')]);
    const answer = await get('photo.jpg');
    expect(answer).toContain('File Blocked');
    expect(answer).not.toContain('MZ-program');
  });

  it('nothing is left open on either side', async () => {
    const { fgt, pc, srv, get } = await lab([...URL_FILTER, ...POLICY(...FLOW, 'set webfilter-profile "WF"')]);
    await get('forbidden');
    expect(await pc.executeCommand('ss -tan')).not.toContain(`${SERVER}:80`);
    expect(await srv.executeCommand('ss -tan')).not.toContain('192.168.20.1:');
    expect(await fgt.executeCommand('diagnose sys session list')).not.toContain('192.168.20.10:80');
  });

  it('witness: a clean page passes under the same profiles', async () => {
    const { get } = await lab([...URL_FILTER, ...FILE_FILTER,
      ...POLICY(...FLOW, 'set webfilter-profile "WF"', 'set file-filter-profile "FF"')]);
    expect(await get('clean.txt')).toBe('clean-page');
  });

  it('witness: an IPS signature drops in silence', async () => {
    const { get } = await lab(['config ips custom', 'edit "Sonde"',
      `set signature 'F-SBID( --name "Sonde"; --protocol tcp; --service HTTP; --flow from_client; --pattern "forbidden"; --context uri; --severity high; )'`,
      'next', 'end', 'config ips sensor', 'edit "S"', 'config entries', 'edit 1', 'set severity high', 'set status enable', 'set action block',
      'next', 'end', 'next', 'end', ...POLICY(...FLOW, 'set ips-sensor "S"')]);
    expect(await get('forbidden')).toContain('timed out');
  });
});

describe('a refused session', () => {
  it('is logged once, as denied', async () => {
    const { fgt, pc } = await lab(POLICY('set action deny', 'set logtraffic all'));
    await pc.executeCommand(`ping -c 1 -W 1 ${SERVER}`);
    await fgt.executeCommand('diagnose sys session clear');
    const log = await type(fgt, ['execute log filter category 0', 'execute log display']);
    expect(log).toContain('action="deny"');
    expect(log).not.toContain('action="timeout"');
    expect(log).toContain('1 logs found.');
  });
});

describe('the configuration checksums of a cluster', () => {
  async function cluster() {
    const make = async (name: string, priority: number) => {
      const fgt = new FortiGate('firewall-fortinet', name, 0, 0);
      await type(fgt, ['config system global', `set hostname "${name}"`, 'end', 'config system ha', 'set group-name "G"', 'set mode a-p',
        'set password "Secret"', 'set hbdev "port5" 50', `set priority ${priority}`, 'end']);
      return fgt;
    };
    const first = await make('FGT-A', 200);
    const second = await make('FGT-B', 100);
    new Cable('hb').connect(first.getPort('port5')!, second.getPort('port5')!);
    for (let turn = 0; turn < 6; turn++) { first.getHa().tick(); second.getHa().tick(); }
    return { first, second };
  }

  it.each(['first', 'second'] as const)('name the primary, read from the %s member', async (member) => {
    const view = await (await cluster())[member].executeCommand('diagnose sys ha checksum cluster');
    expect(view.match(/is_manage_primary\(\)=1/g)).toHaveLength(1);
    expect(view.match(/is_manage_primary\(\)=0/g)).toHaveLength(1);
    expect(view.match(/^all: /gm)).toHaveLength(4);
    expect(view).not.toMatch(/^$/m);
  });
});

describe('the gateway list of a dial-up tunnel', () => {
  type Authority = Awaited<ReturnType<typeof fortigateEapDialupGateway>>['ca'];

  async function register(windows: WindowsPC, ca: Authority): Promise<void> {
    windows.addTrustedCertificateAuthority(ca.rootCertificate);
    const shell = PowerShellSubShell.create(windows).subShell;
    await shell.processLine('Add-VpnConnection -Name "Siege" -ServerAddress "203.0.113.1" -TunnelType Ikev2 -AuthenticationMethod Eap -Force');
    await shell.processLine('Set-VpnConnectionIPsecConfiguration -ConnectionName "Siege" -AuthenticationTransformConstants SHA256128 '
      + '-CipherTransformConstants AES128 -DHGroup Group14 -EncryptionMethod AES128 -IntegrityCheckMethod SHA256 -PfsGroup PFS2048 -Force');
  }

  async function dial(windows: WindowsPC, ca: Authority): Promise<void> {
    await register(windows, ca);
    await windows.executeCommand(`rasdial Siege ${EAP_USER} ${EAP_PASSWORD}`);
  }

  async function client() {
    const { fgt, ca } = await fortigateEapDialupGateway({ precedingDialup: false });
    const windows = new WindowsPC('windows-pc', 'POSTE-W', 200, 0);
    new Cable('wan').connect(fgt.getPort('port1')!, windows.getPort('eth0')!);
    await windows.executeCommand('netsh interface ip set address "Ethernet0" static 203.0.113.60 255.255.255.0 203.0.113.1');
    await register(windows, ca);
    return { fgt, windows };
  }

  it('prints the address the client dialled, when the client is behind a router', async () => {
    const { fgt, ca } = await fortigateEapDialupGateway({ precedingDialup: false });
    const router = new CiscoRouter('R-ISP');
    const windows = new WindowsPC('windows-pc', 'POSTE-W', 200, 0);
    new Cable('wan').connect(fgt.getPort('port1')!, router.getPort('GigabitEthernet0/0')!);
    new Cable('home').connect(router.getPort('GigabitEthernet0/1')!, windows.getPort('eth0')!);
    await type(router, ['enable', 'configure terminal', 'interface GigabitEthernet0/0', 'ip address 203.0.113.254 255.255.255.0', 'no shutdown',
      'interface GigabitEthernet0/1', 'ip address 198.51.100.1 255.255.255.0', 'no shutdown', 'end']);
    await type(fgt, ['config router static', 'edit 1', 'set gateway 203.0.113.254', 'set device "port1"', 'next', 'end']);
    await windows.executeCommand('netsh interface ip set address "Ethernet0" static 198.51.100.60 255.255.255.0 198.51.100.1');
    await dial(windows, ca);
    expect(await fgt.executeCommand('diagnose vpn ike gateway list')).toContain('addr: 203.0.113.1:500 -> 198.51.100.60:500');
  });

  it('is empty as long as nobody is connected', async () => {
    const { fgt } = await client();
    expect((await fgt.executeCommand('diagnose vpn ike gateway list')).trim()).toBe('');
  });

  it('names the client, both addresses and the user, and forgets them at the disconnection', async () => {
    const { fgt, windows } = await client();
    await windows.executeCommand(`rasdial Siege ${EAP_USER} ${EAP_PASSWORD}`);
    const listed = await fgt.executeCommand('diagnose vpn ike gateway list');
    expect(listed).toMatch(/^name: \S+_0$/m);
    expect(listed).toContain('addr: 203.0.113.1:500 -> 203.0.113.60:500');
    expect(listed).toContain(`eap-user: ${EAP_USER}`);
    await windows.executeCommand('rasdial Siege /disconnect');
    expect((await fgt.executeCommand('diagnose vpn ike gateway list')).trim()).toBe('');
  });
});

describe('the Linux client', () => {
  it('curl -v writes the dialogue before the body, and the end of the connection after it', async () => {
    const { pc } = await lab(POLICY());
    const lines = (await pc.executeCommand(`curl -sv http://${SERVER}/clean.txt 2>&1`)).split('\n').map(line => line.trimEnd());
    const body = lines.findIndex(line => line.startsWith('clean-page'));
    expect(lines.findIndex(line => line.startsWith('< HTTP/1.1 200'))).toBeLessThan(body);
    expect(body).toBeGreaterThan(0);
    expect(lines.join('\n').indexOf('* Connection #0')).toBeGreaterThan(lines.join('\n').indexOf('clean-page'));
  });

  it('witness: without -v curl prints the body alone', async () => {
    const { pc } = await lab(POLICY());
    expect(await pc.executeCommand(`curl -s http://${SERVER}/clean.txt 2>&1`)).toBe('clean-page');
  });

  it('ip addr prints a DHCP address with the lease that is left', async () => {
    const { fgt, pc } = await lab([]);
    await type(fgt, ['config system dhcp server', 'edit 1', 'set interface "port2"', 'set lease-time 3600', 'set default-gateway 192.168.10.1',
      'set netmask 255.255.255.0', 'config ip-range', 'edit 1', 'set start-ip 192.168.10.100', 'set end-ip 192.168.10.110', 'next', 'end', 'next', 'end']);
    await type(pc, ['sudo ip addr flush dev eth0', 'sudo dhclient eth0']);
    const shown = await pc.executeCommand('ip -4 addr show eth0');
    expect(shown).toContain('inet 192.168.10.100/24 brd 192.168.10.255 scope global dynamic eth0');
    const left = Number(/valid_lft (\d+)sec preferred_lft \1sec/.exec(shown)?.[1]);
    expect(left).toBeGreaterThan(3500);
    expect(left).toBeLessThanOrEqual(3600);
  });
});
