/*
 * Probe — curl --help is the help of curl 8.5.0, and an option it names is never "unknown".
 *
 * Measured first: `curl` told the reader to try `curl --help`, which answered "option --help: is unknown" in a script and a text of
 * the simulator at the prompt; `-G`, `--url`, `--oauth2-bearer`, `--http1.1` and every `--no-OPTION` were "unknown" too.
 *
 * Authority: curl 8.5.0, src/tool_listhelp.c (258 options and their categories), src/tool_help.c, src/tool_getparam.c.
 *
 * Discrimination (the probe run on commit 4e4228a6b): 6 of the 7 cases fall. The one that passes either way is the WITNESS:
 * a word curl does not know stays unknown.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = (line: string): Promise<string> => server.executeCommand(line);

beforeEach(async () => {
  server = new LinuxServer('linux-server', 'SRV', 0, 0);
  server.powerOn();
});

describe('curl --help', () => {
  it('shows the important options, then how to see the others', async () => {
    const help = await run('curl --help');
    expect(help).toMatch(/^Usage: curl \[options\.\.\.\] <url>\n -d, --data <data>/);
    expect(help).toContain('\n -V, --version              Show version number and quit\n');
    expect(help.trimEnd()).toMatch(/Use "--help category" to get an overview of all categories\.\nFor all options use the manual or "--help all"\.$/);
  });

  it('a category, all of them, and a wrong one', async () => {
    expect((await run('curl -h tls')).split('\n').slice(0, 3)).toEqual([
      'Usage: curl [options...] <url>', 'tls: All TLS/SSL related options', '     --ca-native          Use CA certificates from the native OS',
    ]);
    expect((await run('curl --help all | wc -l')).trim()).toBe('259');
    expect(await run('curl --help zorg')).toContain('Invalid category provided, here is a list of all categories:\n\n auth        Different types of authentication methods\n');
  });
});

describe('the options it names', () => {
  it('one the simulator does not carry says so', async () => {
    expect(await run('curl --hsts x http://127.0.0.1/')).toContain('curl: option --hsts: is not implemented in this simulator');
  });

  it('WITNESS: a word curl does not know stays unknown', async () => {
    expect(await run('curl --zorg; echo $?')).toMatch(/^curl: option --zorg: is unknown\n[\s\S]*\n2$/);
  });

  it('-G sends the data in the query, after the one of the URL', async () => {
    await run('systemctl start nginx');
    expect(await run('curl -sv -G -d a=1 -d b=2 http://127.0.0.1/ 2>&1 | grep "> GET"')).toBe('> GET /?a=1&b=2 HTTP/1.1');
    expect(await run('curl -sv -G -d a=1 "http://127.0.0.1/?z=0" 2>&1 | grep "> GET"')).toBe('> GET /?z=0&a=1 HTTP/1.1');
  });

  it('--no-OPTION withdraws it', async () => {
    await run('systemctl start nginx');
    expect(await run("curl -s -i --no-include -o /dev/null -w '%{http_code}' --url http://127.0.0.1/")).toBe('200');
    expect(await run('curl -s -i --no-include http://127.0.0.1/ | head -1')).toBe('<!DOCTYPE html>');
  });

  it('--oauth2-bearer', async () => {
    await run('systemctl start nginx');
    expect(await run('curl -sv --oauth2-bearer JETON http://127.0.0.1/ 2>&1 | grep Authorization')).toBe('> Authorization: Bearer JETON');
  });
});
