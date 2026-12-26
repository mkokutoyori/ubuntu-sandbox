/**
 * awk is GNU awk 5.1.0, the version of the jammy archive.
 *
 * Measured before: awk was a reduced interpreter that answered with the error
 * texts of mawk while /usr/bin/awk led to gawk. It had no getline from a
 * command, no two-way pipe, no FPAT, FIELDWIDTHS, RT, PROCINFO, SYMTAB,
 * namespaces, @include, arrays of arrays, indirect calls, switch, gensub,
 * BEGINFILE or in-place edition; it matched patterns with the regular
 * expressions of JavaScript, walked arrays in insertion order, and every error
 * of a program was silent or invented. A script with `#!/usr/bin/awk -f` did
 * not run.
 *
 * Authority: gawk-5.1.0.tar.gz (ftp.gnu.org): awkgram.y, eval.c, interpret.h,
 * builtin.c, field.c, io.c, main.c, node.c, re.c, str_array.c, int_array.c,
 * cint_array.c, random.c, msg.c, extension/inplace.c, ordchr.c, readfile.c and
 * awklib. The test suite of the same archive was replayed through the engine:
 * 361 of its 445 cases answer byte for byte; the others need --lint, the
 * debugger, the profiler, MPFR, a compiled extension, an undecodable locale or
 * a shell the replay did not have.
 *
 * Discrimination (worktree of the parent commit): 49 of the 55 cases fall. The
 * six others are forms the old interpreter knew: a range, a change of $2 and
 * NF, gensub with groups, toupper on accents, nextfile, an exit on a pipe.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = async (command: string): Promise<string> => (await server.executeCommand(command)).replace(/\n$/, '');

beforeAll(async () => {
  server = new LinuxServer('linux-server', 'awk', 0, 0);
  await run("printf 'a\\nb\\nc\\n' > /tmp/t1; printf 'x\\ny\\n' > /tmp/t2");
});

const answers = (cases: readonly (readonly [string, string])[]): void => {
  it.each(cases)('%s', async (command, expected) => { expect(await run(command)).toBe(expected); });
};

describe('the program and its options', () => {
  answers([
    ['awk --version | head -n 1', 'GNU Awk 5.1.0, API: 3.0 (GNU MPFR 4.1.0, GNU MP 6.2.1)'],
    ['awk -W version | head -n 1', 'GNU Awk 5.1.0, API: 3.0 (GNU MPFR 4.1.0, GNU MP 6.2.1)'],
    ['awk -F 2>&1 | head -n 1', 'awk: option requires an argument -- F'],
    ["awk --zorglub '{print}' 2>&1 | head -n 1", 'Usage: awk [POSIX or GNU style options] -f progfile [--] file ...'],
    ["awk 'BEGIN{print ARGV[1]}' -z", '-z'],
    ["awk -v 2x=1 1; echo $?", "awk: fatal: `2x' is not a legal variable name\n2"],
    ["awk '{print v}' v=1 /tmp/t2 v=2 /tmp/t2", '1\n1\n2\n2'],
    ["awk -S 'BEGIN{system(\"id\")}'; echo $?", "awk: cmd. line:1: fatal: 'system' function not allowed in sandbox mode\n2"],
    ["awk -c 'BEGIN{print systime()}'; echo $?", "awk: cmd. line:1: fatal: function `systime' not defined\n2"],
    ["awk -i join -e 'BEGIN{split(\"a b c\",x); print join(x,1,3,\"+\")}'", 'a+b+c'],
    ["awk -l ordchr 'BEGIN{print ord(\"a\"), chr(98)}'", '97 b'],
    ["printf '#!/usr/bin/awk -f\\nBEGIN{print \"script\", ARGC, ARGV[1]}\\n' > /tmp/s; chmod +x /tmp/s; /tmp/s foo", 'script 2 foo'],
    ["echo 'one two' > /tmp/f; awk -i inplace '{print $2}' /tmp/f; cat /tmp/f", 'two'],
  ]);
});

describe('the language', () => {
  answers([
    ["awk 'BEGIN{a[\"x\"][\"y\"]=1; for(i in a) for(j in a[i]) print i,j; print isarray(a[\"x\"]), typeof(a), typeof(b), typeof(1), typeof(@/r/)}'", 'x y\n1 array untyped number regexp'],
    ["awk 'function f(n){return n<2?n:f(n-1)+f(n-2)} BEGIN{print f(15); g=\"f\"; print @g(10)}'", '610\n55'],
    ["awk 'BEGIN{switch(\"b\"){case /a/: print 1; break; case \"b\": print 2; default: print 3}}'", '2\n3'],
    ["awk 'BEGIN{b[\"one\"];b[\"two\"];b[\"three\"]; for(k in b) printf \"%s \",k; print \"\"}'", 'three two one '],
    ["awk 'BEGIN{PROCINFO[\"sorted_in\"]=\"@ind_num_desc\"; a[1];a[10];a[2]; for(k in a) print k}'", '10\n2\n1'],
    ["awk 'BEGIN{n=split(\"c a b\",t); asort(t); for(i=1;i<=n;i++) printf \"%s \",t[i]; print \"\"}'", 'a b c '],
    ["awk 'BEGIN{print 1e300*1e300, 2**10, 7%-3, -7%3, 0x11, 011}'", '+inf 1024 1 -1 17 9'],
    ["awk 'BEGIN{srand(1); print rand(), rand(); print srand(5), srand()}'", '0.924046 0.593909\n1 5'],
    ["awk 'BEGIN{x = 3; print SYMTAB[\"x\"]; SYMTAB[\"x\"] = 4; print x}'", '3\n4'],
    ["awk '@namespace \"n\"; BEGIN{v = 1; print n::v, awk::v \"-\"}'", '1 -'],
    ["awk '/a/,/b/' /tmp/t1; awk 'NR==1; END{print $0, NR}' /tmp/t1", 'a\nb\na\nc 3'],
  ]);
});

describe('fields, records and strings', () => {
  answers([
    ["echo 'x=1;y=2' | awk 'BEGIN{FS=\"[=;]\"}{$2=\"z\"; print; print NF; NF=2; print; $5=\"e\"; print}'", 'x z y 2\n4\nx z\nx z   e'],
    ["printf '1,\"a,b\",3\\n' | awk -v FPAT='([^,]+)|(\"[^\"]+\")' '{print $2, NF}'", '"a,b" 3'],
    ["echo 20260131 | awk -v FIELDWIDTHS='4 2 2' '{print $3\"/\"$2\"/\"$1}'", '31/01/2026'],
    ["printf 'a1b22c' | awk -v RS='[0-9]+' '{print $0 \":\" RT}'", 'a:1\nb:22\nc:'],
    ["printf 'a\\nb\\n\\nc d\\n' | awk -v RS= '{print NR\": \"$1\"-\"$NF}'", '1: a-b\n2: c-d'],
    ["echo 'aaa bbb' | awk '{gsub(/a/,\"[&]\"); print; gsub(/b*/,\"X\"); print}'", '[a][a][a] bbb\nX[XaX]X[XaX]X[XaX]X X'],
    ["echo abc | awk '{print gensub(/(.)(.)/,\"\\\\2\\\\1\",1); sub(/b/,\"\\\\&\"); print}'", 'bac\na&c'],
    ["awk 'BEGIN{print toupper(\"élan\"), length(\"élan\"); printf \"%5s|\\n\",\"é\"}'", 'ÉLAN 4\n    é|'],
    ["awk 'BEGIN{print substr(\"hello\",0,3), substr(\"hello\",-1), substr(\"hello\",4,10), index(\"abc\",\"c\")}'", 'hel hello lo 3'],
    ["awk 'BEGIN{print strtonum(\"0x1F\"), and(12,10), or(12,10), xor(12,10), lshift(1,4)}'", '31 8 14 6 16'],
    ["awk 'BEGIN{printf \"%c%c|%5.1e|%#o|%i\\n\",65,\"hello\",1234.5,8,3.9}'", 'Ah|1.2e+03|010|3'],
    ["awk 'BEGIN{print strftime(\"%Y-%m-%d %H:%M:%S\",0,1), mktime(\"1970 01 02 00 00 00\",1)}'", '1970-01-01 00:00:00 86400'],
  ]);
});

