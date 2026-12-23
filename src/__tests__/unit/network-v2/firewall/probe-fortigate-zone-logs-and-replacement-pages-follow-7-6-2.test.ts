/*
 * Probe: gaps measured while preparing the Clairval chapters of the FortiGate book, aligned on the FortiOS 7.6.2 documentation.
 *  - `config system zone / set intrazone allow` was stored and never read: two interfaces of one zone still needed a policy (page 116821).
 *  - a UTM log carried invented identifiers and wordings (`0201009237`, msg = the virus name), took the SERVER as srcip when the verdict fell on the
 *    answer, and a verdict given on a decrypted or proxied exchange was not logged at all. The shapes are the sample logs of the administration
 *    guide (pages 315155, 922423, static URL filter, IPS) and the message identifiers of the 7.6.2 log message reference
 *    (8192, 12544, 13056, 16384, 28705, 54400, 54803, 64000).
 *  - `service` was `tcp/80` where a FortiGate writes `HTTP`; a session with no policy printed `policy_id=__implicit__`.
 *  - an authentication on the portal was logged as a free sentence (samples of 0102043008 and 0102043009 in the guide).
 *  - in proxy mode a file blocked on clear HTTP left the client waiting; it now receives the replacement page, as over HTTPS.
 *  - an inspected connection asked the server for no name (no SNI), stayed open for an hour in the session table and never reached the traffic log.
 *  - `execute log filter field subtype user` matched nothing: the header fields of a record were not compared.
 *  - the proxy opened its connection to the server with the address of the outgoing interface on the path that already existed (HTTPS), whatever the policy said of NAT or of its pool.
 *  - `config ips sensor` refused `set severity high critical`.
 * Discriminated with git stash on src/network: 10 of 15 fall. The 5 that pass either way are the witnesses (`intrazone deny` still blocks, a clean
 * page passes) and the three addresses of a proxied connection: before, clear HTTP was not proxied for an antivirus, so the packet kept the address
 * the policy gave it; they hold the proxy, new on that path, to the same rule.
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
async function type(device: Cmd, commands: readonly string[]): Promise<string> {
  const out: string[] = [];
  for (const command of commands) out.push(await device.executeCommand(command));
  return out.join('\n');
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
    'systemctl start nginx', `printf '%s' '${EICAR_SIGNATURE}' > /var/www/html/eicar.txt`, 'printf clean-page > /var/www/html/clean.txt']);
  await type(fgt, [
    'config system interface', 'edit port2', 'set mode static', 'set ip 192.168.10.1 255.255.255.0', 'next',
    'edit port3', 'set mode static', 'set ip 192.168.20.1 255.255.255.0', 'next', 'end', ...policy]);
  return { fgt, pc, srv, get: (path: string) => pc.executeCommand(`curl -sS --max-time 3 http://${SERVER}/${path}`) };
}

const POLICY = (...extra: string[]) => ['config firewall policy', 'edit 2', 'set srcintf "port2"', 'set dstintf "port3"', 'set srcaddr "all"',
  'set dstaddr "all"', 'set service "ALL"', 'set schedule "always"', 'set action accept', 'set nat enable', 'set utm-status enable', ...extra, 'next', 'end'];
const ZONE = (action: string) => ['config system zone', 'edit "INTERNE"', `set intrazone ${action}`, 'set interface "port2" "port3"', 'next', 'end'];
const logs = (fgt: FortiGate, category: number) => type(fgt, [`execute log filter category ${category}`, 'execute log display']);

describe('intrazone decides between two interfaces of one zone', () => {
  it('witness: intrazone deny asks for a policy', async () => {
    const { pc } = await lab(ZONE('deny'));
    expect(await pc.executeCommand(`ping -c 1 -W 1 ${SERVER}`)).toContain('100% packet loss');
  });

  it('intrazone allow lets the traffic through, under policy 0', async () => {
    const { fgt, pc } = await lab(ZONE('allow'));
    expect(await pc.executeCommand(`ping -c 1 -W 1 ${SERVER}`)).toContain('0% packet loss');
    const sessions = await fgt.executeCommand('diagnose sys session list');
    expect(sessions).toContain('policy_id=0 ');
    expect(sessions).not.toContain('__implicit__');
  });

  it('changing the setting of an existing zone takes effect, in both directions', async () => {
    const { fgt, pc } = await lab(ZONE('deny'));
    const received = async () => /, 0% packet loss/.test(await pc.executeCommand(`ping -c 1 -W 1 ${SERVER}`));
    await type(fgt, ['config system zone', 'edit "INTERNE"', 'set intrazone allow', 'next', 'end']);
    expect(await received()).toBe(true);
    await type(fgt, ['config system zone', 'edit "INTERNE"', 'set intrazone deny', 'next', 'end', 'diagnose sys session clear']);
    expect(await received()).toBe(false);
  });
});

describe('the antivirus on clear HTTP', () => {
  const AV = ['config antivirus profile', 'edit "AV"', 'set feature-set proxy', 'config http', 'set av-scan block', 'end', 'next', 'end'];
  const proxied = () => lab([...AV, ...POLICY('set inspection-mode proxy', 'set av-profile "AV"')]);

  it('witness: a clean page passes', async () => {
    expect(await (await proxied()).get('clean.txt')).toBe('clean-page');
  });

  it('answers with the replacement page in proxy mode', async () => {
    expect(await (await proxied()).get('eicar.txt')).toContain('High Security Alert');
  });

  it.each(['proxy', 'flow'])('logs the client, the server and the documented wording in %s mode', async (mode) => {
    const { fgt, get } = await lab([...AV.map(line => (line === 'set feature-set proxy' ? `set feature-set ${mode}` : line)),
      ...POLICY(`set inspection-mode ${mode}`, 'set av-profile "AV"')]);
    await get('eicar.txt');
    const log = await logs(fgt, 2);
    expect(log).toContain('1 logs found.');
    for (const field of ['logid="0211008192"', 'eventtype="infected"', 'level="warning"', `srcip=${CLIENT}`, `dstip=${SERVER}`, 'dstport=80',
      'srcintf="port2"', 'dstintf="port3"', 'service="HTTP"', 'action="blocked"', 'virus="EICAR_TEST_FILE"', 'profile="AV"', 'msg="File is infected."']) {
      expect(log).toContain(field);
    }
  });
});

describe('a proxied connection leaves with the address the policy gives it', () => {
  const AV = ['config antivirus profile', 'edit "AV"', 'set feature-set proxy', 'config http', 'set av-scan block', 'end', 'next', 'end'];
  const POOL = ['config firewall ippool', 'edit "POOL"', 'set startip 192.168.20.77', 'set endip 192.168.20.77', 'next', 'end'];

  it.each([
    ['the interface', [], '192.168.20.1'],
    ['a pool', ['set ippool enable', 'set poolname "POOL"'], '192.168.20.77'],
    ['the client itself, without NAT', ['set nat disable'], CLIENT],
  ])('%s', async (_label, extra, source) => {
    const { srv, get } = await lab([...POOL, ...AV, ...POLICY('set inspection-mode proxy', 'set av-profile "AV"', ...extra)]);
    expect(await get('clean.txt')).toBe('clean-page');
    expect(await srv.executeCommand('tail -n 1 /var/log/nginx/access.log')).toMatch(new RegExp(`^${source.replace(/\./g, '\\.')} `));
  });
});

describe('a session the firewall answers itself', () => {
  const site = (name: string) => `server {\\n listen 443 ssl;\\n server_name ${name};\\n root /var/www/html;\\n ssl_certificate /etc/ssl/certs/${name}.crt;\\n ssl_certificate_key /etc/ssl/private/${name}.key;\\n}\\n`;
  const DEEP = ['config firewall ssl-ssh-profile', 'edit "D"', 'config https', 'set ports 443', 'set status deep-inspection', 'end', 'next', 'end'];

  it('asks the server for the name the client asked, and closes with its traffic counted and logged', async () => {
    const { fgt, pc, srv } = await lab([...DEEP, ...POLICY('set ssl-ssh-profile "D"', 'set logtraffic all')]);
    await type(srv, ['mkdir -p /etc/ssl/private', ...['un.test', 'deux.test'].map(name =>
      `openssl req -x509 -newkey rsa:1024 -keyout /etc/ssl/private/${name}.key -out /etc/ssl/certs/${name}.crt -days 9 -nodes -subj "/CN=${name}"`),
    `sh -c 'printf "${site('un.test')}${site('deux.test')}" > /etc/nginx/sites-available/default'`, 'systemctl restart nginx']);
    for (const name of ['un.test', 'deux.test']) {
      expect(await pc.executeCommand(`curl -sSkv --max-time 3 --resolve ${name}:443:${SERVER} https://${name}/clean.txt 2>&1`)).toContain(`subject: CN=${name}`);
    }
    expect(await fgt.executeCommand('diagnose sys session list')).not.toContain(`act=snat ${CLIENT}:`);
    const log = await type(fgt, ['execute log filter category 0', 'execute log filter field dstport 443', 'execute log display']);
    expect(log).toContain('2 logs found.');
    expect(log).toMatch(/action="close"[^\n]*sentbyte=\d{3,}[^\n]*rcvdbyte=\d{3,}/);
  });
});

describe('the other UTM logs', () => {
  it('a URL of the list is logged as 12544', async () => {
    const { fgt, get } = await lab(['config webfilter urlfilter', 'edit 1', 'set name "L"', 'config entries', 'edit 1', 'set url "*clean*"', 'set type wildcard',
      'set action block', 'next', 'end', 'next', 'end', 'config webfilter profile', 'edit "WF"', 'config web', 'set urlfilter-table 1', 'end', 'next', 'end',
      ...POLICY('set inspection-mode flow', 'set webfilter-profile "WF"')]);
    await get('clean.txt');
    const log = await logs(fgt, 3);
    for (const field of ['logid="0315012544"', 'eventtype="urlfilter"', `hostname="${SERVER}"`, `url="http://${SERVER}/clean.txt"`, 'direction="outgoing"',
      'msg="URL was blocked because it is in the URL filter list"']) expect(log).toContain(field);
  });

  it('an IPS signature is dropped and logged with its severity, by a sensor on two severities', async () => {
    const { fgt, get } = await lab(['config ips custom', 'edit "Sonde"',
      `set signature 'F-SBID( --name "Sonde"; --protocol tcp; --service HTTP; --flow from_client; --pattern "/etc/passwd"; --context uri; --severity high; )'`,
      'set action block', 'next', 'end', 'config ips sensor', 'edit "S"', 'config entries', 'edit 1', 'set severity high critical', 'set action block', 'next', 'end', 'next', 'end',
      ...POLICY('set inspection-mode flow', 'set ips-sensor "S"')]);
    expect(await fgt.executeCommand('show ips sensor S')).toContain('set severity high critical');
    await get('etc/passwd');
    const log = await logs(fgt, 4);
    for (const field of ['logid="0419016384"', 'level="alert"', 'severity="high"', 'action="dropped"', 'attack="Sonde"']) expect(log).toContain(field);
  });
});

describe('the authentication log', () => {
  it.each([['Secret2026!', '0102043008', 'success', 'succeeded', 'GRP'], ['nope', '0102043009', 'failure', 'failed', 'N/A']])(
    'password %s is logged as %s', async (password, logid, status, verb, group) => {
      const { fgt } = await lab(['config user local', 'edit "jdupont"', 'set type password', 'set passwd "Secret2026!"', 'next', 'end',
        'config user group', 'edit "GRP"', 'set member "jdupont"', 'next', 'end']);
      await fgt.getAuthPortal().authenticate(CLIENT, { username: 'jdupont', password });
      await fgt.executeCommand('execute log filter field subtype user');
      const log = await logs(fgt, 1);
      for (const field of [`logid="${logid}"`, 'subtype="user"', `srcip=${CLIENT}`, 'user="jdupont"', `group="${group}"`, `status="${status}"`,
        `msg="User jdupont ${verb} in authentication"`]) expect(log).toContain(field);
    });
});
