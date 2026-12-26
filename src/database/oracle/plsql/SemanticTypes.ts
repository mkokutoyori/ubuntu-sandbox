import { ORACLE_ERRORS, oracleError } from '../OracleConfig';
import type { CallArg, Expr, TypeRef } from './PlsqlAst';
import type { Nature, SemanticScope } from './SemanticScope';
import { STANDARD_TYPES } from './standardFunctions';

export interface TypeFault {
  readonly text: string;
  readonly offset: number;
}

const BOOLEAN_ATTRIBUTES: ReadonlySet<string> = new Set(['ISOPEN', 'FOUND', 'NOTFOUND']);
const LOGICAL: ReadonlySet<string> = new Set(['AND', 'OR']);
const COMPARISON: ReadonlySet<string> = new Set(['=', '<>', '!=', '<', '>', '<=', '>=']);
const COLLECTION_TESTS: ReadonlySet<string> = new Set(['MEMBER OF', 'SUBMULTISET OF']);
const VALUE_OPERATORS: ReadonlySet<string> = new Set(['||', '+', '-', '*', '/', 'MOD', '**']);
const SCALAR_NAMES: ReadonlySet<string> = new Set(['SYSDATE', 'SYSTIMESTAMP', 'CURRENT_DATE', 'CURRENT_TIMESTAMP', 'LOCALTIMESTAMP', 'USER', 'UID', 'SQLCODE', 'SQLERRM']);
const NOT_COMPARED_TYPES: ReadonlySet<string> = new Set(['REF', 'SYS_REFCURSOR', 'BFILE', 'BLOB']);
const PRINTING: ReadonlySet<string> = new Set(['DBMS_OUTPUT.PUT_LINE', 'DBMS_OUTPUT.PUT', 'SYS.DBMS_OUTPUT.PUT_LINE', 'SYS.DBMS_OUTPUT.PUT']);

function natureOfTypeName(written: string): Nature | undefined {
  const name = written.toUpperCase().replace(/\s*\(.*$/, '');
  if (name === 'BOOLEAN') return 'boolean';
  return STANDARD_TYPES.has(name) && !NOT_COMPARED_TYPES.has(name) ? 'scalar' : undefined;
}

export function natureOfType(type: TypeRef | null, scope: SemanticScope): Nature | undefined {
  if (type === null) return undefined;
  if (type.anchored !== undefined) return type.anchored.kind === 'TYPE' ? scope.get(type.anchored.target)?.nature : undefined;
  return natureOfTypeName(type.name);
}

function placeOf(expression: Expr): number | undefined {
  return expression.typedAt ?? expression.at;
}

function fault(template: string, offset: number | undefined, ...values: readonly string[]): TypeFault | null {
  return offset === undefined ? null : { text: oracleError(template, ...values), offset };
}

export class ValueTyping {
  constructor(private readonly returnType: (name: string) => string | null) {}

  private returnedBy(name: string): Nature | undefined {
    const type = this.returnType(name);
    return type === null ? undefined : natureOfTypeName(type);
  }

  natureOf(expression: Expr, scope: SemanticScope): Nature | undefined {
    switch (expression.kind) {
      case 'bool': case 'isnull': case 'between': case 'in': case 'like': return 'boolean';
      case 'num': case 'str': case 'cell': return 'scalar';
      case 'unary': return expression.op === 'NOT' ? 'boolean' : 'scalar';
      case 'binary': {
        if (LOGICAL.has(expression.op) || COMPARISON.has(expression.op) || COLLECTION_TESTS.has(expression.op)) return 'boolean';
        return VALUE_OPERATORS.has(expression.op) ? 'scalar' : undefined;
      }
      case 'ident': {
        const name = expression.name.toUpperCase();
        return scope.has(name) ? scope.get(name)!.nature : SCALAR_NAMES.has(name) ? 'scalar' : this.returnedBy(name);
      }
      case 'attr': return BOOLEAN_ATTRIBUTES.has(expression.attribute) ? 'boolean' : expression.attribute === 'ROWCOUNT' ? 'scalar' : undefined;
      case 'call': {
        const [first, member] = expression.name.toUpperCase().split('.');
        const declared = scope.get(first);
        if (declared === undefined) return this.returnedBy(expression.name.toUpperCase());
        return member === 'EXISTS' ? 'boolean' : member === undefined && declared.role === 'subprogram' ? declared.nature : undefined;
      }
      case 'member': {
        const qualifier = expression.object.kind === 'ident' ? expression.object.name.toUpperCase() : undefined;
        return qualifier === undefined || scope.has(qualifier) ? undefined : this.returnedBy(`${qualifier}.${expression.name.toUpperCase()}`);
      }
      default: return undefined;
    }
  }

  expectNature(expression: Expr | null, wanted: Nature | undefined, scope: SemanticScope): TypeFault | null {
    if (expression === null || wanted === undefined) return null;
    const nature = this.natureOf(expression, scope);
    return nature === undefined || nature === wanted ? null : fault(ORACLE_ERRORS.PLS_00382, placeOf(expression));
  }

  operandFault(expression: Expr, scope: SemanticScope): TypeFault | null {
    if (expression.kind === 'unary' && expression.op === 'NOT') return this.natureOf(expression.operand, scope) === 'scalar' ? fault(ORACLE_ERRORS.PLS_00306, placeOf(expression), 'NOT') : null;
    if (expression.kind !== 'binary') return null;
    const { op, left, right } = expression;
    if (LOGICAL.has(op)) return this.expectNature(left, 'boolean', scope) ?? this.expectNature(right, 'boolean', scope);
    const natures = [this.natureOf(left, scope), this.natureOf(right, scope)];
    const refused = VALUE_OPERATORS.has(op) ? natures.includes('boolean') : COMPARISON.has(op) && natures.includes('boolean') && natures.includes('scalar');
    return refused ? fault(ORACLE_ERRORS.PLS_00306, placeOf(COMPARISON.has(op) ? expression : left), op) : null;
  }

  argumentFault(name: string, offset: number | undefined, given: readonly CallArg[], scope: SemanticScope): TypeFault | null {
    const natures = given.map(argument => this.natureOf(argument.value, scope));
    const routine = name.split('.').pop()!;
    const refused = scope.has(name.split('.')[0]) ? false
      : PRINTING.has(name) || name === 'TO_CHAR' ? natures[0] === 'boolean'
        : name === 'NVL' && natures.includes('boolean') && natures.includes('scalar');
    return refused ? fault(ORACLE_ERRORS.PLS_00306, offset, routine) : null;
  }
}
