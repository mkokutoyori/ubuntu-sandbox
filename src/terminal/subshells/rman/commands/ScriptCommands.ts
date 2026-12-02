/**
 * Stored scripts.
 *
 *   CREATE SCRIPT <name> { ... }
 *   REPLACE SCRIPT <name> { ... }
 *   DELETE SCRIPT <name>
 *   PRINT SCRIPT <name>
 *   EXECUTE SCRIPT <name>          (also EXECUTE SCRIPT '<name>')
 *   LIST SCRIPT NAMES
 *   the GLOBAL forms of each, and LIST GLOBAL|ALL SCRIPT NAMES
 *
 * The bodies live in the device's catalog (StoredScripts) and EXECUTE runs
 * them through the session's block runner, exactly as a RUN block.
 */

import { err, ok, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import { RMAN_ERRORS, rmanBareMessage, rmanFailure, rmanMessage, rmanStack } from '../core/RmanMessages';
import { formatFailureTime, rmanWall } from '../core/pureUtils';
import type { ScriptScope, StoredScript } from '../catalog/StoredScripts';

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

function scopeWord(scope: ScriptScope): string {
  return scope === 'global' ? 'global script' : 'script';
}

export class CreateScriptCommand implements IRmanCommand<string[]> {
  readonly name: string;
  constructor(private readonly scope: ScriptScope = 'local') {
    this.name = `CREATE ${scopeWord(scope).toUpperCase()}`;
  }
  execute(args: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    if (cmdCtx.scripts === undefined || !cmdCtx.recoveryCatalog) return unavailableWithFailure('create', cmdCtx);
    const created = cmdCtx.scripts.create(scriptOf(args), formatFailureTime(rmanWall(cmdCtx.ctx)), this.scope);
    if (!created.ok) return created as Result<never, RmanError>;
    return ok([`created ${scopeWord(this.scope)} ${args[0]}`]);
  }
}

export class ReplaceScriptCommand implements IRmanCommand<string[]> {
  readonly name: string;
  constructor(private readonly scope: ScriptScope = 'local') {
    this.name = `REPLACE ${scopeWord(scope).toUpperCase()}`;
  }
  execute(args: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    if (cmdCtx.scripts === undefined || !cmdCtx.recoveryCatalog) return unavailableWithFailure('replace', cmdCtx);
    const outcome = cmdCtx.scripts.replace(scriptOf(args), this.scope);
    return ok([`${outcome} ${scopeWord(this.scope)} ${args[0]}`]);
  }
}

export class DeleteScriptCommand implements IRmanCommand<string[]> {
  readonly name: string;
  constructor(private readonly scope: ScriptScope | 'any' = 'any') {
    this.name = this.scope === 'global' ? 'DELETE GLOBAL SCRIPT' : 'DELETE SCRIPT';
  }
  execute(args: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    if (cmdCtx.scripts === undefined || !cmdCtx.recoveryCatalog) return unavailableWithFailure('delete', cmdCtx);
    const removed = cmdCtx.scripts.remove(args[0], failureLine('delete', cmdCtx), this.scope === 'any' ? 'any' : this.scope);
    if (!removed.ok) return removed as Result<never, RmanError>;
    return ok([`deleted ${scopeWord(removed.value)}: ${args[0]}`]);
  }
}

export class PrintScriptCommand implements IRmanCommand<string[]> {
  readonly name: string;
  constructor(private readonly scope: ScriptScope | 'any' = 'any') {
    this.name = this.scope === 'global' ? 'PRINT GLOBAL SCRIPT' : 'PRINT SCRIPT';
  }
  execute(args: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    if (cmdCtx.scripts === undefined || !cmdCtx.recoveryCatalog) return unavailable();
    const found = cmdCtx.scripts.read(args[0], this.scope);
    if (!found.ok) return found as Result<never, RmanError>;
    const { script, scope } = found.value;
    const text = script.inlineText !== null
      ? [script.inlineText]
      : ['{', ...script.lines.map(statement => `  ${statement};`), '}'];
    return ok([`printing stored ${scope === 'global' ? 'global ' : ''}script: ${args[0]}`, ...text, '']);
  }
}

export class ExecuteScriptCommand implements IRmanCommand<string[]> {
  readonly name: string;
  constructor(private readonly scope: ScriptScope | 'any' = 'any') {
    this.name = this.scope === 'global' ? 'EXECUTE GLOBAL SCRIPT' : 'EXECUTE SCRIPT';
  }
  execute(args: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    if (cmdCtx.scripts === undefined || !cmdCtx.recoveryCatalog || cmdCtx.runBlock === undefined) return unavailable();
    const name = args[0].replace(/^'|'$/g, '');
    const found = cmdCtx.scripts.read(name, this.scope);
    if (!found.ok) return found as Result<never, RmanError>;
    const ran = cmdCtx.runBlock([...found.value.script.lines], name);
    if (!ran.ok) return ran;
    return ok([`executing ${found.value.scope === 'global' ? 'global ' : ''}script: ${name}`, '', ...ran.value]);
  }
}

const SCRIPT_RULE = '-----------------------------------------------------------------------';

function scriptTable(scripts: readonly StoredScript[]): string[] {
  const rows = scripts.flatMap(script => [`       ${script.name}`, ...(script.comment ? [`       ${script.comment}`] : []), '']);
  return ['       Script Name', '       Description', `       ${SCRIPT_RULE}`, ...rows];
}

export type ScriptListing = 'target' | 'global' | 'all';

export class ListScriptNamesCommand implements IRmanCommand<string[]> {
  readonly name: string;
  constructor(private readonly listing: ScriptListing = 'target') {
    this.name = this.listing === 'target' ? 'LIST SCRIPT NAMES' : `LIST ${this.listing.toUpperCase()} SCRIPT NAMES`;
  }
  execute(_args: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    if (cmdCtx.scripts === undefined || !cmdCtx.recoveryCatalog) return unavailable();
    const local = this.listing === 'global' ? [] : cmdCtx.scripts.list('local');
    const global = cmdCtx.scripts.list('global');
    const header = ['', 'List of Stored Scripts in Recovery Catalog', ''];
    if (local.length === 0 && global.length === 0) return ok([...header, ...rmanBareMessage(RMAN_ERRORS.RMAN_06709).split('\n'), '']);
    const targetSection = local.length === 0 ? [] : ['', `    Scripts of Target Database ${cmdCtx.ctx?.dbName ?? ''}`, '', ...scriptTable(local)];
    const globalSection = global.length === 0 ? [] : ['', '    Global Scripts', '', '', ...scriptTable(global)];
    return ok([...header, ...(this.listing === 'all' ? [...globalSection, ...targetSection] : [...targetSection, ...globalSection])]);
  }
}
