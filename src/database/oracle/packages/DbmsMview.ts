import { builtinPackageRegistry, type IPackageRoutine, type PackageCallContext } from './PackageRegistry';
import { packageFailure, withinPackage } from './packageFailure';
import { OracleError } from '../../engine/types/DatabaseError';
import { ORACLE_ERRORS } from '../OracleConfig';

type RefreshMethod = 'COMPLETE' | 'FORCE' | 'FAST' | null;

const METHODS: Readonly<Record<string, RefreshMethod>> = { C: 'COMPLETE', A: 'COMPLETE', F: 'FAST', '?': 'FORCE' };

const REFRESH_FRAMES = [3012, 2424, 88, 253, 2405, 2968, 3255, 3287].map(line => withinPackage('DBMS_SNAPSHOT_KKXRCA', line)).concat(withinPackage('DBMS_SNAPSHOT', 16));

const DEFAULT_PURGED_VIEWS = 1;

const unquoted = (argument: string | undefined): string => (argument ?? '').trim().replace(/^'|'$/g, '');

function resolved(name: string, ctx: PackageCallContext): { owner: string; name: string } {
  const [first, second] = name.split('.');
  return second === undefined ? { owner: ctx.session.currentSchema, name: first } : { owner: first, name: second };
}

function methodAt(methods: string, position: number): RefreshMethod {
  const letter = methods[position]?.toUpperCase();
  if (letter === undefined) return null;
  if (!(letter in METHODS)) throw packageFailure(ORACLE_ERRORS.ORA_01760);
  return METHODS[letter];
}

class MviewRefresh implements IPackageRoutine {
  readonly fullName = 'DBMS_MVIEW.REFRESH';
  readonly parameters = ['LIST', 'METHOD'];

  invoke(args: string[], ctx: PackageCallContext): string | null {
    const { materializedViews, commit } = ctx.services;
    if (materializedViews === undefined) return null;
    const methods = unquoted(args[1]);
    const views = unquoted(args[0]).replace(/["\s]/g, '').split(',').filter(name => name !== '');
    commit?.();
    views.forEach((view, position) => {
      const { owner, name } = resolved(view, ctx);
      try {
        materializedViews.refresh(owner, name, methodAt(methods, position));
      } catch (failure) {
        if (!(failure instanceof OracleError) || failure.message.includes('\nORA-06512')) throw failure;
        throw packageFailure(failure.message, ...REFRESH_FRAMES);
      }
    });
    commit?.();
    return null;
  }
}

class MviewPurgeLog implements IPackageRoutine {
  readonly fullName = 'DBMS_MVIEW.PURGE_LOG';
  readonly parameters = ['MASTER', 'NUM', 'FLAG'];

  invoke(args: string[], ctx: PackageCallContext): string | null {
    const { materializedViews, commit } = ctx.services;
    const { owner, name } = resolved(unquoted(args[0]).replace(/["\s]/g, ''), ctx);
    commit?.();
    materializedViews?.purgeLog(owner, name, Number(unquoted(args[1]) || DEFAULT_PURGED_VIEWS), unquoted(args[2]).toUpperCase() === 'DELETE');
    commit?.();
    return null;
  }
}

export class DbmsMview {
  static register(): void {
    builtinPackageRegistry.register(new MviewRefresh());
    builtinPackageRegistry.register(new MviewPurgeLog());
  }
}
