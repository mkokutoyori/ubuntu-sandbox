/**
 * zgrep, zegrep and zfgrep search compressed files.
 *
 * Measured before the change: "command not found", although the gzip package that carries zcat ships them. They are shell
 * scripts of gzip 1.12 (zgrep.in, /usr/bin/zgrep of the package gzip 1.12-1ubuntu3): options sorted one by one, then for each
 * file "gzip -cdfq -- FILE | grep --label FILE". Every expected answer below was produced by that script, run as an
 * ordinary user in a scratch directory, standard error merged with the output. Not pinned: the wording of grep for a bad
 * pattern or an unknown option, since that container has another version of grep.
 *
 * gzip -q hides the warnings, not the errors (gzip.c, progerror and WARN): "gzip -q nofile" used to stay silent, and the
 * messages of gzip went to standard output with the data.
 *
 * Before the change every case falls.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;

beforeAll(async () => {
  server = new LinuxServer('linux-server', 'SRV');
  server.powerOn();
  await server.executeCommand("mkdir /tmp/zz; cd /tmp/zz; printf 'un\\ndeux\\ntrois\\n' > a; printf 'deux bis\\nquatre\\n' | gzip -c > b.gz; "
    + "printf 'x\\n' > c; printf 'deux\\nun\\n' > pat");
});

const CASES: ReadonlyArray<readonly [string, string]> = [
  ["zgrep deux a b.gz", "a:deux\nb.gz:deux bis\n[0]"],
  ["zgrep -h deux a b.gz", "deux\ndeux bis\n[0]"],
  ["zgrep deux b.gz", "deux bis\n[0]"],
  ["zgrep -H deux b.gz", "b.gz:deux bis\n[0]"],
  ["zgrep -c deux a b.gz c", "a:1\nb.gz:1\nc:0\n[0]"],
  ["zgrep -l deux a b.gz c", "a\nb.gz\n[0]"],
  ["zgrep -L deux a b.gz c", "c\n[0]"],
  ["zgrep -in DEUX a b.gz", "a:2:deux\nb.gz:1:deux bis\n[0]"],
  ["zgrep rien a b.gz", "[1]"],
  ["zgrep deux nofile a", "gzip: nofile.gz: No such file or directory\na:deux\n[2]"],
  ["zgrep -l deux nofile a", "gzip: nofile.gz: No such file or directory\na\n[2]"],
  ["zgrep", "/usr/bin/zgrep: 188: 1: missing pattern; try `/usr/bin/zgrep --help' for help\n[2]"],
  ["zgrep -e", "/usr/bin/zgrep: 75: 1: -e option requires an argument\n[2]"],
  ["zgrep -r deux .", "/usr/bin/zgrep: -r: option not supported\n[2]"],
  ["zgrep -A1 deux a b.gz", "a:deux\na-trois\nb.gz:deux bis\nb.gz-quatre\n[0]"],
  ["zgrep -A 1 deux a", "deux\ntrois\n[0]"],
  ["zgrep -f pat a b.gz", "a:un\na:deux\nb.gz:deux bis\n[0]"],
  ["cat pat | zgrep -f - a", "un\ndeux\n[0]"],
  ["zgrep -f nopat a", "cat: nopat: No such file or directory\n[2]"],
  ["cat b.gz | zgrep deux", "deux bis\n[0]"],
  ["cat b.gz | zgrep -H deux -", "(standard input):deux bis\n[0]"],
  ["cat a| zgrep -l deux", "-\n[0]"],
  ["zgrep -q deux a b.gz", "[0]"],
  ["zgrep -E \"deux|quatre\" b.gz", "deux bis\nquatre\n[0]"],
  ["zegrep \"deux|un\" a b.gz", "a:un\na:deux\nb.gz:deux bis\n[0]"],
  ["zfgrep d.ux a", "[1]"],
  ["zgrep deux b", "deux bis\n[0]"],
  ["zgrep --version", "zgrep (gzip) 1.12\nCopyright (C) 2010-2018 Free Software Foundation, Inc.\nThis is free software.  You may redistribute copies of it under the terms of\nthe GNU General Public License <https://www.gnu.org/licenses/gpl.html>.\nThere is NO WARRANTY, to the extent permitted by law.\n\nWritten by Jean-loup Gailly.\n[0]"],
  ["zgrep --help", "Usage: /usr/bin/zgrep [OPTION]... [-e] PATTERN [FILE]...\nLook for instances of PATTERN in the input FILEs, using their\nuncompressed contents if they are compressed.\n\nOPTIONs are the same as for 'grep', except that the following 'grep'\noptions are not supported: --dereference-recursive (-R), --directories (-d),\n--exclude, --exclude-from, --exclude-dir, --include, --null (-Z),\n--null-data (-z), and --recursive (-r).\n\nReport bugs to <bug-gzip@gnu.org>.\n[0]"],
  ["zgrep a -- a b.gz", "b.gz:quatre\n[0]"],
  ["zgrep deux a -n", "2:deux\n[0]"],
  ["zgrep deux .", "[1]"],
  ["zgrep --include=x deux a", "/usr/bin/zgrep: --include=x: option not supported\n[2]"],
  ["zgrep -m1 -o . a b.gz", "a:u\na:n\nb.gz:d\nb.gz:e\nb.gz:u\nb.gz:x\nb.gz: \nb.gz:b\nb.gz:i\nb.gz:s\n[0]"],
  ["zgrep -e un -e trois a", "un\ntrois\n[0]"],
  ["zgrep -vn deux a", "1:un\n3:trois\n[0]"],
  ["zegrep", "/usr/bin/zgrep: 188: 1: missing pattern; try `/usr/bin/zgrep --help' for help\n[2]"],
  ["zgrep --color=always deux a", "\u001b[01;31m\u001b[Kdeux\u001b[m\u001b[K\n[0]"],
  ["zgrep -5 deux a", "un\ndeux\ntrois\n[0]"],
  ["zgrep -ce deux a b.gz", "a:1\nb.gz:1\n[0]"],
  ["zgrep -Hc deux a", "a:1\n[0]"],
  ["zegrep --help|head -2", "Usage: /usr/bin/zgrep [OPTION]... [-e] PATTERN [FILE]...\nLook for instances of PATTERN in the input FILEs, using their\n[0]"],
  ["zgrep -s deux nofile", "gzip: nofile.gz: No such file or directory\n[2]"],
];

describe('zgrep of gzip 1.12', () => {
  it.each(CASES)('%s', async (command, expected) => {
    expect(await server.executeCommand(`${command} 2>&1; echo "[$?]"`)).toBe(expected);
  });
});

describe('gzip -q', () => {
  it.each([
    ['gzip -q nofile', 'gzip: nofile: No such file or directory'],
    ['gzip -kq a; gzip -kq a', 'gzip: a.gz already exists;\tnot overwritten'],
    ['gzip -qdc c', 'gzip: c: not in gzip format'],
  ])('%s still says why it failed', async (command, expected) => {
    expect((await server.executeCommand(`(${command}) 2>&1`)).trim()).toBe(expected);
    expect(await server.executeCommand(`(${command}) 2>/dev/null`)).toBe('');
  });
});
