import { err, ok, type Result } from '../core/Result';
import { formatFailureTime, formatOracleDate, rmanWall } from '../core/pureUtils';
import { RMAN_ERRORS, rmanFailure, rmanMessage, rmanStack } from '../core/RmanMessages';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import type { DuplicationRequest } from '../job/Duplication';
import { JobBuilder } from '../job/JobBuilder';
import { parseUntilClause, type UntilBound } from './untilClause';

interface DuplicateClauses {
  fromActive: boolean;
  doRecover: boolean;
  noFilenameCheck: boolean;
  noOpen: boolean;
  fileNameConvert: string[];
  until: string;
}

const CLAUSES: ReadonlyArray<readonly [RegExp, (clauses: DuplicateClauses, match: RegExpExecArray) => void]> = [
  [/^FROM\s+ACTIVE\s+DATABASE(?:\s+USING\s+BACKUPSET)?\b/i, (clauses) => { clauses.fromActive = true; }],
  [/^DORECOVER\b/i, (clauses) => { clauses.doRecover = true; }],
  [/^NOFILENAMECHECK\b/i, (clauses) => { clauses.noFilenameCheck = true; }],
  [/^NOOPEN\b/i, (clauses) => { clauses.noOpen = true; }],
  [/^DB_FILE_NAME_CONVERT\s*=?\s*\(?\s*((?:'[^']*'|"[^"]*")(?:\s*,\s*(?:'[^']*'|"[^"]*"))*)\s*\)?/i,
    (clauses, match) => { clauses.fileNameConvert = [...match[1].matchAll(/'([^']*)'|"([^"]*)"/g)].map((part) => part[1] ?? part[2]); }],
  [/^UNTIL\s+(?:TIME\s*=?\s*(?:'[^']*'|"[^"]*")|SCN\s*=?\s*\d+|SEQUENCE\s*=?\s*\d+(?:\s+THREAD\s*=?\s*\d+)?|(?:TO\s+)?RESTORE\s+POINT\s+\S+)/i,
    (clauses, match) => { clauses.until = match[0]; }],
];

function parseClauses(text: string): DuplicateClauses | string {
  const clauses: DuplicateClauses = { fromActive: false, doRecover: false, noFilenameCheck: false, noOpen: false, fileNameConvert: [], until: '' };
  let rest = text.trim();
  while (rest !== '') {
    const found = CLAUSES.map(([pattern, apply]) => ({ match: pattern.exec(rest), apply })).find(({ match }) => match !== null);
    if (found?.match == null) return rest;
    found.apply(clauses, found.match);
    rest = rest.slice(found.match[0].length).trim();
  }
  return clauses;
}

export class DuplicateCommand implements IRmanCommand<void> {
  readonly name = 'DUPLICATE';

  constructor(private readonly variant: 'CLONE' | 'STANDBY' = 'CLONE') {}

  execute(args: string[], cmdCtx: RmanCommandContext): Result<void, RmanError> {
    if (cmdCtx.auxiliaryConnected !== true || !cmdCtx.auxiliary) {
      return err({
        ...rmanStack(rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'Duplicate Db', formatFailureTime(rmanWall(cmdCtx.ctx))), RMAN_ERRORS.RMAN_05501, RMAN_ERRORS.RMAN_06174),
        preamble: [`Starting Duplicate Db at ${formatOracleDate(rmanWall(cmdCtx.ctx))}`],
      });
    }
    const standby = this.variant === 'STANDBY';
    const clauses = parseClauses((standby ? args[0] : args[1]) ?? '');
    if (typeof clauses === 'string') return err(rmanFailure(RMAN_ERRORS.RMAN_01009_UNKNOWN_COMMAND, clauses.split(/\s+/)[0].toLowerCase()));
    if (clauses.fileNameConvert.length % 2 === 1) return err(rmanFailure(RMAN_ERRORS.RMAN_06588, clauses.fileNameConvert.length));
    const until = this.untilBound(clauses.until, cmdCtx);
    if (until.ok === false) return until;
    const { until: _until, ...options } = clauses;
    const newNames = [...(cmdCtx.config?.snapshot().auxnames ?? new Map<number, string>()), ...(cmdCtx.setNewname ?? new Map<number, string>())];
    const request: Omit<DuplicationRequest, 'newNames' | 'untilScn'> = {
      ...options, standby, ...(standby ? {} : { databaseName: (args[0] ?? '').trim().replace(/^['"]|['"]$/g, '') }),
    };
    cmdCtx.engine.setAuxiliaryContext?.(cmdCtx.auxiliary);
    return cmdCtx.engine.run(JobBuilder.duplicateDatabase(request, newNames, until.value));
  }

  private untilBound(clause: string, { ctx, setUntil }: RmanCommandContext): Result<UntilBound, RmanError> {
    if (clause === '') return ok({ ...(setUntil ?? {}) });
    const parsed = parseUntilClause(clause.replace(/\s*=\s*/, ' ').replace(/^UNTIL\s+TO\s+/i, 'UNTIL '), ctx);
    return parsed.ok ? ok(parsed.value ?? {}) : parsed;
  }
}
