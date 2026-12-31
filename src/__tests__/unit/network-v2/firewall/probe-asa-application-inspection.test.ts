/*
 * ASA application inspection: regex, class-map type regex|inspect, policy-map type inspect http|ftp|esmtp and what they do to the traffic.
 *
 * Authorities: official_docs/cisco/asa command references 9.16 (class-map type inspect, class-map type regex, policy-map type inspect,
 * match ..., protocol-violation, spoof-server, body-match-maximum, mask-banner, allow-tls, test regex, show service-policy) and the
 * firewall CLI guide; syslog guide for 108xxx, 303xxx, 304001, 415xxx, 507003. Captures of real devices win over them: Cisco document
 * 100513 (show running-config with regex, class maps and an HTTP map) and Cisco bulletin 30519 (415006 text and statistics); the masked
 * EHLO line is the one of Cisco document 118550.
 *
 * Measured before the change: `regex`, `class-map type`, `policy-map type inspect http|ftp|esmtp` were invalid input, `inspect http`
 * accepted no map and looked at nothing, the default ESMTP inspection left the banner in clear.
 * Discriminated on 12fe8f722 with this file copied: 14 of 16 fall. The two that pass either way are the witnesses (the pages and the
 * message that cross the ASA).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { IPAddress, SubnetMask } from '@/network/core/types';
import type { Equipment } from '@/network/equipment/Equipment';
import { SmtpClientSession } from '@/network/smtp/SmtpClientSession';
import { buildConnection } from '@/store/networkStore';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';

interface Cli { executeCommand(line: string): Promise<string> }

beforeEach(() => { restoreProductionDefaults(); });

async function play(device: Cli, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
}

async function accepted(fw: AsaFirewall, ...lines: string[]): Promise<void> {
  for (const line of lines) expect([line, await fw.executeCommand(line)]).toEqual([line, '']);
}

async function lab(...prepare: string[]): Promise<{ fw: AsaFirewall; pc: LinuxPC; srv: LinuxServer }> {
  const fw = new AsaFirewall('firewall-cisco', 'ASA1', 0, 0);
  const pc = new LinuxPC('linux-pc', 'PC1', 0, 0);
  const srv = new LinuxServer('linux-server', 'SRV1', 0, 0);
  buildConnection(pc, 'eth0', fw, 'GigabitEthernet0/0', 'ethernet');
  buildConnection(srv, 'eth0', fw, 'GigabitEthernet0/1', 'ethernet');
  for (const [host, address, gateway] of [[pc, '10.0.0.9', '10.0.0.1'], [srv, '203.0.113.9', '203.0.113.1']] as const) {
    host.getPort('eth0')!.configureIP(new IPAddress(address), new SubnetMask('255.255.255.0'));
    host.setDefaultGateway(new IPAddress(gateway));
  }
  await play(srv, ...prepare);
  await play(fw, 'enable', 'configure terminal',
    'interface GigabitEthernet0/0', 'nameif inside', 'ip address 10.0.0.1 255.255.255.0', 'no shutdown', 'exit',
    'interface GigabitEthernet0/1', 'nameif outside', 'ip address 203.0.113.1 255.255.255.0', 'no shutdown', 'exit',
    'logging enable', 'logging buffered debugging', 'logging buffer-size 65536');
  return { fw, pc, srv };
}

const APPLY = (inspection: string): string[] => ['policy-map global_policy', 'class inspection_default', inspection, 'exit', 'exit'];
const REAPPLY = (name: string, inspection: string): string[] => ['policy-map global_policy', 'class inspection_default', `no inspect ${name}`, inspection, 'exit', 'exit'];
const WEB = ['apt install -y apache2', 'systemctl start apache2', 'echo HOME > /var/www/html/index.html', 'echo TOOL > /var/www/html/tool.exe', "echo '<html><applet code=x></applet></html>' > /var/www/html/applet.html"];
const FTP = ['apt install -y vsftpd', "sed -i 's/^anonymous_enable=NO/anonymous_enable=YES/' /etc/vsftpd.conf; systemctl restart vsftpd", 'echo FTP_DATA > /srv/ftp/test.txt'];
const MAIL = ['apt install -y postfix', 'useradd -m bob', 'postconf -e "mydestination = example.test, localhost"', 'systemctl restart postfix'];
const get = (pc: LinuxPC, path: string, options = ''): Promise<string> => play(pc, `curl -sS -m 5 ${options} http://203.0.113.9/${path}`);
const mail = (pc: LinuxPC): SmtpClientSession => new SmtpClientSession(pc.getTcpStack(), '203.0.113.9', '10.0.0.9');

const URL_BLOCK = [
  'regex urllist1 ".*\\.([Ee][Xx][Ee]|[Cc][Oo][Mm]|[Bb][Aa][Tt]) HTTP/1.[01]"', 'regex contenttype "Content-Type"',
  'class-map type regex match-any URLBlockList', 'match regex urllist1', 'exit',
  'class-map type inspect http match-all BlockURLsClass', 'match request uri regex class URLBlockList', 'exit',
  'policy-map type inspect http http_inspection_policy', 'parameters', 'protocol-violation action drop-connection', 'class BlockURLsClass', 'reset log', 'match request method delete', 'drop-connection log', 'exit', 'exit',
];

describe('ASA regular expressions', () => {
  it('are tested, stored, rendered in quotes and protected while a class map uses them', async () => {
    const { fw } = await lab();
    expect(await play(fw, 'test regex farscape scape')).toBe('INFO: Regular expression match succeeded.');
    expect(await play(fw, 'test regex farscape scaper')).toBe('INFO: Regular expression match failed.');
    await accepted(fw, 'regex exe "\\.exe$"', 'class-map type regex match-any FILES', 'match regex exe', 'exit');
    expect(await play(fw, 'show running-config regex')).toBe('regex exe "\\.exe$"');
    expect(await play(fw, 'no regex exe')).not.toBe('');
    await accepted(fw, 'no class-map type regex match-any FILES', 'no regex exe');
    expect(await play(fw, 'show running-config regex')).toBe('');
  });

  it('refuse a class map name taken by another type, an unknown regex and a form the platform does not have', async () => {
    const { fw } = await lab();
    await accepted(fw, 'class-map WEB', 'exit');
    for (const line of ['class-map type regex match-any WEB', 'class-map type inspect esmtp MAILS', 'policy-map type inspect sip S']) expect(await play(fw, line)).not.toBe('');
    await accepted(fw, 'class-map type inspect http match-any H');
    for (const line of ['match request uri regex missing', 'match request method fetch', 'match response method get']) expect(await play(fw, line)).not.toBe('');
  });
});

describe('ASA HTTP inspection', () => {
  it('witness: the pages cross the ASA when nothing blocks them', async () => {
    const { pc } = await lab(...WEB);
    expect(await get(pc, '')).toContain('HOME');
    expect(await get(pc, 'tool.exe')).toContain('TOOL');
  });

  it('renders the configuration as a real device and gets it back from a saved topology', async () => {
    const { fw } = await lab();
    await accepted(fw, ...URL_BLOCK, ...APPLY('inspect http http_inspection_policy'));
    const config = await play(fw, 'show running-config');
    expect(config).toContain([
      'class-map inspection_default', ' match default-inspection-traffic', 'class-map type regex match-any URLBlockList', ' match regex urllist1',
      'class-map type inspect http match-all BlockURLsClass', ' match request uri regex class URLBlockList', '!',
    ].join('\n'));
    expect(config).toContain([
      'policy-map type inspect http http_inspection_policy', ' parameters', '  protocol-violation action drop-connection', ' class BlockURLsClass', '  reset log',
      ' match request method delete', '  drop-connection log', 'policy-map global_policy',
    ].join('\n'));
    expect(config).toContain('  inspect http http_inspection_policy\n');
    await play(fw, 'end', 'write memory');
    const back = await importTopology(JSON.parse(JSON.stringify(exportTopology('lab', new Map<string, Equipment>([[fw.getId(), fw]]), []))));
    const restored = [...back.deviceInstances.values()][0] as AsaFirewall;
    await play(restored, 'enable');
    expect(await play(restored, 'show running-config')).toBe(config);
  });

  it('resets the connection whose URL matches, says it in the log and counts it', async () => {
    const { fw, pc } = await lab(...WEB);
    await accepted(fw, ...URL_BLOCK, ...APPLY('inspect http http_inspection_policy'));
    expect(await get(pc, '')).toContain('HOME');
    expect(await get(pc, 'tool.exe')).toMatch(/reset by peer/i);
    const log = await play(fw, 'show logging');
    expect(log).toMatch(/%ASA-5-415006: HTTP - matched Class \d+: BlockURLsClass in policy-map http_inspection_policy, URI matched - Resetting connection from inside:10\.0\.0\.9\/\d+ to outside:203\.0\.113\.9\/80/);
    expect(log).toMatch(/%ASA-4-507003: tcp flow from inside:10\.0\.0\.9\/\d+ to outside:203\.0\.113\.9\/80 terminated by inspection engine, reason - inspector reset unconditionally\./);
    expect(log).toMatch(/Teardown TCP connection \d+ .* TCP Reset-APPLIANCE/);
    expect(log).toContain('%ASA-5-304001: client 10.0.0.9 Accessed URL 203.0.113.9: http://203.0.113.9/');
    expect(await play(fw, 'show service-policy inspect http')).toMatch(/Inspect: http http_inspection_policy, packet \d+, drop 1, reset-drop 1\n {8}protocol violations\n {10}drop-connection, packet 0\n {8}class BlockURLsClass\n {10}reset log, packet 1\n {8}match request method delete\n {10}drop-connection log, packet 0/);
  });

  it('drops silently with drop-connection, only for the method that matches; the segment sent again is reset by service resetoutbound', async () => {
    const { fw, pc } = await lab(...WEB);
    await accepted(fw, ...URL_BLOCK, ...APPLY('inspect http http_inspection_policy'));
    expect(await get(pc, '', '-X DELETE')).toMatch(/reset by peer/i);
    await accepted(fw, 'no service resetoutbound');
    expect(await get(pc, '', '-X DELETE')).toMatch(/timed out/i);
    expect(await play(fw, 'show logging')).toMatch(/415009: HTTP - matched match request method delete in policy-map http_inspection_policy, method matched - Dropping connection from inside/);
    expect(await get(pc, '')).toContain('HOME');
  });

  it('looks at the answers: a Java applet is stopped and the server field is replaced', async () => {
    const { fw, pc } = await lab(...WEB);
    await accepted(fw, 'policy-map type inspect http ANSWERS', 'parameters', 'spoof-server secret', 'match response body java-applet', 'reset', 'exit', 'exit', ...APPLY('inspect http ANSWERS'));
    expect(await get(pc, '', '-i')).toContain('Server: secret\n');
    expect(await get(pc, 'applet.html')).toMatch(/reset by peer/i);
  });

  it('decides on lengths, counts and headers, negated or not, in a match-any class', async () => {
    const { fw, pc } = await lab(...WEB);
    await accepted(fw, 'regex robot "[Bb]ot"', 'class-map type inspect http match-any ODD', 'match request uri length gt 40', 'match request header user-agent regex robot', 'match request header count gt 12', 'exit',
      'policy-map type inspect http LIMITS', 'class ODD', 'reset', 'exit', 'exit', ...APPLY('inspect http LIMITS'));
    expect(await get(pc, '')).toContain('HOME');
    expect(await get(pc, `?${'a'.repeat(50)}`)).toMatch(/reset by peer/i);
    expect(await get(pc, '', '-A SomeBot/1.0')).toMatch(/reset by peer/i);
    expect(await play(fw, 'show service-policy inspect http')).toMatch(/class ODD \(match-any\)\n {10}Match: request uri length gt 40, 1 packets\n {10}Match: request header user-agent regex robot, 1 packets\n {10}Match: request header count gt 12, 0 packets\n {10}reset, packet 2/);
  });

  it('stops what is not HTTP on port 80 when protocol-violation says so', async () => {
    const { fw, pc } = await lab(...WEB);
    await accepted(fw, 'policy-map type inspect http STRICT', 'parameters', 'protocol-violation action reset log', 'exit', 'exit', ...APPLY('inspect http STRICT'));
    await play(pc, 'printf "SSH-2.0-tunnel\\r\\n" | nc -w 1 203.0.113.9 80');
    expect(await play(fw, 'show logging')).toMatch(/%ASA-5-415011: HTTP - policy-map STRICT:Protocol violation - Resetting connection from inside:10\.0\.0\.9\/\d+ to outside:203\.0\.113\.9\/80/);
  });
});

describe('ASA FTP inspection', () => {
  it('logs the transfers it follows', async () => {
    const { fw, pc } = await lab(...FTP);
    expect(await play(pc, 'curl -sS ftp://203.0.113.9/test.txt')).toBe('FTP_DATA');
    expect(await play(fw, 'show logging')).toMatch(/%ASA-6-303002: FTP connection from inside:10\.0\.0\.9\/\d+ to outside:203\.0\.113\.9\/21, user anonymous Retrieved file \/?test\.txt/);
  });

  it('strict: the session works, a command of the map resets it and hides the banner and the SYST reply', async () => {
    const { fw, pc } = await lab(...FTP);
    await accepted(fw, 'policy-map type inspect ftp FTPMAP', 'parameters', 'mask-banner', 'match request-command put dele', 'reset log', 'exit', 'exit', ...REAPPLY('ftp', 'inspect ftp strict FTPMAP'));
    expect(await play(pc, 'curl -sS ftp://203.0.113.9/test.txt')).toBe('FTP_DATA');
    expect(await play(pc, 'curl -sSv ftp://203.0.113.9/test.txt')).not.toContain('vsFTPd');
    await play(pc, 'echo x > up.txt');
    expect(await play(pc, 'curl -sS -m 5 -T up.txt ftp://203.0.113.9/')).not.toBe('');
    expect(await play(fw, 'show logging')).toMatch(/%ASA-5-303005: Strict FTP inspection matched match request-command put dele in policy-map FTPMAP, Reset Connection from inside:10\.0\.0\.9\/\d+ to outside:203\.0\.113\.9\/21/);
    expect(await play(fw, 'show service-policy inspect ftp')).toMatch(/Inspect: ftp strict FTPMAP, packet \d+, drop 1, reset-drop 1\n {8}match request-command put dele\n {10}reset log, packet 1/);
  });

  it('refuses a map without strict and an action FTP does not have', async () => {
    const { fw } = await lab();
    await accepted(fw, 'policy-map type inspect ftp FTPMAP', 'match request-command site');
    expect(await play(fw, 'drop-connection')).not.toBe('');
    await play(fw, 'exit', 'exit', 'policy-map global_policy', 'class inspection_default', 'no inspect ftp');
    expect(await play(fw, 'inspect ftp FTPMAP')).not.toBe('');
  });
});

describe('ASA ESMTP inspection', () => {
  it('witness: a message crosses the ASA', async () => {
    const { pc } = await lab(...MAIL);
    const client = mail(pc);
    client.connect();
    client.sendCommand({ verb: 'EHLO', argument: 'pc1' });
    client.sendCommand({ verb: 'MAIL', argument: 'FROM:<alice@example.org>' });
    client.sendCommand({ verb: 'RCPT', argument: 'TO:<bob@example.test>' });
    client.sendCommand({ verb: 'DATA' });
    expect(client.sendDataBody('Subject: hi\r\n\r\nBody\r\n')?.code).toBe(250);
  });

  it('by default hides the banner and the extensions it does not know', async () => {
    const { fw, pc } = await lab(...MAIL);
    const client = mail(pc);
    expect(client.connect()?.lines[0]).toMatch(/^[*20]+$/);
    const offered = client.sendCommand({ verb: 'EHLO', argument: 'pc1' })!.lines;
    expect(offered[0]).toBe('SRV1 Hello pc1');
    expect(offered.filter((line) => /^X+[A-Z]$/.test(line)).length).toBeGreaterThan(0);
    expect(offered.some((line) => line.startsWith('ENHANCEDSTATUSCODES'))).toBe(false);
    expect(await play(fw, 'show running-config policy-map')).not.toContain('esmtp _default');
    expect(await play(fw, 'show running-config all policy-map type inspect esmtp')).toContain('policy-map type inspect esmtp _default_esmtp_map\n description Default ESMTP policy-map\n parameters\n  mask-banner\n  no mail-relay\n  no special-character\n  allow-tls\n');
  });

  it('applies the map: sender, verb, relay and TLS', async () => {
    const { fw, pc } = await lab(...MAIL);
    await accepted(fw, 'regex rival "rival\\.example"', 'policy-map type inspect esmtp MAILMAP', 'parameters', 'no allow-tls', 'mail-relay example.test action drop-connection log', 'exit',
      'match sender-address regex rival', 'reset log', 'exit', 'match cmd verb vrfy', 'mask log', 'exit', 'exit', ...REAPPLY('esmtp', 'inspect esmtp MAILMAP'));
    const first = mail(pc);
    expect(first.connect()?.lines[0]).toContain('ESMTP');
    expect(first.sendCommand({ verb: 'VRFY', argument: 'bob' })?.code).toBeGreaterThanOrEqual(500);
    expect(first.sendCommand({ verb: 'MAIL', argument: 'FROM:<x@rival.example>' })).toBeNull();
    const second = mail(pc);
    second.connect();
    second.sendCommand({ verb: 'EHLO', argument: 'pc1' });
    second.sendCommand({ verb: 'MAIL', argument: 'FROM:<alice@example.org>' });
    expect(second.sendCommand({ verb: 'RCPT', argument: 'TO:<carol@elsewhere.example>' })).toBeNull();
    const log = await play(fw, 'show logging');
    expect(log).toMatch(/%ASA-4-108004: ESMTP Classification:Masked header flags for ESMTP Request from inside:10\.0\.0\.9\/\d+ to outside:203\.0\.113\.9\/25; matched Class \d+: match cmd verb vrfy/);
    expect(log).toMatch(/108004: ESMTP Classification:Reset connection for ESMTP Request .*; matched Class \d+: match sender-address regex rival/);
    expect(log).toMatch(/108004: ESMTP Parameter:Dropped connection for ESMTP Request .*; mail-relay: No Mail Relay allowed/);
  });

  it('refuses an action the criterion does not have', async () => {
    const { fw } = await lab();
    await accepted(fw, 'policy-map type inspect esmtp MAILMAP', 'match body length gt 1000');
    for (const line of ['mask', 'rate-limit 5']) expect(await play(fw, line)).not.toBe('');
    await accepted(fw, 'match cmd verb rcpt', 'rate-limit 5');
    expect(await play(fw, 'show running-config policy-map type inspect esmtp')).toBe('policy-map type inspect esmtp MAILMAP\n parameters\n match body length gt 1000\n match cmd verb rcpt\n  rate-limit 5');
  });
});
