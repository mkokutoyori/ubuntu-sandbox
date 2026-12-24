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
 * The bodies live in the recovery catalog (SCR, SCRL) and EXECUTE runs
 * them through the session's block runner, exactly as a RUN block.
 */

import { err, ok, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import { RMAN_ERRORS, rmanBareMessage, rmanFailure, rmanMessage, rmanStack, rmanStackAfter } from '../core/RmanMessages';
import { formatFailureTime, rmanWall } from '../core/pureUtils';
import { errorLines } from './RecoveryCatalogCommands';
import type { ScriptScope, StoredScript } from '../catalog/recovery/CatalogScripts';
import type { RecoveryCatalog } from '../catalog/recovery/RecoveryCatalog';

function failureLine(verb: string, cmdCtx: RmanCommandContext): string {
  return rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, `${verb} script`, formatFailureTime(rmanWall(cmdCtx.ctx)));
}

function catalogOf(cmdCtx: RmanCommandContext, verb?: string): Result<RecoveryCatalog, RmanError> {
  const catalog = cmdCtx.recoveryCatalog;
  if (!catalog) return err(verb === undefined ? rmanFailure(RMAN_ERRORS.RMAN_06002) : rmanStack(failureLine(verb, cmdCtx), RMAN_ERRORS.RMAN_06002));
  if (cmdCtx.targetConnected === false && cmdCtx.setDbid?.value === undefined) return err(rmanFailure(RMAN_ERRORS.RMAN_06171_TARGET));
  const located = catalog.locate();
  return located.ok === false ? err(verb === undefined ? located.error : rmanStack(failureLine(verb, cmdCtx), ...errorLines(located.error))) : ok(catalog);
}

const FILE_NOT_OPENED = -2;

function fileNameParts(path: string): { readonly stem: string; readonly extension: string } {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  return dot < 0 ? { stem: name, extension: '' } : { stem: name.slice(0, dot), extension: name.slice(dot + 1) };
}

function givenScript(args: string[], fromFile: boolean, verb: string, cmdCtx: RmanCommandContext): Result<{ readonly script: StoredScript; readonly lines: readonly string[] }, RmanError> {
  if (!fromFile) return ok({ script: scriptOf(args), lines: [] });
  const path = args[args.length - 1];
  const loading = `script commands will be loaded from file ${path}`;
  const content = cmdCtx.ctx.vfs.readFile(path);
  if (content.ok === false) {
    const { stem, extension } = fileNameParts(path);
    return err(rmanStackAfter([loading], failureLine(verb, cmdCtx), rmanMessage(RMAN_ERRORS.RMAN_06703, path, FILE_NOT_OPENED), `LFI-00108: Open expect the file [${stem}][${extension}] to exist.`));
  }
  const text = new TextDecoder().decode(content.value).replace(/\n$/, '').split('\n');
  return ok({ script: { name: args[0], text, comment: args.length > 2 ? args[1] : '' }, lines: [loading] });
}

function scriptOf(args: string[]): StoredScript {
  const body = args[args.length - 1] ?? '';
  return { name: args[0], text: `{${body}}`.split('\n'), comment: args.length > 2 ? args[1] : '' };
}