describe('files, commands and statuses', () => {
  answers([
    ["awk 'BEGIN{while ((\"echo x; echo y\" | getline l) > 0) print \"<\" l \">\"}'", '<x>\n<y>'],
    ["awk 'BEGIN{print \"b\\na\" | \"sort\"; close(\"sort\"); print \"done\"}'", 'a\nb\ndone'],
    ["awk 'BEGIN{print \"z\" |& \"cat\"; close(\"cat\",\"to\"); \"cat\" |& getline r; print r}'", 'z'],
    ["awk 'BEGIN{print (getline x < \"/nope\"), ERRNO}'", '-1 No such file or directory'],
    ["awk 'BEGIN{r=system(\"exit 3\"); print r; exit 4}'; echo $?", '3\n4'],
    ["awk 'FNR==2{nextfile} {print FILENAME, NR, FNR}' /tmp/t1 /tmp/t2", '/tmp/t1 1 1\n/tmp/t2 3 1'],
    ["awk 'BEGINFILE{if(ERRNO){print \"skip\",FILENAME; nextfile}} ENDFILE{print FNR}' /tmp/t1 /tmp/none", '3\nskip /tmp/none'],
    ["yes | awk 'NR==3{print; exit}'", 'y'],
    ["awk '{print $1}' /tmp /tmp/t2", "awk: warning: command line argument `/tmp' is a directory: skipped\nx\ny"],
  ]);
});

