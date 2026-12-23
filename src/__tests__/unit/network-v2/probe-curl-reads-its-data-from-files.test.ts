/*
 * `curl -d @file` sent the text "@file", `--data-binary` and `--data-raw` were the same option, `--data-urlencode`
 * encoded the whole of `=text` and never read `name@file`, `-H @file` and `--json` did not exist, and piped data was
 * taken for one more URL.
 *
 * Authority: curl 8.5.0, src/tool_getparam.c and src/tool_paramhlp.c (file2string drops line ends, file2memory keeps
 * them), and the curl 8.5.0 binary of Ubuntu for the texts and the exit codes.
 *
 * Measured against the commit before (e986026e2, in a worktree): 10 of the 15 cases fall. Pass either way: `-d a=1` (witness),
 * `--data-binary @`, `--data-raw @` (the literal text has the same length) and two `--data-urlencode` forms whose length
 * does not tell them apart.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = (command: string): Promise<string> => server.executeCommand(command);
const sent = async (options: string, before = ''): Promise<string> =>
  (await run(`${before}curl -s -v ${options} http://127.0.0.1/ 2>&1 | grep -E '^> (POST|PUT|GET|Accept|Content-)'`)).replace(/^> /gm, '');

beforeAll(async () => {
  server = new LinuxServer('linux-server', 'S', 0, 0);
  server.powerOn();
  await run("systemctl start nginx; printf 'a b\\r\\nc\\n' > /tmp/d; printf 'X-Un: 1\\nAccept: text/plain\\n' > /tmp/h");
});

const FORM = 'Content-Type: application/x-www-form-urlencoded';
const HINT = "curl: try 'curl --help' or 'curl --manual' for more information";

describe('the body', () => {
  it.each([
    ['-d @/tmp/d', 4], ['--data-ascii @/tmp/d', 4], ['--data-binary @/tmp/d', 7], ['--data-raw @/tmp/d', 7],
    ['--data-urlencode n@/tmp/d', 'n=a+b%0D%0Ac%0A'.length], ['--data-urlencode @/tmp/d', 'a+b%0D%0Ac%0A'.length],
    ["--data-urlencode '=a b'", 3], ["--data-urlencode 'n=a b!'", 'n=a+b%21'.length], ['-d a=1 -d @/tmp/d', 'a=1&a bc'.length],
  ])('%s sends %i bytes', async (options, length) => {
    expect(await sent(options)).toBe(`POST / HTTP/1.1\nAccept: */*\nContent-Length: ${length}\n${FORM}`);
  });
  it('--json names both media types and concatenates', async () => {
    expect(await sent("--json '{\"a\":' --json '1}'")).toBe('POST / HTTP/1.1\nAccept: application/json\nContent-Length: 7\nContent-Type: application/json');
  });
  it('- is standard input', async () => {
    expect(await sent('-d @-', 'echo salut | ')).toContain('Content-Length: 5\n');
    expect(await sent('-T -', 'echo salut | ')).toMatch(/^PUT .*[^]*Content-Length: 6$/m);
  });
});

describe('what cannot be read', () => {
  it('stops before any transfer, with 26', async () => {
    expect(await run('curl -d @/nulle/part http://127.0.0.1/; echo $?'))
      .toBe(`curl: Failed to open /nulle/part\ncurl: option -d: error encountered when reading a file\n${HINT}\n26`);
    expect(await run('curl -s --data-urlencode n@/nulle/part http://127.0.0.1/; echo $?'))
      .toBe(`curl: option --data-urlencode: error encountered when reading a file\n${HINT}\n26`);
    expect(await run('curl -T /nulle/part http://127.0.0.1/; echo $?'))
      .toBe(`curl: Can't open '/nulle/part'\n${HINT}\ncurl: (26) Failed to open/read local data from file/application\n26`);
  });
});

describe('the rest of the line', () => {
  it('-H @file gives one header a line', async () => {
    expect(await sent('-H @/tmp/h')).toBe('GET / HTTP/1.1\nAccept: text/plain'.replace('GET / HTTP/1.1\n', 'GET / HTTP/1.1\n'));
  });
  it('input nobody asked for is neither a URL nor eaten', async () => {
    expect(await run("printf 'x' | curl -s http://127.0.0.1:1; echo $?")).toBe('7');
    expect(await run("printf 'a\\nb\\n' | while read x; do curl -s http://127.0.0.1:1; echo $x; done")).toBe('a\nb');
  });
  it('witness: plain data', async () => {
    expect(await sent('-d a=1')).toBe(`POST / HTTP/1.1\nAccept: */*\nContent-Length: 3\n${FORM}`);
  });
});
