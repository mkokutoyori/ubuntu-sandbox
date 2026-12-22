/*
 * Probe - the header lines nginx 1.24.0 and apache 2.4 put in front of a page, in their order. The expected lines were captured from the two
 * binaries of the Ubuntu archive (nginx 1.24.0-2ubuntu7.23, apache2 2.4.58-1ubuntu8.21) run on the same configuration: dates and validators are
 * masked, and nginx answers "nginx/1.24.0" without "(Ubuntu)" because the package the simulator announces is the nginx.org one.
 * add_header follows ngx_http_headers_filter_module.c: a level that declares one inherits none, "always" is needed on an error, variables count.
 * A HEAD request gets the length of the page and none of its bytes.
 *
 * Measured against the commit before (e986026e2, in a worktree): the nginx of then refuses the configuration of the lab, so all
 * 41 cases fall. Alone, 13 of the first 14 did: Date and Connection were missing, Content-Length came last,
 * add_header ignored "always", the http level and variables, and the page travelled in the answer to HEAD.
 * Passes either way: the page itself comes back (witness).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = (command: string): Promise<string> => server.executeCommand(command);

const NGINX = `add_header X-Http h;
server {
  listen 18080; root /srv/www; index index.html;
  location /own/ { alias /srv/www/; add_header X-Own o; add_header X-Always a always; }
  location /miss { add_header X-Own o; add_header X-Always "$host $uri" always; return 404; }
  location /moved { return 301 https://$host$request_uri; }
  location /empty { return 204; }
  location /txt { return 200 "bonjour"; }
}
`;

async function headers(options: string, port = 18080): Promise<string[]> {
  const text = await run(`curl -s -D - -o /dev/null ${options.replace('@', `http://127.0.0.1:${port}`)}`);
  return text.replace(/\r/g, '').trim().split('\n').map((line) => line
    .replace(/^(Date|Last-Modified): [A-Z][a-z]{2}, \d\d [A-Z][a-z]{2} \d{4} \d\d:\d\d:\d\d GMT$/, '$1: D')
    .replace(/^ETag: "[0-9a-f]+-[0-9a-f]+"$/, 'ETag: E'));
}

beforeAll(async () => {
  server = new LinuxServer('linux-server', 'srv');
  server.powerOn();
  await run('mkdir -p /srv/www/dir; echo "<h1>site</h1>" > /srv/www/index.html');
  await run(`cat > /etc/nginx/conf.d/probe.conf <<'FIN'\n${NGINX}FIN`);
  expect(await run('systemctl start nginx')).toBe('');
});

describe('nginx', () => {
  const page = ['HTTP/1.1 200 OK', 'Server: nginx/1.24.0', 'Date: D', 'Content-Type: text/html', 'Content-Length: 14', 'Last-Modified: D', 'Connection: keep-alive', 'ETag: E'];
  const refusal = (length: number): string[] => ['Server: nginx/1.24.0', 'Date: D', 'Content-Type: text/html', `Content-Length: ${length}`];

  it('witness: the page', async () => { expect(await run('curl -s http://127.0.0.1:18080/')).toContain('<h1>site</h1>'); });
  it('a file', async () => { expect(await headers('@/')).toEqual([...page, 'X-Http: h', 'Accept-Ranges: bytes']); });
  it('a location with its own add_header inherits none', async () => {
    expect(await headers('@/own/')).toEqual([...page, 'X-Own: o', 'X-Always: a', 'Accept-Ranges: bytes']);
  });
  it('an error page carries no add_header', async () => {
    expect(await headers('@/nothing')).toEqual(['HTTP/1.1 404 Not Found', ...refusal(153), 'Connection: keep-alive']);
  });
  it('unless it says always, with its variables', async () => {
    expect(await headers('@/miss')).toEqual(['HTTP/1.1 404 Not Found', ...refusal(153), 'Connection: keep-alive', 'X-Always: 127.0.0.1 /miss']);
  });
  it('return 301 to a full address', async () => {
    expect(await headers('"@/moved?x=1"')).toEqual(['HTTP/1.1 301 Moved Permanently', ...refusal(169), 'Connection: keep-alive', 'Location: https://127.0.0.1/moved?x=1', 'X-Http: h']);
  });
  it('a directory without its slash', async () => {
    expect(await headers('@/dir')).toEqual(['HTTP/1.1 301 Moved Permanently', ...refusal(169), 'Location: http://127.0.0.1:18080/dir/', 'Connection: keep-alive', 'X-Http: h']);
  });
  it('an empty answer has no length', async () => {
    expect(await headers('@/empty')).toEqual(['HTTP/1.1 204 No Content', 'Server: nginx/1.24.0', 'Date: D', 'Connection: keep-alive', 'X-Http: h']);
  });
  it('a text typed in the configuration', async () => {
    expect(await headers('@/txt')).toEqual(['HTTP/1.1 200 OK', 'Server: nginx/1.24.0', 'Date: D', 'Content-Type: application/octet-stream', 'Content-Length: 7', 'Connection: keep-alive', 'X-Http: h']);
  });
  it('a client that wants to close, and a part of the file', async () => {
    expect(await headers('-H "Connection: close" @/')).toContain('Connection: close');
    expect((await headers('-r 0-3 @/')).slice(-3)).toEqual(['ETag: E', 'X-Http: h', 'Content-Range: bytes 0-3/14']);
  });
  it('HEAD sends the length and no byte of the page', async () => {
    expect(await headers('-I @/')).toEqual([...page, 'X-Http: h', 'Accept-Ranges: bytes']);
    await run('tcpdump -i lo -w /root/head.pcap tcp port 18080 & curl -sI http://127.0.0.1:18080/ >/dev/null; kill %1');
    expect((await run('tcpdump -r /root/head.pcap -A 2>/dev/null | grep -c "<h1>"')).trim()).toBe('0');
  });
});

const PLACES = `server {
  listen 18081; root /srv/www; index index.html; server_tokens off;
  location = /exact { return 200 "exact"; }
  location /exact { return 200 "prefix $uri"; }
  location ^~ /static/ { return 200 "static"; }
  location ~ \\.png$ { return 200 "case"; }
  location ~* ^/(img)/(.+)\\.png$ { return 200 "nocase $1 $2"; }
  location ~ /\\. { deny all; }
  location /admin/ { allow 10.0.0.0/8; deny all; }
  location /me/ { alias /srv/www/admin/; allow 127.0.0.1; deny all; }
  location /files { alias /srv/www/img; }
  location /out/ { return 200 "outer"; location ~ in { return 200 "inner regex"; } location /out/deep/ { return 200 "deep"; } }
  location ~* ^/pic/(.*)$ { alias /srv/www/img/$1; }
}
`;

describe('the location nginx chooses, as captured', () => {
  beforeAll(async () => {
    await run('mkdir -p /srv/www/img /srv/www/admin; echo a > /srv/www/admin/index.html; echo p > /srv/www/img/a.PNG; echo s > /srv/www/.secret');
    await run(`cat > /etc/nginx/conf.d/places.conf <<'FIN'\n${PLACES}FIN`);
    expect(await run('nginx -t && systemctl reload nginx')).toContain('test is successful');
  });

  const answers: readonly (readonly [string, string])[] = [
    ['/exact', '200 exact'], ['/exact/', '200 prefix /exact/'], ['/static/x.png', '200 static'], ['/x.png', '200 case'], ['/img/a.PNG', '200 nocase img a'],
    ['/me/', '200 a'], ['/me/index.html', '200 a'], ['/files/a.PNG', '200 p'], ['/out/x', '200 outer'], ['/out/in', '200 inner regex'],
    ['/out/deep/in', '200 inner regex'], ['/out/deep/x', '200 deep'], ['/pic/a.PNG', '200 p'],
  ];
  for (const [path, answer] of answers) it(path, async () => {
    expect((await run(`curl -s -w '%{http_code} ' -o /tmp/out http://127.0.0.1:18081${path}; cat /tmp/out`)).trim()).toBe(answer);
  });

  it('a denied address gets 403 and a line in the error log', async () => {
    for (const path of ['/.secret', '/admin/']) expect(await run(`curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:18081${path}`)).toBe('403');
    expect(await run('tail -n 1 /var/log/nginx/error.log')).toMatch(/access forbidden by rule, client: 127\.0\.0\.1, server: .*, request: "GET \/admin\/ HTTP\/1\.1"/);
  });

  it('server_tokens off hides the version in the header and in the page', async () => {
    expect(await run('curl -si http://127.0.0.1:18081/nope')).toMatch(/^HTTP\/1\.1 404 Not Found\r?\nServer: nginx\r?\n[\s\S]*Content-Length: 146\r?\n[\s\S]*<center>nginx<\/center>/);
  });

  const refusals: readonly (readonly [string, string])[] = [
    ['location /a { } location /a { }', 'duplicate location "/a"'], ['location ~ ( { }', 'pcre2_compile() failed: missing closing parenthesis in "("'],
    ['allow foo;', 'invalid parameter "foo"'], ['allow;', 'invalid number of arguments in "allow" directive'], ['satisfy foo;', 'invalid value "foo"'],
    ['location /a { alias /x; alias /y; }', '"alias" directive is duplicate'], ['location /a { root /x; alias /y; }', '"alias" directive is duplicate, "root" directive was specified earlier'],
    ['location = /a { location /a/b { } }', 'location "/a/b" cannot be inside the exact location "/a"'], ['location /a { location /b { } }', 'location "/b" is outside location "/a"'],
    ['location foo /a { }', 'invalid location modifier "foo"'], ['server_tokens maybe;', 'invalid value "maybe"'], ['alias /x;', '"alias" directive is not allowed here'],
  ];
  for (const [text, message] of refusals) it(`refuses ${text}`, async () => {
    await run(`cat > /etc/nginx/conf.d/bad.conf <<'FIN'\nserver {\nlisten 18099;\n${text}\n}\nFIN`);
    expect(await run('nginx -t')).toContain(`nginx: [emerg] ${message} in /etc/nginx/conf.d/bad.conf:3\n`);
    await run('rm /etc/nginx/conf.d/bad.conf');
  });
});

describe('apache2', () => {
  beforeAll(async () => {
    await run('systemctl stop nginx; mkdir -p /var/www/html/dir; echo "<h1>site</h1>" > /var/www/html/index.html; systemctl start apache2');
  });

  it('a file', async () => {
    expect(await headers('@/', 80)).toEqual(['HTTP/1.1 200 OK', 'Date: D', 'Server: Apache/2.4.52 (Ubuntu)', 'Last-Modified: D', 'ETag: E', 'Accept-Ranges: bytes', 'Content-Length: 14', 'Content-Type: text/html']);
  });
  it('a page that does not exist', async () => {
    const [status, date, name, length, type] = await headers('@/nothing', 80);
    expect([status, date, name, type]).toEqual(['HTTP/1.1 404 Not Found', 'Date: D', 'Server: Apache/2.4.52 (Ubuntu)', 'Content-Type: text/html; charset=iso-8859-1']);
    expect(length).toMatch(/^Content-Length: \d+$/);
  });
  it('a directory without its slash moves', async () => {
    expect((await headers('@/dir', 80)).slice(0, 4)).toEqual(['HTTP/1.1 301 Moved Permanently', 'Date: D', 'Server: Apache/2.4.52 (Ubuntu)', 'Location: http://127.0.0.1/dir/']);
  });
});
