/*
 * Probe: FortiGuard categories and URL filter actions, measured on a real FortiOS 7.6.2 build 3462.
 * A new web filter profile carried no category filter where the box writes 34; the identifiers of the local rating table were invented (26 was
 * « Social Networking », it is « Malicious Websites »); `warning` and `authenticate` did not exist, `allow` did; a URL filter entry blocked by default where
 * the real one is `exempt`, matched any URL that contained its text, and any match skipped the categories; a finding that is only logged hid the
 * block of the next profile. The texts and codes of the refusals are the captured ones; the page and the `Proceed` button come from the replacement message
 * `ftgd-warning` of the box, the ports from `config webfilter fortiguard`. The form of the address behind the button is not sourced (no licence on the box).
 * Discriminated on the previous commit: 18 of 21 fall. The 3 others: a rated name passes (witness), and « a monitored category » and « a simple filter » pass
 * there because `next` refused the filter or the block came from the old default.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EICAR_SIGNATURE } from '@/network/devices/firewall/inspection/ContentInspector';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

interface Cmd { executeCommand(command: string): Promise<string> }
async function type(device: Cmd, commands: readonly string[]): Promise<string[]> {
  const out: string[] = [];
  for (const command of commands) out.push(await device.executeCommand(command));
  return out;
}

const CLIENT = '192.168.10.10';
const SERVER = '192.168.20.10';

async function lab(policy: readonly string[]) {
  const fgt = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const pc = new LinuxPC('linux-pc', 'PC', -200, 0);
  const srv = new LinuxServer('linux-server', 'SRV', 200, 0);
  new Cable('lan').connect(pc.getPort('eth0')!, fgt.getPort('port2')!);
  new Cable('dmz').connect(fgt.getPort('port3')!, srv.getPort('eth0')!);
  await type(pc, [`sudo ip addr add ${CLIENT}/24 dev eth0`, 'sudo ip link set eth0 up', 'sudo ip route add default via 192.168.10.1']);
  await type(srv, [`sudo ip addr add ${SERVER}/24 dev eth0`, 'sudo ip link set eth0 up', 'sudo ip route add default via 192.168.20.1',
    'sudo systemctl start nginx', `printf '%s' '${EICAR_SIGNATURE}' > /var/www/html/eicar.txt`, 'printf clean-page > /var/www/html/clean.txt']);
  await type(fgt, [
    'config system interface', 'edit port2', 'set mode static', 'set ip 192.168.10.1 255.255.255.0', 'next',
    'edit port3', 'set mode static', 'set ip 192.168.20.1 255.255.255.0', 'next', 'end', ...policy,
    'config firewall policy', 'edit 2', 'set srcintf "port2"', 'set dstintf "port3"', 'set srcaddr "all"', 'set dstaddr "all"',
    'set service "ALL"', 'set schedule "always"', 'set action accept', 'set utm-status enable', 'set webfilter-profile "W"',
    ...(policy.includes('config antivirus profile') ? ['set av-profile "AV"'] : []), 'next', 'end']);
  const get = (host: string, path = 'clean.txt', ...options: string[]) =>
    pc.executeCommand(`curl -sS --max-time 3 ${options.join(' ')} -H "Host: ${host}" http://${SERVER}/${path}`);
  return { fgt, pc, get };
}

const PROFILE = (...filters: string[]) => ['config webfilter profile', 'edit "W"',
  ...(filters.length === 0 ? [] : ['config ftgd-wf', 'config filters', ...filters, 'end', 'end']), 'next', 'end'];
const proceedLink = (page: string) => /href="([^"]+)"/.exec(page)?.[1] ?? '';
const EDITING = ['config webfilter profile', 'edit "W"', 'config ftgd-wf', 'config filters'];

describe('a new web filter profile', () => {
  it('carries the 34 category filters of a factory profile', async () => {
    const fgt = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
    await type(fgt, PROFILE());
    const shown = await fgt.executeCommand('show webfilter profile W');
    expect(shown.match(/^ {16}edit \d+$/gm)).toHaveLength(34);
    expect(shown).toMatch(/edit 11\n +set action warning\n/);
    expect(shown).toMatch(/edit 18\n +set category 26\n +set action block\n/);
    expect(shown).toMatch(/edit 28\n +set category 4\n +next/);
  });

  it('a new DNS filter profile blocks the four security categories', async () => {
    const fgt = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
    await type(fgt, ['config dnsfilter profile', 'edit "D"', 'next', 'end']);
    expect((await fgt.executeCommand('show dnsfilter profile D')).match(/set category (26|61|86|88)\n +set action block/g)).toHaveLength(4);
  });
});

describe('the category a filter names', () => {
  it.each([
    ['an identifier outside the list', ['edit 1', 'set category 200'], 'Invalid category ID: 200\nnode_check_object fail! for category 200\n\nvalue parse error before \'200\'\nCommand fail. Return code -89'],
    ['a category another filter holds', ['edit 1', 'set category 26'], "Invalid category ID '26': Duplicate or Group 'Fortiguard' not included.\nnode_check_object fail! for category 26\n\nvalue parse error before '26'\nCommand fail. Return code -89"],
    ['a second unrated filter', ['edit 50', 'next'], 'Error: the category 0 is already set in another filter id=11.\nobject check operator error, -617, discard the setting\nCommand fail. Return code 1'],
    ['an authentication without a group', ['edit 1', 'set action authenticate', 'next'], 'object check operator error, -149, discard the setting\nCommand fail. Return code 1'],
    ['a duration without a unit', ['edit 1', 'set warn-duration 90'], "node_check_object fail! for warn-duration 90\n\nvalue parse error before '90'\nCommand fail. Return code -607"],
    ['an action of the URL filter', ['edit 1', 'set action allow'], "command parse error before 'allow'\nCommand fail. Return code -61"],
  ])('%s is refused', async (_label, commands, refusal) => {
    const fgt = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
    const replies = await type(fgt, [...EDITING, ...commands]);
    expect(replies[replies.length - 1].replace(/\n+/g, '\n')).toContain(refusal.replace(/\n+/g, '\n'));
  });
});

describe('the action of a category on the traffic', () => {
  it('witness: a rated name in no filter passes', async () => {
    const { get } = await lab(PROFILE());
    expect(await get('www.lab-it.test')).toBe('clean-page');
  });

  it('a name nobody rated meets the warning of the unrated filter', async () => {
    const { get } = await lab(PROFILE());
    const page = await get('intranet.banque');
    expect(page).toContain('Web Page Blocked');
    expect(page).toContain('Category: Unrated');
    expect(proceedLink(page)).toMatch(/^https:\/\/192\.168\.10\.1:8020\//);
  });

  it('proceeding past the warning opens the category to that client, and only that category', async () => {
    const { pc, get } = await lab(PROFILE('edit 1', 'set category 20', 'next', 'edit 2', 'set category 37', 'next'));
    const answer = await pc.executeCommand(`curl -sSk -i --max-time 3 ${proceedLink(await get('www.lab-games.test'))}`);
    expect(answer).toContain('303 See Other');
    expect(answer).toContain('http://www.lab-games.test/clean.txt');
    expect(await get('www.lab-games.test')).toBe('clean-page');
    expect(await get('www.games.example')).toBe('clean-page');
    expect(await get('www.lab-social.test')).toContain('Web Page Blocked');
  });

  it('per-domain opens the domain alone', async () => {
    const { pc, get } = await lab(PROFILE('edit 1', 'set category 20', 'set warning-prompt per-domain', 'next'));
    await pc.executeCommand(`curl -sSk --max-time 3 ${proceedLink(await get('www.lab-games.test'))}`);
    expect(await get('www.lab-games.test')).toBe('clean-page');
    expect(await get('www.games.example')).toContain('Web Page Blocked');
  });

  it('close-ports leaves no way to proceed', async () => {
    const { get } = await lab([...PROFILE('edit 1', 'set category 20', 'next'), 'config webfilter fortiguard', 'set close-ports enable', 'end']);
    const page = await get('www.lab-games.test');
    expect(page).toContain('Web Page Blocked');
    expect(proceedLink(page)).toBe('');
  });

  it('authenticate demands a member of the named group', async () => {
    const { pc, get } = await lab([
      'config user local', 'edit "alice"', 'set type password', 'set passwd Secret1', 'next', 'edit "bob"', 'set type password', 'set passwd Secret2', 'next', 'end',
      'config user group', 'edit "WEB"', 'set member "alice"', 'next', 'end', 'config webfilter fortiguard', 'set warn-auth-https disable', 'end',
      ...PROFILE('edit 1', 'set category 20', 'set action authenticate', 'set auth-usr-grp "WEB"', 'next')]);
    const link = proceedLink(await get('www.lab-games.test'));
    expect(link).toMatch(/^http:\/\/192\.168\.10\.1:8008\//);
    expect(await pc.executeCommand(`curl -sS --max-time 3 -d "username=bob&password=Secret2" ${link}`)).toContain('Authentication failed');
    expect(await get('www.lab-games.test')).toContain('Web Page Blocked');
    await pc.executeCommand(`curl -sS --max-time 3 -d "username=alice&password=Secret1" ${link}`);
    expect(await get('www.lab-games.test')).toBe('clean-page');
  });

  it('log disable keeps the block and writes no log', async () => {
    const { fgt, get } = await lab(PROFILE('edit 1', 'set category 20', 'set action block', 'set log disable', 'next'));
    expect(await get('www.lab-games.test')).toContain('Web Page Blocked');
    expect((await type(fgt, ['execute log filter category 3', 'execute log display']))[1]).toContain('0 logs found.');
  });

  it('a monitored category does not hide the block of another profile', async () => {
    const { get } = await lab(['config antivirus profile', 'edit "AV"', 'config http', 'set av-scan block', 'end', 'next', 'end',
      ...PROFILE('edit 1', 'set category 20', 'set action monitor', 'next')]);
    expect(await get('www.lab-games.test', 'eicar.txt')).toContain('High Security Alert');
  });
});

describe('the action of a URL filter', () => {
  const FILTER = (...entry: string[]) => ['config webfilter urlfilter', 'edit 1', 'set name "u"', 'config entries', 'edit 1', 'set url "www.lab-games.test"', ...entry, 'next', 'end', 'next', 'end',
    'config antivirus profile', 'edit "AV"', 'config http', 'set av-scan block', 'end', 'next', 'end',
    'config webfilter profile', 'edit "W"', 'config web', 'set urlfilter-table 1', 'end', 'config ftgd-wf', 'config filters', 'edit 1', 'set category 20', 'set action block', 'next', 'end', 'end', 'next', 'end'];

  it('exempt, the default, bypasses the categories and the antivirus', async () => {
    const { get } = await lab(FILTER());
    expect(await get('www.lab-games.test')).toBe('clean-page');
    expect(await get('www.lab-games.test', 'eicar.txt')).toContain('EICAR');
  });

  it.each(['allow', 'monitor'])('%s leaves the categories to judge', async (action) => {
    const { get } = await lab(FILTER(`set action ${action}`));
    expect(await get('www.lab-games.test')).toContain('Web Page Blocked');
  });

  it('a simple filter matches the name it writes, not a longer one', async () => {
    const { get } = await lab(FILTER());
    expect(await get('old.www.lab-games.test')).toContain('Web Page Blocked');
  });

  it('an entry without a URL and a list without a name are refused', async () => {
    const fgt = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
    const replies = await type(fgt, ['config webfilter urlfilter', 'edit 8', 'config entries', 'edit 1', 'next', 'end', 'next']);
    expect(replies[4]).toContain('url field cannot be empty!\nobject set operator error, -56 discard the setting');
    expect(replies[6]).toContain("Attribute 'name' MUST be set.");
  });
});
