import type { Block, Expr, Stmt, Declaration } from './PlsqlAst';
import { PlsqlException } from './PlsqlException';

const COMPARISON = new Set(['=', '<>', '!=', '<', '>', '<=', '>=', 'AND', 'OR']);
const TEXT_AND_NUMBER_TYPES = new Set(['NUMBER', 'INTEGER', 'INT', 'PLS_INTEGER', 'BINARY_INTEGER', 'VARCHAR2', 'VARCHAR', 'CHAR', 'DATE', 'FLOAT', 'NATURAL', 'POSITIVE', 'SIMPLE_INTEGER']);
const BOOLEAN_ATTRIBUTES = new Set(['ISOPEN', 'FOUND', 'NOTFOUND']);
const OUTPUT_PROCEDURES = new Set(['DBMS_OUTPUT.PUT_LINE', 'DBMS_OUTPUT.PUT']);

type Variables = ReadonlyMap<string, string>;

function collectVariables(block: Block, into: Map<string, string>): void {
  for (const declaration of block.declarations as Declaration[]) {
    if (declaration.kind === 'var' && declaration.type.anchored === undefined) into.set(declaration.name.toUpperCase(), declaration.type.name.toUpperCase());
    if (declaration.kind === 'subprogram' && declaration.block) collectVariables(declaration.block, into);
  }
}

function isBoolean(expression: Expr, variables: Variables): boolean {
  switch (expression.kind) {
    case 'bool': case 'isnull': case 'between': case 'in': case 'like': return true;
    case 'unary': return expression.op.toUpperCase() === 'NOT';
    case 'binary': return COMPARISON.has(expression.op.toUpperCase());
    case 'ident': return variables.get(expression.name.toUpperCase()) === 'BOOLEAN';
    case 'attr': return BOOLEAN_ATTRIBUTES.has(expression.attribute.toUpperCase());
    default: return false;
  }
}

function wrongType(message: string, culprit?: string): PlsqlException {
  const exception = new PlsqlException('USER_DEFINED', 6550, message);
  exception.culprit = culprit;
  return exception;
}

function sourceTextOf(expression: Expr): string | undefined {
  switch (expression.kind) {
    case 'ident': return expression.name;
    case 'str': return `'${expression.value}'`;
    case 'bool': return expression.value ? 'TRUE' : 'FALSE';
    case 'num': return String(expression.value);
    default: return undefined;
  }
}

function textualMisuse(expression: Expr, variables: Variables): PlsqlException | null {
  if (expression.kind === 'binary' && expression.op === '||' && (isBoolean(expression.left, variables) || isBoolean(expression.right, variables))) {
    return wrongType("PLS-00306: wrong number or types of arguments in call to '||'", sourceTextOf(expression.left));
  }
  if (expression.kind === 'call' && expression.name.toUpperCase() === 'TO_CHAR' && expression.args.length > 0 && isBoolean(expression.args[0].value, variables)) {
    return wrongType("PLS-00306: wrong number or types of arguments in call to 'TO_CHAR'", 'TO_CHAR');
  }
  return null;
}

function checkStatement(statement: Stmt, variables: Variables): PlsqlException | null {
  switch (statement.kind) {
    case 'call': {
      const name = statement.name.toUpperCase();
      if (!OUTPUT_PROCEDURES.has(name) || statement.args.length !== 1) return null;
      const argument = statement.args[0].value;
      const misuse = isBoolean(argument, variables) ? wrongType(`PLS-00306: wrong number or types of arguments in call to '${name.split('.')[1]}'`) : textualMisuse(argument, variables);
      if (misuse !== null) misuse.offset = statement.offset;
      return misuse;
    }
    case 'assign': {
      if (statement.target.kind !== 'ident') return null;
      const type = variables.get(statement.target.name.toUpperCase());
      if (type !== undefined && TEXT_AND_NUMBER_TYPES.has(type) && isBoolean(statement.value, variables)) return wrongType('PLS-00382: expression is of wrong type', sourceTextOf(statement.value));
      return null;
    }
    case 'if': {
      for (const branch of statement.branches) for (const child of branch.body) { const found = checkStatement(child, variables); if (found) return found; }
      for (const child of statement.elseBody ?? []) { const found = checkStatement(child, variables); if (found) return found; }
      return null;
    }
    case 'loop': case 'while': case 'forNum': case 'forCursor': {
      for (const child of statement.body) { const found = checkStatement(child, variables); if (found) return found; }
      return null;
    }
    default: return null;
  }
}

function checkBlock(block: Block, variables: Variables): PlsqlException | null {
  for (const statement of block.body) { const found = checkStatement(statement, variables); if (found) return found; }
  for (const handler of block.handlers) for (const statement of handler.body) { const found = checkStatement(statement, variables); if (found) return found; }
  for (const declaration of block.declarations as Declaration[]) {
    if (declaration.kind === 'subprogram' && declaration.block) { const found = checkBlock(declaration.block, variables); if (found) return found; }
  }
  return null;
}

export function booleanMisuse(program: Block): PlsqlException | null {
  const variables = new Map<string, string>();
  collectVariables(program, variables);
  return checkBlock(program, variables);
}
