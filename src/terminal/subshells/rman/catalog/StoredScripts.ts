import { err, ok, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import { RMAN_ERRORS, rmanMessage, rmanStack } from '../core/RmanMessages';

export type StoreOutcome = 'created' | 'replaced';

export interface StoredScript {
  readonly name: string;
  readonly lines: readonly string[];
  readonly comment: string;
  readonly inlineText: string | null;
}

export type ScriptScope = 'local' | 'global';

export interface ResolvedScript {
  readonly script: StoredScript;
  readonly scope: ScriptScope;
}

const SCOPE_ORDER: readonly ScriptScope[] = ['local', 'global'];

export class StoredScripts {
  private readonly _scripts: Readonly<Record<ScriptScope, Map<string, StoredScript>>> = { local: new Map(), global: new Map() };

  create(script: StoredScript, failureTime: string, scope: ScriptScope = 'local'): Result<StoreOutcome, RmanError> {
    const scripts = this._scripts[scope];
    if (scripts.has(keyOf(script.name))) {
      return err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_03009_CREATE_SCRIPT, failureTime), RMAN_ERRORS.RMAN_20401));
    }
    scripts.set(keyOf(script.name), script);
    return ok('created');
  }

  replace(script: StoredScript, scope: ScriptScope = 'local'): StoreOutcome {
    this._scripts[scope].set(keyOf(script.name), script);
    return 'replaced';
  }

  read(name: string, scope: ScriptScope | 'any' = 'any'): Result<ResolvedScript, RmanError> {
    for (const candidate of scopesOf(scope)) {
      const found = this._scripts[candidate].get(keyOf(name));
      if (found !== undefined) return ok({ script: found, scope: candidate });
    }
    return err(loadFailure(name));
  }

  remove(name: string, failureLine: string, scope: ScriptScope | 'any' = 'any'): Result<ScriptScope, RmanError> {
    for (const candidate of scopesOf(scope)) {
      if (this._scripts[candidate].delete(keyOf(name))) return ok(candidate);
    }
    return err(rmanStack(
      failureLine,
      rmanMessage(RMAN_ERRORS.RMAN_06004_CATALOG_ERROR, RMAN_ERRORS.RMAN_20400),
      rmanMessage(RMAN_ERRORS.RMAN_06710_SCRIPT_NOT_FOUND, plain(name)),
    ));
  }

  save(): SavedScripts | undefined {
    const saved = { local: this.list('local'), global: this.list('global') };
    return saved.local.length + saved.global.length === 0 ? undefined : saved;
  }

  load(saved: SavedScripts): void {
    for (const scope of SCOPE_ORDER) for (const script of saved[scope]) this.replace(script, scope);
  }

  list(scope: ScriptScope = 'local'): StoredScript[] {
    return [...this._scripts[scope].values()].sort((a, b) => a.name.localeCompare(b.name));
  }
}

export interface SavedScripts {
  readonly local: readonly StoredScript[];
  readonly global: readonly StoredScript[];
}

function scopesOf(scope: ScriptScope | 'any'): readonly ScriptScope[] {
  return scope === 'any' ? SCOPE_ORDER : [scope];
}

function keyOf(name: string): string {
  return plain(name).toLowerCase();
}

function plain(name: string): string {
  return name.replace(/^'|'$/g, '');
}

function loadFailure(name: string): RmanError {
  return rmanStack(
    rmanMessage(RMAN_ERRORS.RMAN_06004_CATALOG_ERROR, RMAN_ERRORS.RMAN_20400),
    rmanMessage(RMAN_ERRORS.RMAN_06083_SCRIPT, plain(name)),
  );
}
