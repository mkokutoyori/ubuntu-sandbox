/*
 * Probe - SET TAB and SET TRIMOUT, measured on Oracle Database 19c Enterprise Edition 19.3.0.0.0 (container `o19c`, `sqlplus -s`,
 * captures t19z, t20o and t20p, read with `cat -A` so that a tab and a trailing blank are visible). Lines are compared as printed,
 * trailing blanks included. SQL*Plus on Linux starts with TAB ON; the simulator starts with TAB OFF (see TODO.md), so each capture sets it.
 * What 19c does under TAB ON: a run of two blanks or more that is followed by a character is cut at the tab stops (every 8 columns);
 * each piece that reaches a stop and spans two columns or more becomes a tab, a piece of one column stays a blank, and what is left
 * after the last stop stays blanks. A single blank and the blanks at the end of a line never become tabs, and a tab already in the
 * data is printed as it is. It applies to the rows and headings of a query, to PROMPT, to DESC and to the statement an error echoes,
 * but not to the line of the error marker (t19z: 14 blanks before the '*' stay blanks). PROMPT drops the blanks before its text.
 * TRIMOUT OFF pads every printed line of a query to LINESIZE (not the blank lines), TRIMOUT ON removes the trailing blanks (the
 * renderer left some after a last column narrower than its heading). SET TAB and SET TRIM[OUT] take ON or OFF and answer SP2-0265
 * otherwise (OF is not an abbreviation). An error message is folded at LINESIZE - 1 (t20o and t20r: at LINESIZE 20, a line of 20
 * characters is folded, one of 19 is not); the simulator folded at LINESIZE. An ORA-00942 line is compared by its code: the simulator
 * words it as Oracle 23ai does (the object named), by another change.
 * Discrimination (git stash of src/database and src/terminal): 47 of the 63 cases fail before the fix. The 16 that pass either way:
 * seven lines whose blanks 19c keeps as blanks under TAB ON, the witnesses that the conversion does not reach too far (t19z 4,
 * t20o 2, 4, 5, 9 and 25, t20p 7, the data tab); SHOW USER and SHOW LINESIZE (t19z 9 and 10); and seven silent SET or COLUMN
 * statements (t19z 2, 12, 14 and 16, t20o 13, 19 and 21).
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { resetAllOracleInstances } from '@/terminal/commands/database';

interface Capture {
  readonly name: string;
  readonly cases: readonly (readonly [statement: string, expected: readonly string[]])[];
}

const DESC_RULE = ' ' + '-'.repeat(41) + ' -------- ' + '-'.repeat(28);
const byCode = (line: string): string => line.replace(/^(ORA-00942):.*$/, '$1');

const SP2_0265_TAB = 'SP2-0265: tab must be set ON or OFF';
const SP2_0265_TRIMOUT = 'SP2-0265: trimout must be set ON or OFF';

const CAPTURES: readonly Capture[] = [
  { name: 't19z', cases: [
    ['SET TAB ON', []],
    ['SET FEEDBACK OFF', []],
    ["SELECT 'abcdefg' a, 'x' b FROM dual;", ['', 'A\tB', '------- -', 'abcdefg x']],
    ["SELECT 'abcdef' a, 'x' b FROM dual;", ['', 'A      B', '------ -', 'abcdef x']],
    ['SELECT 1 n FROM dual;', ['', '\t N', '----------', '\t 1']],
    ["SELECT 'abcdefghijklmno' a, 'x' b FROM dual;", ['', 'A\t\tB', '--------------- -', 'abcdefghijklmno x']],
    ['PROMPT a        b         c', ['a\t b\t   c']],
    ['DESC dual', [' Name\t\t\t\t\t   Null?    Type', DESC_RULE, ' DUMMY\t\t\t\t\t\t    VARCHAR2(1)', '']],
    ['SHOW USER', ['USER is "SYSTEM"']],
    ['SHOW LINESIZE', ['linesize 80']],
    ['SELECT * FROM nosuch;', ['SELECT * FROM nosuch', ' '.repeat(14) + '*', 'ERROR at line 1:', 'ORA-00942: table or view does not exist', '', '']],
    ['SET FEEDBACK ON', []],
    ['SELECT 1 n FROM dual;', ['', '\t N', '----------', '\t 1', '', '1 row selected.', '']],
    ['SET FEEDBACK OFF', []],
    ['SET TRIMOUT OFF', []],
    ['SET LINESIZE 30', []],
    ["SELECT 'x' a FROM dual;", ['', 'A' + ' '.repeat(29), '-' + ' '.repeat(29), 'x' + ' '.repeat(29)]],
    ['SET TRIMOUT ON', []],
    ['SET TAB OFF', []],
    ['SHOW TAB', ['tab OFF']],
    ['SET TAB ON', []],
    ['SHOW TAB', ['tab ON']],
    ['SET TAB 1', [SP2_0265_TAB]],
    ['SET TAB X', [SP2_0265_TAB]],
    ['SET TRIMOUT 1', [SP2_0265_TRIMOUT]],
    ['SHOW TRIMOUT', ['trimout ON']],
    ['SET TRIMOUT OF', [SP2_0265_TRIMOUT]],
    ['SET TRIM OFF', []],
    ['SHOW TRIMOUT', ['trimout OFF']],
    ['SET TRIM ON', []],
  ] },
  { name: 't20o', cases: [
    ['set tab on', []],
    ['prompt abcdefg  x', ['abcdefg  x']],
    ['prompt abcdef  x', ['abcdef\tx']],
    ['prompt abcdefg x', ['abcdefg x']],
    ['prompt abcdef x', ['abcdef x']],
    ['prompt a               b', ['a\t\tb']],
    ['prompt a                b', ['a\t\t b']],
    ['prompt a       b', ['a\tb']],
    ['prompt a      b', ['a      b']],
    ['prompt         x', ['x']],
    ['prompt        x', ['x']],
    ['set trimout off', []],
    ['set linesize 20', []],
    ["select 'abcdefg  x' c from dual;", ['', 'C' + ' '.repeat(19), '-'.repeat(10) + ' '.repeat(10), 'abcdefg  x' + ' '.repeat(10), '']],
    ["select 'a' || chr(9) || 'b' c from dual;", ['', 'C' + ' '.repeat(19), '---' + ' '.repeat(17), 'a\tb' + ' '.repeat(17), '']],
    ['set trimout on', []],
    ["select 'a' || chr(9) || 'b' c from dual;", ['', 'C', '---', 'a\tb', '']],
    ["select 'a           b' c from dual;", ['', 'C', '-------------', 'a\t    b', '']],
    ['column c format a30', []],
    ["select 'a' c, 'b' d from dual;", ['', 'C', '-'.repeat(20), 'D', '-', 'a', 'b', '', '']],
    ['set feedback 1', []],
    ['select 1 a from dual;', ['', '\t A', '----------', '\t 1', '', '1 row selected.', '']],
    ['select nosuch    from dual;', ['select nosuch\t from dual', '       *', 'ERROR at line 1:', 'ORA-00904:', '"NOSUCH": invalid', 'identifier', '', '']],
    ['set tab off', []],
    ['prompt a        b', ['a        b']],
    ["select 'a           b' c from dual;", ['', 'C', '-'.repeat(20), 'a           b', '', '1 row selected.', '']],
  ] },
  { name: 't20p', cases: [
    ['set tab on', []],
    ['prompt abcdefg         x', ['abcdefg \tx']],
    ['prompt abcdefg          x', ['abcdefg \t x']],
    ['prompt abcdefghijklmno         x', ['abcdefghijklmno \tx']],
    ['prompt a b       c', ['a b\t  c']],
    ['prompt ab      c', ['ab\tc']],
    ['prompt abcdefg \t x', ['abcdefg \t x']],
  ] },
];

describe('SET TAB and SET TRIMOUT lay the lines out as Oracle 19c does', () => {
  const printed = new Map<string, string[][]>();

  beforeAll(() => {
    resetAllOracleInstances();
    const server = new LinuxServer('linux-server', 'db', 100, 100);
    for (const capture of CAPTURES) {
      const shell = SqlPlusSubShell.create(server, ['system/oracle']).subShell;
      printed.set(capture.name, capture.cases.map(([statement]) => shell.processLine(statement).output.flatMap(line => line.split('\n')).map(byCode)));
      shell.dispose();
    }
  });

  for (const capture of CAPTURES) {
    capture.cases.forEach(([statement, expected], index) => {
      it(`${capture.name} ${index + 1}. ${JSON.stringify(statement)}`, () => {
        expect(printed.get(capture.name)![index]).toEqual(expected.map(byCode));
      });
    });
  }
});
