/*
 * The clientless portal (WebVPN) of an ASA 9.16, seen with curl from outside.
 *
 * Authorities. ASA command reference (url-list, import|export|revert webvpn url-list, homepage, filter, access-list webtype, deny-message, html-content-filter,
 * vpn-tunnel-protocol, show webvpn statistics, show vpn-sessiondb); syslog 716001 to 716006, 716038, 716039; the `/+CSCO+00<hex of ROT13>++/` addresses are those of
 * the public advisories on CVE-2009-1202. The HTML of the pages has no source: only its links and its effects are checked.
 *
 * Before the change `ssl-clientless` was refused and the gateway had a login page with nothing behind it: every case falls but the witness.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { lab, POLICY, sh, startClock, type Lab } from '../../../support/anyConnectLab';

beforeEach(startClock);

const GATE = 'https://203.0.113.1';
const SITE = '/+CSCO+00756767633A2F2F31302E312E312E3130++';
const PAGE = '<html><head><link rel="stylesheet" href="/s.css"><script>x()</script></head><body><a href="news/a.html">A</a><a href=https://other.example/b>B</a><a href="#top">C</a><img src="logo.png"></body></html>';
const LIST = '<url-list><title>Work</title><bookmark><title><![CDATA[Intranet & co]]></title><url>http://10.1.1.10/</url></bookmark></url-list>';
const CLIENTLESS = ['group-policy RA attributes', 'vpn-tunnel-protocol ssl-client ssl-clientless', 'exit'];

async function portal(...lines: string[]): Promise<Lab> {
  const network = await lab([...POLICY]);
  for (const line of ['sudo apt-get install -y nginx', 'sudo systemctl start nginx', 'sudo mkdir -p /var/www/html/news', `echo '${PAGE}' | sudo tee /var/www/html/page.html`, 'echo "body{background:url(/bg.png)}" | sudo tee /var/www/html/s.css', 'echo news | sudo tee /var/www/html/news/a.html']) await sh(network.site.host, line);
  network.site.fw.storeFile('work.xml', LIST);
  network.site.run(...CLIENTLESS, ...lines);
  return network;
}

const webvpn = (...lines: string[]): string[] => ['group-policy RA attributes', 'webvpn', ...lines, 'exit', 'exit'];
const logIn = ({ pc }: Lab, password = 'Secret123'): Promise<string> => sh(pc, `curl -ski -c jar -d 'username=alice&password=${password}&group_list=Staff' ${GATE}/+webvpn+/index.html`);
const get = ({ pc }: Lab, path: string, options = ''): Promise<string> => sh(pc, `curl -ski -b jar ${options} '${GATE}${path}'`);

describe('clientless portal', () => {
  it('witness: a browser receives the login page', async () => {
    const network = await lab([...POLICY]);
    expect(await get(network, '/')).toMatch(/^HTTP\/1\.1 200 OK[\s\S]*<form action="\/\+webvpn\+\/index\.html" method="post">[\s\S]*name="password"/);
  });

  it('opens a session, and closes it', async () => {
    const network = await portal();
    expect(await logIn(network, 'bad')).toContain('Login failed.');
    expect(await logIn(network)).toMatch(/^HTTP\/1\.1 302 [\s\S]*Location: \/\+CSCOE\+\/portal\.html\r?\nSet-Cookie: webvpn=[0-9A-F]{32}; path=\/; secure/);
    expect(await get(network, '/+CSCOE+/portal.html')).toContain('Welcome alice');
    await get(network, '/+webvpn+/webvpn_logout.html');
    expect(network.site.fw.sslSessions().clientless()).toEqual([]);
    expect(await get(network, `${SITE}/page.html`)).toContain('name="password"');
    const log = network.site.run('show logging');
    for (const line of ['Authentication: rejected, Session Type: WebVPN.', 'WebVPN session started.', 'Authentication: successful, Session Type: WebVPN.', 'WebVPN session terminated: User Requested.']) expect(log).toContain(line);
  });

  it('relays a page and rewrites its addresses', async () => {
    const network = await portal();
    await logIn(network);
    const page = await get(network, `${SITE}/page.html`);
    expect(page).toContain(`href="${SITE}/s.css"`);
    expect(page).toContain(`<a href="${SITE}/news/a.html">A</a>`);
    expect(page).toContain('<a href=/+CSCO+0075676763663A2F2F62677572652E726B6E7A637972++/b>B</a>');
    expect(page).toContain('<a href="#top">C</a>');
    expect(await get(network, `${SITE}/s.css`)).toContain(`url(${SITE}/bg.png)`);
    expect(await get(network, '/+CSCOE+/portal.html?url=10.1.1.10/news/a.html')).toContain(`Location: ${SITE}/news/a.html`);
    expect(await get(network, `${SITE}/none`)).toMatch(/^HTTP\/1\.1 404/);
    expect(network.site.run('show webvpn statistics')).toMatch(/Total number of objects served +3\nhtml +2\njs +0\ncss +1\n/);
    expect(network.site.run('show logging')).toContain('WebVPN access GRANTED: http://10.1.1.10/page.html');
  });

  it('shows the bookmarks of an imported list, or the home page', async () => {
    const network = await portal();
    const { run } = network.site;
    expect(run('import webvpn url-list Work disk0:/work.xml')).toBe('');
    expect(run('show import webvpn url-list')).toBe('Work');
    run(...webvpn('url-list value Work'));
    await logIn(network);
    expect(await get(network, '/+CSCOE+/portal.html')).toContain(`<h2>Work</h2><ul><li><a href="${SITE}/">Intranet &amp; co</a></li></ul>`);
    run(...webvpn('homepage value http://10.1.1.10/page.html'));
    expect(await logIn(network)).toContain(`Location: ${SITE}/page.html`);
    expect(run('show running-config group-policy')).toContain(' webvpn\n  url-list value Work\n  homepage value http://10.1.1.10/page.html');
    expect(run('revert webvpn url-list Work')).toBe('');
    expect(run('show import webvpn url-list')).toBe('');
    network.site.fw.storeFile('bad.xml', '<url-list><bookmark></url-list>');
    expect(run('import webvpn url-list Bad disk0:/bad.xml')).toContain('ERROR');
    for (const line of ['url-list value None', 'homepage value ftp://x', 'filter value NONE']) { run('group-policy RA attributes', 'webvpn'); expect(run(line), line).toMatch(/ERROR: %/); run('exit', 'exit'); }
  });

  it('filters the addresses with a webtype access list', async () => {
    const network = await portal('access-list WEB webtype permit url http://10.1.1.1[01]/news/*', 'access-list WEB webtype deny tcp host 10.1.1.10 eq www', 'access-list WEB webtype permit url any', ...webvpn('filter value WEB'));
    await logIn(network);
    expect(await get(network, `${SITE}/news/a.html`)).toContain('news');
    expect(await get(network, `${SITE}/page.html`)).toMatch(/^HTTP\/1\.1 403/);
    const list = network.site.run('show access-list WEB');
    expect(list).toMatch(/line 1 webtype permit url http:\/\/10\.1\.1\.1\[01\]\/news\/\* \(hitcnt=1\)/);
    expect(list).toMatch(/line 2 webtype deny tcp host 10\.1\.1\.10 eq www \(hitcnt=1\)/);
    expect(network.site.run('show logging')).toContain('WebVPN access DENIED to specified location: http://10.1.1.10/page.html');
    expect(network.site.run('access-group WEB in interface outside')).toMatch(/ERROR/);
  });

  it('removes what html-content-filter names', async () => {
    const network = await portal(...webvpn('html-content-filter scripts images'));
    await logIn(network);
    const page = await get(network, `${SITE}/page.html`);
    expect(page).not.toMatch(/<script|<img/);
    expect(page).toContain('>A</a>');
  });

  it('tells a user without a right, in the words of the policy', async () => {
    const network = await portal('group-policy RA attributes', 'vpn-tunnel-protocol ssl-client', 'exit');
    expect(await logIn(network)).toContain('Login was successful, but because certain criteria have not been met');
    network.site.run(...webvpn('deny-message value Call the help desk'));
    expect(await logIn(network)).toContain('Call the help desk');
    expect(network.site.run('show logging')).toContain('%ASA-6-716006: Group <RA> User <alice> IP <203.0.113.2> WebVPN session not allowed. WebVPN protocol is disabled for this user.');
  });

  it('is counted, shown and logged off', async () => {
    const network = await portal();
    const { run } = network.site;
    await logIn(network);
    expect(run('show vpn-sessiondb')).toMatch(/Clientless VPN +: +1 : +1 : +1\n {2}Browser +: +1 : +1 : +1/);
    expect(run('show vpn-sessiondb webvpn')).toMatch(/^Session Type: WebVPN\n\nUsername {5}: alice [\s\S]*Protocol {5}: Clientless/);
    run('vpn-sessiondb logoff webvpn noconfirm');
    expect(run('show vpn-sessiondb webvpn')).toBe('');
  });
});
