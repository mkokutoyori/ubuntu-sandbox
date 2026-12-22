/**
 * curl reads and writes file:// URLs.
 *
 * Measured before: `curl file:///etc/hostname` answered (3) URL using
 * bad/illegal format, and the scheme was refused.
 *
 * Authority: curl 8.5.0, the version the simulator announces, run on the
 * same files; the texts below are its answers. A redirection towards
 * file:// was measured against a local server.
 *
 * Discrimination (worktree of the parent commit): 11 of the 12 cases fall.
 * The witness, a http transfer, passes either way.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = (command: string): Promise<string> => server.executeCommand(command);

beforeEach(async () => {
  server = new LinuxServer('linux-server', 'vm', 0, 0);
  server.powerOn();
  await run("printf 'un\\ndeux\\n' > /tmp/cf.txt; touch -d '2026-12-22 19:52:12 UTC' /tmp/cf.txt; useradd -m lea");
});

describe('curl file://', () => {
  it.each(['file:///tmp/cf.txt', 'file://localhost/tmp/cf.txt', 'file://127.0.0.1/tmp/cf.txt', 'file:/tmp/cf.txt', 'file:///tmp/cf%2Etxt', "'file:///tmp/cf.txt?x=1#y'"])('%s', async (url) => {
    expect(await run(`curl -sS ${url}`)).toBe('un\ndeux');
  });
  it('names what is wrong', async () => {
    expect(await run('curl -sS file://autre/tmp/cf.txt; echo $?')).toBe('curl: (3) URL rejected: Bad file:// URL\n3');
    expect(await run('curl -sS file:///absent; echo $?')).toBe("curl: (37) Couldn't open file /absent\n37");
    expect(await run('curl -sS file:///tmp; echo $?')).toBe('0');
    expect(await run('su lea -c "curl -sS file:///etc/shadow"')).toBe("curl: (37) Couldn't open file /etc/shadow");
  });
  it('gives the size and the date as headers', async () => {
    const headers = 'Content-Length: 8\nAccept-ranges: bytes\nLast-Modified: Tue, 22 Dec 2026 19:52:12 GMT\n';
    expect(await run('curl -sI file:///tmp/cf.txt > /tmp/h; cat /tmp/h; wc -l < /tmp/h')).toBe(`${headers}3`);
    expect(await run('curl -si file:///tmp/cf.txt')).toBe(`${headers}\nun\ndeux`);
  });
  it('takes a range, writes out, uploads', async () => {
    expect(await run('curl -s -r 1-3 file:///tmp/cf.txt | od -An -c')).toBe('   n  \\n   d');
    expect(await run("curl -s -o /dev/null -w '%{http_code} %{size_download} %{scheme} %{url_effective} %{num_connects}' file:///tmp/cf.txt")).toBe('000 8 FILE file:///tmp/cf.txt 0');
    expect(await run('curl -sS -T /tmp/cf.txt file:///tmp/up; cat /tmp/up')).toBe('un\ndeux');
    expect(await run('curl -sS -T /tmp/cf.txt file:///absent/x; echo $?')).toBe("curl: (23) Can't open /absent/x for writing\n23");
  });
  it('says when it cannot write', async () => {
    expect(await run('curl -sS -o /absent/x file:///tmp/cf.txt; echo $?; ls -d /absent')).toBe("curl: (23) Failure writing output to destination\n23\nls: cannot access '/absent': No such file or directory");
    expect(await run('curl -o /absent/x file:///tmp/cf.txt 2>&1 | grep Warning')).toBe('Warning: Failed to open the file /absent/x: No such file or directory');
    expect(await run('su lea -c "curl -sS -D /etc/zz file:///tmp/cf.txt; echo $?"')).toMatch(/^curl: \(23\) Failed writing received data to disk\/application\n/);
  });
  it('is not where a server may send us', async () => {
    await run("apt-get install -y nginx > /dev/null; printf 'server { listen 80; return 302 file:///tmp/cf.txt; }\\n' > /etc/nginx/sites-available/default; systemctl restart nginx");
    expect(await run('curl -sS -L http://127.0.0.1/; echo $?')).toBe('curl: (1) Protocol "file" not supported or disabled in libcurl\n1');
  });
  it('WITNESS: http still works', async () => {
    await run('apt-get install -y nginx > /dev/null; systemctl start nginx');
    expect(await run("curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1/")).toBe('200');
  });
});
