import { ORACLE_ERRORS, oracleError } from '../OracleConfig';
import { PlsqlException } from '../plsql/PlsqlException';
import { oracleFailure } from '../OracleFailure';
import type { PackageCallSite } from '../plsql/PackageArguments';
import type { CallArg } from '../plsql/PlsqlAst';
import type { DescribedSubprogram } from '../commands/DescribeObject';
import { builtinPackageMembers, builtinPackageSpec } from './BuiltinPackageSpecs';

export type PackageUse = 'statement' | 'expression' | 'reference';
export type PackageCallFault = 'missing' | 'not-a-procedure' | 'no-function' | 'not-a-function' | 'wrong-arguments' | 'repeated-argument' | 'ambiguous';

interface GivenArgument {
  readonly name: string | null;
  readonly text?: boolean;
}

const LITERAL_TYPE = 'VARCHAR2';

const namesOf = (given: readonly GivenArgument[]): string[] => given.flatMap(({ name }) => (name === null ? [] : [name.toUpperCase()]));

export function acceptsArguments({ parameters }: DescribedSubprogram, given: readonly GivenArgument[]): boolean {
  const named = namesOf(given);
  const positional = given.length - named.length;
  return given.length <= parameters.length && named.every(name => parameters.some(parameter => parameter.name === name))
    && parameters.every((parameter, index) => index < positional || parameter.hasDefault || named.includes(parameter.name));
}

function repeatsArgument(overloads: readonly DescribedSubprogram[], given: readonly GivenArgument[]): boolean {
  const named = namesOf(given);
  if (new Set(named).size < named.length) return true;
  const positional = given.length - named.length;
  return overloads.length === 1 && overloads[0].parameters.slice(0, positional).some(({ name }) => named.includes(name));
}

function isAmbiguous(accepting: readonly DescribedSubprogram[], given: readonly GivenArgument[]): boolean {
  if (given.length === 0 || !given.every(({ name, text }) => name !== null || text === true)) return false;
  const typeAt = ({ parameters }: DescribedSubprogram, { name }: GivenArgument, at: number): string | undefined =>
    (name === null ? parameters[at] : parameters.find(parameter => parameter.name === name.toUpperCase()))?.dataType;
  const exact = accepting.filter(overload => given.every((argument, at) => argument.name !== null || typeAt(overload, argument, at) === LITERAL_TYPE));
  return exact.length > 1 && exact.every(overload => given.every((argument, at) => typeAt(overload, argument, at) === typeAt(exact[0], argument, at)));
}

export function builtinPackageArguments(packageName: string, member: string, given: readonly GivenArgument[]): DescribedSubprogram['parameters'] | null {
  const accepting = builtinPackageSpec(packageName)?.members.filter(candidate => candidate.name === member && acceptsArguments(candidate, given)) ?? [];
  return accepting.length === 1 ? accepting[0].parameters : null;
}

const CHARACTER_TYPES: ReadonlySet<string> = new Set(['VARCHAR2', 'VARCHAR', 'CHAR', 'CLOB']);
const WRITABLE: ReadonlySet<CallArg['value']['kind']> = new Set(['ident', 'member', 'index']);

function receivesOutputs({ parameters }: DescribedSubprogram, given: readonly CallArg[], site: PackageCallSite): boolean {
  return given.every((argument, at) => {
    const { name, value } = argument;
    const parameter = name === null ? parameters[at] : parameters.find(candidate => candidate.name === name.toUpperCase());
    if (parameter === undefined || parameter.mode === 'IN') return true;
    return WRITABLE.has(value.kind) && !(parameter.dataType === 'NUMBER' && CHARACTER_TYPES.has(site.typeOf(argument) ?? ''));
  });
}

export function acceptedParameters(packageName: string, member: string, given: readonly CallArg[], site: PackageCallSite): readonly string[] {
  const overloads = (builtinPackageSpec(packageName)?.members ?? []).filter(({ name }) => name === member);
  if (overloads.length === 0) throw new PlsqlException('USER_DEFINED', 6550, oracleError(ORACLE_ERRORS.PLS_00302, member));
  const accepting = overloads.filter(overload => acceptsArguments(overload, given));
  const accepts = accepting.find(overload => receivesOutputs(overload, given, site)) ?? accepting[0];
  if (accepts === undefined) throw new PlsqlException('USER_DEFINED', 6550, oracleError(ORACLE_ERRORS.PLS_00306, member));
  return accepts.parameters.map(({ name }) => name);
}

function memberFault(packageName: string, member: string, use: PackageUse): PackageCallFault | null {
  const captured = builtinPackageMembers(packageName);
  if (captured === null) return null;
  if (captured.procedures.has(member)) return use === 'statement' ? null : 'no-function';
  if (captured.functions.has(member)) return use === 'statement' ? 'not-a-procedure' : null;
  if (captured.routines.has(member)) return null;
  if (!captured.names.has(member)) return 'missing';
  if (use === 'reference') return null;
  return use === 'statement' ? 'not-a-procedure' : 'not-a-function';
}

export function builtinPackageCallFault(packageName: string, member: string, given: readonly GivenArgument[], use: PackageUse): PackageCallFault | null {
  const spec = builtinPackageSpec(packageName);
  if (spec === null) return memberFault(packageName, member, use);
  const overloads = spec.members.filter(({ name }) => name === member);
  if (overloads.length === 0) {
    if (spec.names === null) return use === 'reference' ? null : 'missing';
    if (!spec.names.includes(member)) return 'missing';
    if (use === 'reference') return null;
    return use === 'statement' ? 'not-a-procedure' : 'not-a-function';
  }
  if (repeatsArgument(overloads, given)) return 'repeated-argument';
  const wanted = overloads.filter(({ kind }) => (kind === 'FUNCTION') === (use !== 'statement'));
  const accepting = wanted.filter(overload => acceptsArguments(overload, given));
  if (accepting.length > 0) return isAmbiguous(accepting, given) ? 'ambiguous' : null;
  if (wanted.length > 0 || !overloads.some(overload => acceptsArguments(overload, given))) return 'wrong-arguments';
  if (use !== 'statement') return 'no-function';
  return overloads.every(overload => acceptsArguments(overload, given)) ? 'not-a-procedure' : 'wrong-arguments';
}

export function requireBuiltinSqlFunction(packageName: string, member: string, given: readonly GivenArgument[]): void {
  const fault = builtinPackageCallFault(packageName, member, given, 'expression');
  if (fault === 'wrong-arguments') throw oracleFailure(ORACLE_ERRORS.ORA_06553, member);
  if (fault === 'ambiguous') throw oracleFailure(ORACLE_ERRORS.ORA_06553_AMBIGUOUS, member);
  if (fault === 'not-a-function') throw oracleFailure(ORACLE_ERRORS.ORA_06553_NOT_A_ROUTINE, member);
}
