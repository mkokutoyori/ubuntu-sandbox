import { err, ok, type Result } from '../../core/Result';
import type { RmanError } from '../../core/RmanError';
import { RMAN_ERRORS, rmanMessage, rmanStack } from '../../core/RmanMessages';
import { CatalogStore } from './CatalogStore';
import { shapeOf } from './records';

export type ScriptScope = 'local' | 'global';

export interface StoredScript {
  readonly name: string;
  readonly text: readonly string[];
  readonly comment: string;
}

export interface ResolvedScript {
  readonly script: StoredScript;
  readonly scope: ScriptScope;
}

const SCRIPT_SHAPE = shapeOf('SCR_KEY DB_KEY SCR_NAME:100 SCR_COMMENT:255');
const LINE_SHAPE = shapeOf('SCR_KEY LINENUM TEXT:1024');
const SCOPE_ORDER: readonly ScriptScope[] = ['local', 'global'];

export class CatalogScripts {
  constructor(private readonly store: CatalogStore, private readonly databaseKey: () => number | null) {}

  create(script: StoredScript, failureTime: string, scope: ScriptScope = 'local'): Result<void, RmanError> {
    if (this._find(script.name, scope) !== undefined) return err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_03009_CREATE_SCRIPT, failureTime), RMAN_ERRORS.RMAN_20401));
    const key = this.store.insertKeyed('SCR', SCRIPT_SHAPE, 'SCR_KEY', {
      DB_KEY: scope === 'global' ? null : this.databaseKey(), SCR_NAME: plain(script.name), SCR_COMMENT: script.comment === '' ? null : plain(script.comment),
    });
    script.text.forEach((text, index) => this.store.insert('SCRL', LINE_SHAPE, { SCR_KEY: key, LINENUM: index + 1, TEXT: text }));
    this.store.commit();
    return ok(undefined);
  }

  replace(script: StoredScript, scope: ScriptScope = 'local'): void {
    this._delete(script.name, scope);
    this.create(script, '', scope);
  }

  read(name: string, scope: ScriptScope | 'any' = 'any'): Result<ResolvedScript, RmanError> {
    for (const candidate of scopesOf(scope)) {
      const found = this._find(name, candidate);
      if (found === undefined) continue;
      const lines = this.store.select('SCRL', LINE_SHAPE, `WHERE SCR_KEY = ${found.key} ORDER BY LINENUM`);
      return ok({ script: { name: found.name, comment: found.comment, text: lines.map(line => String(line.TEXT ?? '')) }, scope: candidate });
    }
    return err(rmanStack(
      rmanMessage(RMAN_ERRORS.RMAN_06004_CATALOG_ERROR, RMAN_ERRORS.RMAN_20400), rmanMessage(RMAN_ERRORS.RMAN_06083_SCRIPT, plain(name)),
    ));
  }

  remove(name: string, failureLine: string, scope: ScriptScope | 'any' = 'any'): Result<ScriptScope, RmanError> {
    for (const candidate of scopesOf(scope)) if (this._delete(name, candidate)) return ok(candidate);
    return err(rmanStack(failureLine, rmanMessage(RMAN_ERRORS.RMAN_06004_CATALOG_ERROR, RMAN_ERRORS.RMAN_20400), rmanMessage(RMAN_ERRORS.RMAN_06710_SCRIPT_NOT_FOUND, plain(name))));
  }

  list(scope: ScriptScope = 'local'): ReadonlyArray<{ readonly name: string; readonly comment: string }> {
    return this._all(scope).sort((a, b) => a.name.localeCompare(b.name));
  }

  private _all(scope: ScriptScope): Array<{ readonly key: number; readonly name: string; readonly comment: string }> {
    const database = this.databaseKey();
    if (scope === 'local' && database === null) return [];
    return this.store.select('SCR', SCRIPT_SHAPE, scope === 'global' ? 'WHERE DB_KEY IS NULL' : `WHERE DB_KEY = ${database}`)
      .map(row => ({ key: Number(row.SCR_KEY), name: String(row.SCR_NAME), comment: String(row.SCR_COMMENT ?? '') }));
  }

  private _find(name: string, scope: ScriptScope): { readonly key: number; readonly name: string; readonly comment: string } | undefined {
    return this._all(scope).find(script => script.name.toLowerCase() === plain(name).toLowerCase());
  }

  private _delete(name: string, scope: ScriptScope): boolean {
    const found = this._find(name, scope);
    if (found === undefined) return false;
    this.store.remove('SCR', SCRIPT_SHAPE, { SCR_KEY: found.key });
    this.store.commit();
    return true;
  }
}

function scopesOf(scope: ScriptScope | 'any'): readonly ScriptScope[] {
  return scope === 'any' ? SCOPE_ORDER : [scope];
}

function plain(name: string): string {
  return name.replace(/^'|'$/g, '');
}
