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

export class StoredScripts {
  private readonly _scripts = new Map<string, StoredScript>();

  create(script: StoredScript, failureTime: string): Result<StoreOutcome, RmanError> {
    if (this._scripts.has(keyOf(script.name))) {
      return err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_03009_CREATE_SCRIPT, failureTime), RMAN_ERRORS.RMAN_20401));
    }
    this._scripts.set(keyOf(script.name), script);
    return ok('created');
  }

  replace(script: StoredScript): StoreOutcome {
    this._scripts.set(keyOf(script.name), script);
    return 'replaced';
  }

  read(name: string): Result<StoredScript, RmanError> {
    const found = this._scripts.get(keyOf(name));
    return found === undefined ? err(loadFailure(name)) : ok(found);
  }

  remove(name: string, failureLine: string): Result<void, RmanError> {
    if (this._scripts.delete(keyOf(name))) return ok(undefined);
    return err(rmanStack(
      failureLine,
      rmanMessage(RMAN_ERRORS.RMAN_06004_CATALOG_ERROR, RMAN_ERRORS.RMAN_20400),
      rmanMessage(RMAN_ERRORS.RMAN_06710_SCRIPT_NOT_FOUND, plain(name)),
    ));
  }

  list(): StoredScript[] {
    return [...this._scripts.values()].sort((a, b) => a.name.localeCompare(b.name));
  }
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
