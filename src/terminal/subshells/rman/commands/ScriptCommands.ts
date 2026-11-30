/**
 * Stored scripts.
 *
 *   CREATE SCRIPT <name> { ... }
 *   REPLACE SCRIPT <name> { ... }
 *   DELETE SCRIPT <name>
 *   PRINT SCRIPT <name>
 *   EXECUTE SCRIPT <name>          (also EXECUTE SCRIPT '<name>')
 *   LIST SCRIPT NAMES
 *
 * The bodies live in the device's catalog (StoredScripts) and EXECUTE runs
 * them through the session's block runner, exactly as a RUN block.
 */

import { err, ok, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import { RMAN_ERRORS, rmanBareMessage, rmanFailure, rmanMessage, rmanStack } from '../core/RmanMessages';
import { formatFailureTime, rmanWall } from '../core/pureUtils';
import type { StoredScript } from '../catalog/StoredScripts';

function unavailable(): Result<string[], RmanError> {
  return err(rmanFailure(RMAN_ERRORS.RMAN_06002));
}

function failureLine(verb: string, cmdCtx: RmanCommandContext): string {
  return rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, `${verb} script`, formatFailureTime(rmanWall(cmdCtx.ctx)));
}

function unavailableWithFailure(verb: string, cmdCtx: RmanCommandContext): Result<string[], RmanError> {
  return err(rmanStack(failureLine(verb, cmdCtx), RMAN_ERRORS.RMAN_06002));
}

function statementsOf(body: string): string[] {
  return body.split(';').map(statement => statement.trim()).filter(Boolean);
}

function scriptOf(args: string[]): StoredScript {
  const body = args[args.length - 1] ?? '';
  const block = body.includes('\n');
  return {
    name: args[0],
    lines: statementsOf(body),
    comment: args.length > 2 ? args[1] : '',
    inlineText: block ? null : `{ ${body.trim()} }`,
  };
}

export class CreateScriptCommand implements IRmanCommand<string[]> {
  readonly name = 'CREATE SCRIPT';
  execute(args: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    if (cmdCtx.scripts === undefined || !cmdCtx.recoveryCatalog) return unavailableWithFailure('create', cmdCtx);
    const created = cmdCtx.scripts.create(scriptOf(args), formatFailureTime(rmanWall(cmdCtx.ctx)));
    if (!created.ok) return created as Result<never, RmanError>;
    return ok([`created script ${args[0]}`]);
  }
}

export class ReplaceScriptCommand implements IRmanCommand<string[]> {
  readonly name = 'REPLACE SCRIPT';
  execute(args: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    if (cmdCtx.scripts === undefined || !cmdCtx.recoveryCatalog) return unavailableWithFailure('replace', cmdCtx);
    const outcome = cmdCtx.scripts.replace(scriptOf(args));
    return ok([`${outcome} script ${args[0]}`]);
  }
}

export class DeleteScriptCommand implements IRmanCommand<string[]> {
  readonly name = 'DELETE SCRIPT';
  execute(args: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    if (cmdCtx.scripts === undefined || !cmdCtx.recoveryCatalog) return unavailableWithFailure('delete', cmdCtx);
    const removed = cmdCtx.scripts.remove(args[0], failureLine('delete', cmdCtx));
    if (!removed.ok) return removed as Result<never, RmanError>;
    return ok([`deleted script: ${args[0]}`]);
  }
}

export class PrintScriptCommand implements IRmanCommand<string[]> {
  readonly name = 'PRINT SCRIPT';
  execute(args: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    if (cmdCtx.scripts === undefined || !cmdCtx.recoveryCatalog) return unavailable();
    const script = cmdCtx.scripts.read(args[0]);
    if (!script.ok) return script as Result<never, RmanError>;
    const text = script.value.inlineText !== null
      ? [script.value.inlineText]
      : ['{', ...script.value.lines.map(statement => `  ${statement};`), '}'];
    return ok([`printing stored script: ${args[0]}`, ...text, '']);
  }
}

export class ExecuteScriptCommand implements IRmanCommand<string[]> {
  readonly name = 'EXECUTE SCRIPT';
  execute(args: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    if (cmdCtx.scripts === undefined || !cmdCtx.recoveryCatalog || cmdCtx.runBlock === undefined) return unavailable();
    const name = args[0].replace(/^'|'$/g, '');
    const script = cmdCtx.scripts.read(name);
    if (!script.ok) return script as Result<never, RmanError>;
    const ran = cmdCtx.runBlock([...script.value.lines]);
    if (!ran.ok) return ran;
    return ok([`executing script: ${name}`, '', ...ran.value]);
  }
}

const SCRIPT_RULE = '-----------------------------------------------------------------------';

export class ListScriptNamesCommand implements IRmanCommand<string[]> {
  readonly name = 'LIST SCRIPT NAMES';
  execute(_args: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    if (cmdCtx.scripts === undefined || !cmdCtx.recoveryCatalog) return unavailable();
    const scripts = cmdCtx.scripts.list();
    const header = ['', 'List of Stored Scripts in Recovery Catalog', ''];
    if (scripts.length === 0) return ok([...header, ...rmanBareMessage(RMAN_ERRORS.RMAN_06709).split('\n'), '']);
    const rows = scripts.flatMap(script => [`       ${script.name}`, ...(script.comment ? [`       ${script.comment}`] : []), '']);
    return ok([...header, '', `    Scripts of Target Database ${cmdCtx.ctx?.dbName ?? ''}`, '', '       Script Name', '       Description', `       ${SCRIPT_RULE}`, ...rows]);
  }
}