export function scriptStatements(script: StoredScript): string[] {
  const text = script.text.map(withoutRemark).join('\n').trim();
  const body = text.startsWith('{') ? text.slice(1, text.lastIndexOf('}')) : text;
  return body.split(';').map(statement => statement.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

function withoutRemark(line: string): string {
  return line.replace(/^((?:[^#'"]|'[^']*'|"[^"]*")*)#.*$/, '$1');
}

function scopeWord(scope: ScriptScope): string {
  return scope === 'global' ? 'global script' : 'script';
}

export class CreateScriptCommand implements IRmanCommand<string[]> {
  readonly name: string;
  constructor(private readonly scope: ScriptScope = 'local', private readonly fromFile = false) {
    this.name = `CREATE ${scopeWord(scope).toUpperCase()}`;
  }
  execute(args: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    const catalog = catalogOf(cmdCtx, 'create');
    if (catalog.ok === false) return catalog;
    const given = givenScript(args, this.fromFile, 'create', cmdCtx);
    if (given.ok === false) return given;
    const created = catalog.value.scripts.create(given.value.script, formatFailureTime(rmanWall(cmdCtx.ctx)), this.scope);
    if (!created.ok) return created as Result<never, RmanError>;
    return ok([...given.value.lines, `created ${scopeWord(this.scope)} ${args[0]}`]);
  }
}

export class ReplaceScriptCommand implements IRmanCommand<string[]> {
  readonly name: string;
  constructor(private readonly scope: ScriptScope = 'local', private readonly fromFile = false) {
    this.name = `REPLACE ${scopeWord(scope).toUpperCase()}`;
  }
  execute(args: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    const catalog = catalogOf(cmdCtx, 'replace');
    if (catalog.ok === false) return catalog;
    const given = givenScript(args, this.fromFile, 'replace', cmdCtx);
    if (given.ok === false) return given;
    catalog.value.scripts.replace(given.value.script, this.scope);
    return ok([...given.value.lines, `replaced ${scopeWord(this.scope)} ${args[0]}`]);
  }
}

export class DeleteScriptCommand implements IRmanCommand<string[]> {
  readonly name: string;
  constructor(private readonly scope: ScriptScope | 'any' = 'any') {
    this.name = this.scope === 'global' ? 'DELETE GLOBAL SCRIPT' : 'DELETE SCRIPT';
  }
  execute(args: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    const catalog = catalogOf(cmdCtx, 'delete');
    if (catalog.ok === false) return catalog;
    const removed = catalog.value.scripts.remove(args[0], failureLine('delete', cmdCtx), this.scope === 'any' ? 'any' : this.scope);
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
    const catalog = catalogOf(cmdCtx);
    if (catalog.ok === false) return catalog;
    const found = catalog.value.scripts.read(args[0], this.scope);
    if (!found.ok) return found as Result<never, RmanError>;
    const { script, scope } = found.value;
    if (args[1] !== undefined) {
      const written = cmdCtx.ctx.vfs.writeFile(args[1], new TextEncoder().encode(`${script.text.join('\n')}\n`));
      return written.ok === false ? err(written.error) : ok([`${scopeWord(scope)} ${script.name} written to file ${args[1]}`]);
    }
    return ok([`printing stored ${scope === 'global' ? 'global ' : ''}script: ${args[0]}`, ...script.text, '']);
  }
}

export class ExecuteScriptCommand implements IRmanCommand<string[]> {
  readonly name: string;
  constructor(private readonly scope: ScriptScope | 'any' = 'any') {
    this.name = this.scope === 'global' ? 'EXECUTE GLOBAL SCRIPT' : 'EXECUTE SCRIPT';
  }
  execute(args: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    const catalog = catalogOf(cmdCtx);
    if (catalog.ok === false) return catalog;
    const name = args[0].replace(/^'|'$/g, '');
    const found = catalog.value.scripts.read(name, this.scope);
    if (!found.ok) return found as Result<never, RmanError>;
    const ran = cmdCtx.runBlock?.(scriptStatements(found.value.script), name) ?? ok([]);
    if (!ran.ok) return ran;
    return ok([`executing ${found.value.scope === 'global' ? 'global ' : ''}script: ${name}`, '', ...ran.value]);
  }
}

const SCRIPT_RULE = '-----------------------------------------------------------------------';

function scriptTable(scripts: readonly Pick<StoredScript, 'name' | 'comment'>[]): string[] {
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
    const catalog = catalogOf(cmdCtx);
    if (catalog.ok === false) return catalog;
    const local = this.listing === 'global' ? [] : catalog.value.scripts.list('local');
    const global = catalog.value.scripts.list('global');
    const title = 'List of Stored Scripts in Recovery Catalog';
    if (local.length === 0 && global.length === 0) return ok([title, ...rmanBareMessage(RMAN_ERRORS.RMAN_06709).split('\n'), '']);
    const targetSection = local.length === 0 ? [] : ['', `    Scripts of Target Database ${catalog.value.locatedName()}`, '', ...scriptTable(local)];
    const globalSection = global.length === 0 ? [] : ['', '    Global Scripts', '', '', ...scriptTable(global)];
    return ok([title, '', ...(this.listing === 'all' ? [...globalSection, ...targetSection] : [...targetSection, ...globalSection])]);
  }
}
