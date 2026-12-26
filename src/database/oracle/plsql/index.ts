import { parseCompoundTrigger, parsePlsql } from './PlsqlParser';
import type { TimingPoint } from '../triggers/CompoundTrigger';
import { PlsqlInterpreter } from './PlsqlInterpreter';
import { missingTerminator } from './ExpectedSymbols';
import { PlsqlException } from './PlsqlException';
import { PlsqlLexParseError } from './PlsqlLexer';
import type { PlsqlCompilationError } from './unitSource';
import type { Block } from './PlsqlAst';
import { GotoSignal, type PlsqlHost, type Scalar } from './PlsqlValue';

export { PlsqlLexParseError } from './PlsqlLexer';
export { parsePlsql } from './PlsqlParser';
export { PlsqlInterpreter } from './PlsqlInterpreter';
export type { PlsqlHost, StoredUnitLike, Scalar } from './PlsqlValue';
export { compilePackageSection, declarationNames } from './PackageUnit';
export type { PackageSection, PackageRuntimeHandle, PackageSessionState } from './PackageUnit';

export interface PlsqlRunOutcome {
  ok: boolean;
  parseError: boolean;
  /** Compiler diagnostic when parseError is true (PLS-00103 style). */
  parseErrorMessage?: string;
  parseErrorLine?: number;
  parseErrorColumn?: number;
  error: PlsqlException | null;
  compilation?: readonly PlsqlCompilationError[];
}

export interface PlsqlVariableRun {
  readonly outcome: PlsqlRunOutcome;
  readonly variables: Map<string, Scalar>;
}

export function runBlockWithVariables(source: string, host: PlsqlHost, preset: ReadonlyMap<string, Scalar>, assignmentRefusals?: ReadonlyMap<string, string>): PlsqlVariableRun {
  const unchanged = new Map(preset);
  let block;
  try {
    block = parsePlsql(source);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { outcome: { ok: false, parseError: true, parseErrorMessage: msg, error: null }, variables: unchanged };
  }
  const interp = new PlsqlInterpreter(host);
  return variablesAfter(unchanged, () => interp.runWithVariables(block, preset, assignmentRefusals));
}

function variablesAfter(unchanged: Map<string, Scalar>, run: () => Map<string, Scalar>): PlsqlVariableRun {
  try {
    return { outcome: { ok: true, parseError: false, error: null }, variables: run() };
  } catch (e) {
    const failure = e instanceof PlsqlException ? e : new PlsqlException('USER_DEFINED', 6512, e instanceof Error ? e.message : String(e), false);
    return { outcome: { ok: false, parseError: false, error: failure }, variables: unchanged };
  }
}

export type CompoundTriggerRun = (point: TimingPoint, preset: ReadonlyMap<string, Scalar>, assignmentRefusals: ReadonlyMap<string, string>) => PlsqlVariableRun;

export function openCompoundTrigger(source: string, host: PlsqlHost): CompoundTriggerRun {
  const compound = parseCompoundTrigger(source);
  const interp = new PlsqlInterpreter(host);
  const shared = interp.openUnit(compound.declarations);
  return (point, preset, assignmentRefusals) => {
    const section = compound.sections.find(candidate => candidate.point === point);
    const unchanged = new Map(preset);
    if (section === undefined) return { outcome: { ok: true, parseError: false, error: null }, variables: unchanged };
    return variablesAfter(unchanged, () => interp.runWithin(shared, section.block, preset, assignmentRefusals));
  };
}

export function runAnonymousBlock(source: string, host: PlsqlHost): PlsqlRunOutcome {
  const steps = runAnonymousBlockSteps(source, host);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

export function compileAnonymousBlock(source: string, host: PlsqlHost, bindNames: ReadonlySet<string> = new Set()): { readonly block: Block } | { readonly failure: PlsqlRunOutcome } {
  let block: Block;
  try {
    block = parsePlsql(source);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const position = e instanceof PlsqlLexParseError && e.column > 0 ? { parseErrorLine: e.line, parseErrorColumn: e.column } : {};
    return { failure: { ok: false, parseError: true, parseErrorMessage: msg, ...position, error: null } };
  }
  const compilation = host.compilationErrors?.(block, source, bindNames) ?? [];
  if (compilation.length > 0) return { failure: { ok: false, parseError: false, error: null, compilation } };
  return { block };
}

export function unterminatedBlock(source: string): PlsqlRunOutcome | null {
  const missing = missingTerminator(source);
  if (missing === null) return null;
  try { parsePlsql(source); } catch { return null; }
  return { ok: false, parseError: true, error: null, parseErrorMessage: missing.message, parseErrorLine: missing.line, parseErrorColumn: missing.column };
}

export function compileDynamicBlock(source: string, host: PlsqlHost, bindNames: ReadonlySet<string>): ReturnType<typeof compileAnonymousBlock> {
  const compiled = compileAnonymousBlock(source, host, bindNames);
  const unterminated = unterminatedBlock(source);
  return unterminated === null ? compiled : { failure: unterminated };
}

export function* runAnonymousBlockSteps(source: string, host: PlsqlHost, binds?: Map<string, { type: string; value: Scalar }>): Generator<void, PlsqlRunOutcome, void> {
  const compiled = compileAnonymousBlock(source, host, new Set(binds?.keys() ?? []));
  if ('failure' in compiled) return compiled.failure;
  const { block } = compiled;
  const interp = new PlsqlInterpreter(host);
  try {
    yield* (binds && binds.size > 0 ? interp.runStepsWithBinds(block, binds) : interp.runSteps(block));
    return { ok: true, parseError: false, error: null };
  } catch (e) {
    if (e instanceof PlsqlException) return { ok: false, parseError: false, error: e };
    if (e instanceof GotoSignal) return { ok: false, parseError: false, error: new PlsqlException('USER_DEFINED', 6550, `PLS-00201: identifier '${e.label.toUpperCase()}' must be declared`, false) };
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, parseError: false, error: new PlsqlException('USER_DEFINED', 6512, msg, false) };
  }
}
