/**
 * DBMS_SESSION — Oracle's session-level utility package.
 *
 * Implemented routines (spec from the Oracle 19c PL/SQL Packages
 * reference):
 *   SET_IDENTIFIER(client_id IN VARCHAR2)
 *   CLEAR_IDENTIFIER
 *   UNIQUE_SESSION_ID RETURN VARCHAR2
 *
 * The set/clear/get-style routines mutate or read the live
 * OracleSession; the BOOLEAN-returning routines return a literal
 * 'TRUE' / 'FALSE' string so anonymous blocks can assign them into
 * BOOLEAN PL/SQL variables.
 */

import { ResourceManagerRefusal } from '../resource/ResourceManager';
import { mayBeSwitchedTo, requireSwitchTarget } from '../resource/ConsumerGroupPrivileges';
import { assignOutput, builtinPackageRegistry, type IPackageRoutine, type PackageCallContext } from './PackageRegistry';
import { nullableArgument } from './packageArguments';
import { packageFailure, withinPackage } from './packageFailure';
import { ORACLE_ERRORS } from '../OracleConfig';

class SetIdentifier implements IPackageRoutine {
  readonly fullName = 'DBMS_SESSION.SET_IDENTIFIER';
  invoke(args: string[], ctx: PackageCallContext): string | null {
    ctx.session.setClientIdentifier(args[0] ?? null);
    return null;
  }
}

class ClearIdentifier implements IPackageRoutine {
  readonly fullName = 'DBMS_SESSION.CLEAR_IDENTIFIER';
  invoke(_args: string[], ctx: PackageCallContext): string | null {
    ctx.session.setClientIdentifier(null);
    return null;
  }
}

const SET_CONTEXT_LINE = 141;
const CLEAR_CONTEXT_LINE = 155;
const CLEAR_ALL_CONTEXT_LINE = 237;

function trustedNamespace(namespace: string | undefined, ctx: PackageCallContext, line: number): string {
  const upper = (nullableArgument(namespace) ?? '').toUpperCase();
  if (ctx.services.catalog?.applicationContexts.trusts(upper, ctx.callingUnit) !== true) {
    throw packageFailure(ORACLE_ERRORS.ORA_01031, withinPackage('DBMS_SESSION', line));
  }
  return upper;
}

function clearContext(ctx: PackageCallContext, namespace: string, clientIdentifier: string | null, attribute: string | null): void {
  if (ctx.services.catalog?.applicationContexts.isGloballyAccessed(namespace)) {
    ctx.services.globalContexts?.clear(namespace, clientIdentifier, attribute);
    return;
  }
  ctx.session.clearContext(namespace, attribute);
}

class SetContext implements IPackageRoutine {
  readonly fullName = 'DBMS_SESSION.SET_CONTEXT';
  readonly parameters = ['NAMESPACE', 'ATTRIBUTE', 'VALUE', 'USERNAME', 'CLIENT_ID'] as const;
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const namespace = trustedNamespace(args[0], ctx, SET_CONTEXT_LINE);
    const attribute = (nullableArgument(args[1]) ?? '').toUpperCase();
    const value = nullableArgument(args[2]);
    if (ctx.services.catalog?.applicationContexts.isGloballyAccessed(namespace)) {
      ctx.services.globalContexts?.set({
        namespace, attribute, value,
        username: nullableArgument(args[3])?.toUpperCase() ?? null, clientIdentifier: nullableArgument(args[4]),
      });
      return null;
    }
    ctx.session.setContext(namespace, attribute, value);
    return null;
  }
}

class ClearContext implements IPackageRoutine {
  readonly fullName = 'DBMS_SESSION.CLEAR_CONTEXT';
  readonly parameters = ['NAMESPACE', 'CLIENT_ID', 'ATTRIBUTE'] as const;
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const namespace = trustedNamespace(args[0], ctx, CLEAR_CONTEXT_LINE);
    clearContext(ctx, namespace, nullableArgument(args[1]), nullableArgument(args[2])?.toUpperCase() ?? null);
    return null;
  }
}

class ClearAllContext implements IPackageRoutine {
  readonly fullName = 'DBMS_SESSION.CLEAR_ALL_CONTEXT';
  readonly parameters = ['NAMESPACE'] as const;
  invoke(args: string[], ctx: PackageCallContext): string | null {
    clearContext(ctx, trustedNamespace(args[0], ctx, CLEAR_ALL_CONTEXT_LINE), null, null);
    return null;
  }
}

const INSTANCE_NUMBER = 1;

class UniqueSessionId implements IPackageRoutine {
  readonly fullName = 'DBMS_SESSION.UNIQUE_SESSION_ID';
  readonly returnType = 'VARCHAR2';
  invoke(_args: string[], ctx: PackageCallContext): string | null {
    return [ctx.session.sid, ctx.session.serial, INSTANCE_NUMBER].map(part => part.toString(16).padStart(4, '0').toUpperCase()).join('');
  }
}

const SWITCH_CONSUMER_GROUP_LINE = 177;

class SwitchCurrentConsumerGroup implements IPackageRoutine {
  readonly fullName = 'DBMS_SESSION.SWITCH_CURRENT_CONSUMER_GROUP';
  readonly parameters = ['NEW_CONSUMER_GROUP', 'OLD_CONSUMER_GROUP', 'INITIAL_GROUP_ON_ERROR'];
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const { resourceManager, consumerGroups, catalog } = ctx.services;
    if (!resourceManager || !consumerGroups || !catalog) return null;
    const { sid, currentUser } = ctx.session;
    const wanted = nullableArgument(args[0])?.toUpperCase() ?? null;
    const previous = consumerGroups.explicitGroupOf(sid);
    try {
      if (wanted !== null) {
        requireSwitchTarget(resourceManager, wanted);
        if (!mayBeSwitchedTo(resourceManager, catalog, currentUser, wanted)) throw new ResourceManagerRefusal('switch-privilege', [ORACLE_ERRORS.ORA_01031]);
      }
    } catch (failure) {
      if (!(failure instanceof ResourceManagerRefusal)) throw failure;
      if (nullableArgument(args[2])?.toUpperCase() === 'TRUE') consumerGroups.switchSession(sid, null);
      throw packageFailure(failure.lines[0], withinPackage('DBMS_SESSION', SWITCH_CONSUMER_GROUP_LINE));
    }
    consumerGroups.switchSession(sid, wanted);
    assignOutput(this, ctx, 'OLD_CONSUMER_GROUP', previous);
    return null;
  }
}

export class DbmsSession {
  static register(): void {
    builtinPackageRegistry.register(new SwitchCurrentConsumerGroup());
    builtinPackageRegistry.register(new SetIdentifier());
    builtinPackageRegistry.register(new ClearIdentifier());
    builtinPackageRegistry.register(new SetContext());
    builtinPackageRegistry.register(new ClearContext());
    builtinPackageRegistry.register(new ClearAllContext());
    builtinPackageRegistry.register(new UniqueSessionId());
  }
}
