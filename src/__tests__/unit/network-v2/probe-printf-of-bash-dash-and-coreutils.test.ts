/**
 * The three printf a Debian machine carries: the bash 5.2 builtin, the dash builtin and /usr/bin/printf of coreutils.
 * Every expected answer was recorded on real programs (bash 5.2.21, dash 0.5.12, coreutils 9.4, uid 65534, LANG=C.UTF-8); the texts of
 * coreutils are those of src/printf.c at tag v8.32, those of dash of src/bltin/printf.c.
 * Discriminated on the parent commit: 34 of the 57 cases fall. The 23 that pass either way are non-regressions, nine bash lines (missing
 * format character ×3, `%5y`, `%b` with an octal, `3x`, `%.2c`, `%q`, a reused format) and fourteen dash lines (all but the `\c \E \x`
 * escapes, the range error, `abc%y` and the empty `%c`), and they witness that the lab reads both streams soundly.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

type Row = readonly [shell: string, line: string, stdout: string, stderr: string];

const ROWS: readonly Row[] = [
  ["bash", "printf 'a\\\"b\\cb\\x|'", "a\"b\\cb\\x|[0]", "bash: line 1: printf: missing hex digit for \\x"],
  ["bash", "printf '%d|' 99999999999999999999", "9223372036854775807|[0]", "bash: line 1: printf: warning: 99999999999999999999: Numerical result out of range"],
  ["bash", "printf '%5'", "[1]", "bash: line 1: printf: `%5': missing format character"],
  ["bash", "printf '%'", "[1]", "bash: line 1: printf: `%': missing format character"],
  ["bash", "printf '%-5'", "[1]", "bash: line 1: printf: `%-5': missing format character"],
  ["bash", "printf '%5y'", "[1]", "bash: line 1: printf: `y': invalid format character"],
  ["bash", "printf '%c|%c|' '' | od -c", "0000000  \\0   |  \\0   |\n0000004\n[0]", ""],
  ["bash", "printf 'abc%y' 1", "abc[1]", "bash: line 1: printf: `y': invalid format character"],
  ["bash", "printf 'a%dz%y' q", "a0z[1]", "bash: line 1: printf: q: invalid number\nbash: line 1: printf: `y': invalid format character"],
  ["bash", "printf 'a%(x)d|%d' 5", "a%(x)d|5[0]", "bash: line 1: printf: warning: `d': invalid time format specification"],
  ["bash", "printf '\\u|\\Uz'", "\\u|\\Uz[0]", "bash: line 1: printf: missing unicode digit for \\u\nbash: line 1: printf: missing unicode digit for \\U"],
  ["bash", "printf '%b' 'a\\x|\\u'", "a\\x|\\u[0]", "bash: line 1: printf: missing hex digit for \\x\nbash: line 1: printf: missing unicode digit for \\u"],
  ["bash", "printf '\\E|' | od -c", "0000000 033   |\n0000002\n[0]", ""],
  ["bash", "printf '\\0101|\\101' | od -c", "0000000  \\b   1   |   A\n0000004\n[0]", ""],
  ["bash", "printf '%b' '\\\"q\\0101'", "\\\"qA[0]", ""],
  ["bash", "printf '%d' 0x", "0[1]", "bash: line 1: printf: 0x: invalid hex number"],
  ["bash", "printf '%d' 08", "0[1]", "bash: line 1: printf: 08: invalid octal number"],
  ["bash", "printf '%d' 3x", "3[1]", "bash: line 1: printf: 3x: invalid number"],
  ["bash", "printf '%.2c|' ab", "a|[0]", ""],
  ["bash", "printf '%q|%q' 'a b'", "a\\ b|''[0]", ""],
  ["bash", "printf '%s|%d|%x\\n' a 1 2 b 3", "a|1|2\nb|3|0\n[0]", ""],
  ["bash", "/usr/bin/printf 'abc%y' 1", "abc[1]", "/usr/bin/printf: %y: invalid conversion specification"],
  ["bash", "/usr/bin/printf '%d|%d|' q 3x", "0|3|[1]", "/usr/bin/printf: ‘q’: expected a numeric value\n/usr/bin/printf: ‘3x’: value not completely converted"],
  ["bash", "/usr/bin/printf a b", "a[0]", "/usr/bin/printf: warning: ignoring excess arguments, starting with ‘b’"],
  ["bash", "/usr/bin/printf", "[1]", "/usr/bin/printf: missing operand\nTry '/usr/bin/printf --help' for more information."],
  ["bash", "/usr/bin/printf '%q %q' \"a b\" ''", "'a b' ''[0]", ""],
  ["bash", "/usr/bin/printf '%5b|%b' a 'x\\ty'", "[1]", "/usr/bin/printf: %5b: invalid conversion specification"],
  ["bash", "/usr/bin/printf '%s %d\\n' a", "a 0\n[0]", ""],
  ["bash", "/usr/bin/printf '%(%Y)T' 0", "[1]", "/usr/bin/printf: %(: invalid conversion specification"],
  ["bash", "/usr/bin/printf '\\c' b", "[0]", ""],
  ["bash", "/usr/bin/printf '%#d' 3", "[1]", "/usr/bin/printf: %#d: invalid conversion specification"],
  ["bash", "/usr/bin/printf '%c|' '' xy | od -c", "0000000  \\0   |   x   |\n0000004\n[0]", ""],
  ["bash", "env printf 'q\\x'", "q[1]", "printf: missing hexadecimal number in escape"],
  ["bash", "/usr/bin/printf '\\E\\0101\\\"' | od -c", "0000000   \\   E  \\b   1   \"\n0000005\n[0]", ""],
  ["bash", "/usr/bin/printf '%d' 99999999999999999999", "9223372036854775807[1]", "/usr/bin/printf: ‘99999999999999999999’: Numerical result out of range"],
  ["bash", "/usr/bin/printf '%.2c' ab", "[1]", "/usr/bin/printf: %.2c: invalid conversion specification"],
  ["bash", "/usr/bin/printf -v x", "-v[0]", "/usr/bin/printf: warning: ignoring excess arguments, starting with ‘x’"],
  ["dash", "printf", "[2]", "dash: 1: printf: usage: printf format [arg ...]"],
  ["dash", "printf '%5b|' 'a\\tb'", "  a\tb|[0]", ""],
  ["dash", "printf '%b' '\\0101\\101\\c' z", "AA[0]", ""],
  ["dash", "printf '%'", "[2]", "dash: 1: printf: missing format character"],
  ["dash", "printf '%5'", "[2]", "dash: 1: printf: missing format character"],
  ["dash", "printf a b c", "a[0]", ""],
  ["dash", "printf '%q' x", "[2]", "dash: 1: printf: %q: invalid directive"],
  ["dash", "printf '%*d|%.*d' 5 3 2 1", "    3|01[0]", ""],
  ["dash", "printf '%d' \"'a\"", "97[0]", ""],
  ["dash", "printf -- %s x", "x[0]", ""],
  ["dash", "printf '%d' q", "0[1]", "dash: 1: printf: q: expected numeric value"],
  ["dash", "printf 'a\\'", "a\\[0]", ""],
  ["dash", "printf '%f|%e' 1.5 q", "1.500000|0.000000e+00[1]", "dash: 1: printf: q: expected numeric value"],
  ["dash", "printf '\\101\\0101\\c\\E\\x41\\\"' | od -c", "0000000   A  \\b   1   \\   c   \\   E   \\   x   4   1   \\   \"\n0000015\n[0]", ""],
  ["dash", "printf '%d|' 99999999999999999999", "9223372036854775807|[1]", "dash: 1: printf: 99999999999999999999: Numerical result out of range"],
  ["dash", "printf 'abc%y' 1", "abc[2]", "dash: 1: printf: %y: invalid directive"],
  ["dash", "printf '%d' 3x", "3[1]", "dash: 1: printf: 3x: not completely converted"],
  ["dash", "printf '%c|' '' | od -c", "0000000  \\0   |\n0000002\n[0]", ""],
];

let server: LinuxServer;

beforeAll(async () => {
  server = new LinuxServer('linux-server', 'SRV-PRINTF', 0, 0);
  await server.executeCommand('export LANG=C.UTF-8');
});

const quoted = (line: string): string => `'${line.replace(/'/g, `'\\''`)}'`;

describe('printf answers as the shell or the program that runs it', () => {
  it.each(ROWS)('%s: %s', async (shell, line, stdout, stderr) => {
    const shown = await server.executeCommand(`${shell} -c ${quoted(`${line}; echo "[$?]"`)} 2>/tmp/err`);
    expect([shown.trimEnd(), (await server.executeCommand('cat /tmp/err')).trimEnd()]).toEqual([stdout, stderr]);
  });

  it('prints its own help and version', async () => {
    expect(await server.executeCommand('/usr/bin/printf --version | head -1')).toBe('printf (GNU coreutils) 8.32');
    expect(await server.executeCommand('/usr/bin/printf --help | head -2')).toBe('Usage: /usr/bin/printf FORMAT [ARGUMENT]...\n  or:  /usr/bin/printf OPTION');
  });

  it('keeps the output without a newline apart from the diagnostic that follows it', async () => {
    await server.executeCommand("/usr/bin/printf '%dz' q > /tmp/out 2> /tmp/err");
    expect(await server.executeCommand('cat /tmp/out; echo; cat /tmp/err')).toBe('0z\n/usr/bin/printf: ‘q’: expected a numeric value');
  });
});