describe('the errors', () => {
  answers([
    ["awk '{print' /etc/hosts; echo $?", 'awk: cmd. line:1: {print\nawk: cmd. line:1:       ^ unexpected newline or end of string\n1'],
    ["awk 'BEGIN { print 1 +* 2 }'; echo $?", 'awk: cmd. line:1: BEGIN { print 1 +* 2 }\nawk: cmd. line:1:                  ^ syntax error\n1'],
    ["awk 'BEGIN{print 1/0}'; echo $?", 'awk: cmd. line:1: fatal: division by zero attempted\n2'],
    ["awk '{print $1}' /nope; echo $?", "awk: fatal: cannot open file `/nope' for reading: No such file or directory\n2"],
    ["awk 'BEGIN{print 1 > \"/tmp/d/none/f\"}'; echo $?", "awk: cmd. line:1: fatal: cannot redirect to `/tmp/d/none/f': No such file or directory\n2"],
    ["awk 'BEGIN{x=1; x[1]=2}'; echo $?", "awk: cmd. line:1: fatal: attempt to use scalar `x' as an array\n2"],
    ["awk 'function f(c){print c} BEGIN{a[1]; f(a)}'; echo $?", "awk: cmd. line:1: fatal: attempt to use array `c (from a)' in a scalar context\n2"],
    ["awk '/(/'; echo $?", 'awk: cmd. line:1: fatal: invalid regexp: Unmatched ( or \\(: /(/\n2'],
    ["awk 'BEGIN{print log(-1)}'", 'awk: cmd. line:1: warning: log: received negative argument -1\n-nan'],
    ["awk 'BEGIN{print substr(1)}'; echo $?", 'awk: cmd. line:1: BEGIN{print substr(1)}\nawk: cmd. line:1:                      ^ 1 is invalid as number of arguments for substr\n1'],
  ]);
});
