import type { EnvironmentLookup } from '../nls/ClientNls';
import { ORACLE_CONFIG } from '../OracleConfig';
import { messageFacility, messageFileEntry } from './ErrorMessageFile';

const USAGE = [
  'Usage: oerr facility error',
  '',
  'Facility is identified by the prefix string in the error message.',
  'For example, if you get ORA-7300, "ora" is the facility and "7300"',
  'is the error.  So you should type "oerr ora 7300".',
  '',
  'If you get LCD-111, type "oerr lcd 111", and so on.',
  '',
].join('\n');

const PERL_LINE_OF_SCRIPT = 29;

export interface OerrResult {
  readonly output: string;
  readonly stderr: string;
  readonly exitCode: number;
}

const refused = (stderr: string, exitCode = 0): OerrResult => ({ output: '', stderr, exitCode });

export function runOerr(args: readonly string[], environment: EnvironmentLookup): OerrResult {
  const home = environment('ORACLE_HOME') ?? '';
  if (home === '') return refused('ORACLE_HOME not set.  Please set ORACLE_HOME and try again.\n', 1);
  if (home.replace(/\/+$/, '') !== ORACLE_CONFIG.HOME) {
    return refused(`${ORACLE_CONFIG.HOME}/bin/oerr: line ${PERL_LINE_OF_SCRIPT}: ${home}/perl/bin/perl: No such file or directory\n`);
  }
  if (args.length !== 2) return refused(USAGE);
  const [typed, code] = args;
  if (/[^0-9]/.test(code)) return refused('Non-numeric characters in error message code\n');
  const facility = messageFacility(typed);
  if (facility === null) return refused(`oerr: Unknown facility '${typed}' (or invalid entry)\n`);
  if (!facility.hasMessageFile) {
    return refused(`oerr: Cannot access the message file ${home.replace(/\/+$/, '')}/${facility.component}/mesg/${facility.name}us.msg\nNo such file or directory\n`);
  }
  const entry = messageFileEntry(facility.name, Number(code));
  return { output: entry === null ? '' : `${entry}\n`, stderr: '', exitCode: 0 };
}
