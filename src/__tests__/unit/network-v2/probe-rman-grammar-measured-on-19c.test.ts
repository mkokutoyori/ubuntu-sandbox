/**
 * The command grammar of RMAN, captured on a real Oracle 19.3 (container ora19, RMAN started without a target: every statement below is refused at
 * parse time, nothing runs). Closing a prefix with " };" makes RMAN print the exact list of words it expected there, which is how the automaton of
 * grammar/rmanGrammarTable.ts was learned. rman-grammar-19c-corpus.json holds 1800 refusals closed that way ("refusals"), 540 statements as an
 * operator would type them ("typed", taken over from nine probes measured on release 23 and asked again on 19.3) and 14 statements that are valid.
 * Compared: the word found, the whole list, the bad identifier, the column.
 *
 * Discrimination: 85 of the 106 cases fail before the change (tables of expected words of release 23). The 21 others pass either way: the 14 WITNESS
 * cases, proving that a valid statement is not refused, and seven bare verbs (allocate, release, connect, duplicate, convert, switch, flashback)
 * whose list is the same in both releases.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';
import corpus from './rman-grammar-19c-corpus.json';

const UNRECOGNIZED = -1;

interface Refusal {
  readonly statement: string;
  readonly printed: readonly string[];
}

function verbOf(statement: string): string {
  return statement.toLowerCase().replace(/^(?:run\s*)?\{\s*/, '').split(/\s+/)[0] || '{';
}

type Row = [string, string, number, number, string?];

const refusalOf = (terminator: string) => ([statement, found, expected, column, bad]: Row): Refusal => ({
  statement: `${statement}${terminator}`,
  printed: expected === UNRECOGNIZED
    ? ['RMAN-01006: error signaled during parse', `RMAN-02001: unrecognized punctuation symbol "${found}"`]
    : [
        `RMAN-01009: syntax error: found "${found}": expecting one of: "${corpus.expected[expected]}"`,
        ...(bad === undefined ? [] : [`RMAN-01008: the bad identifier was: ${bad}`]),
        `RMAN-01007: at line 1 column ${column} file: standard input`,
      ],
});

const refusals: Refusal[] = [...(corpus.refusals as Row[]).map(refusalOf(' };')), ...(corpus.typed as Row[]).map(refusalOf(''))];

function syntaxErrors(shell: ReactiveRmanSubShell, statement: string): string[] {
  return shell.processLine(statement).output.filter(line => /^RMAN-0[12]/.test(line));
}

function unconnectedShell(): ReactiveRmanSubShell {
  return ReactiveRmanSubShell.create(new LinuxServer('linux-server', 'srv', 0, 0), []).subShell;
}

const byVerb = new Map<string, Refusal[]>();
for (const refusal of refusals) byVerb.set(verbOf(refusal.statement), [...(byVerb.get(verbOf(refusal.statement)) ?? []), refusal]);

describe('the RMAN grammar, as captured on Oracle 19.3', () => {
  afterEach(() => { resetAllOracleInstances(); __setSuperuserIsOsdba(true); });

  it.each([...byVerb.entries()].map(([verb, statements]) => ({ verb, statements })))('$verb', ({ statements }) => {
    const shell = unconnectedShell();
    const wrong = statements.map(({ statement, printed }) => ({
      statement, printed, answer: syntaxErrors(shell, statement),
    })).filter(({ printed, answer }) => answer.join('\n') !== printed.join('\n'));
    expect(wrong).toEqual([]);
  });

  it.each(corpus.accepted)('WITNESS: %s is not a syntax error', statement => {
    expect(syntaxErrors(unconnectedShell(), statement)).toEqual([]);
  });
});
