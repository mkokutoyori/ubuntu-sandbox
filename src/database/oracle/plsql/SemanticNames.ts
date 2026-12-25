import { ORACLE_ERRORS, oracleError } from '../OracleConfig';
import { writtenName } from '../naming/QuotedNames';
import type { AssignTarget, Block, CallArg, CursorDecl, Declaration, Expr, Stmt, TypeRef } from './PlsqlAst';
import { PUBLIC_TYPE_CONSTRUCTORS, SQL_ONLY_FUNCTIONS, STANDARD_FUNCTIONS } from './standardFunctions';
import type { StaticSqlDictionary } from './StaticSqlCheck';

export interface SemanticFailure {
  readonly text: string;
  readonly offset: number;
  readonly statementOffset: number | null;
  readonly ofSql?: boolean;
}

export interface SemanticSettings {
  readonly known: ReadonlySet<string>;
  readonly dictionary: StaticSqlDictionary;
  readonly packageMember: boolean;
}

type Components = ReadonlySet<string> | null;

export const PSEUDO_NAMES: ReadonlySet<string> = new Set(['SYSDATE', 'SYSTIMESTAMP', 'CURRENT_DATE', 'CURRENT_TIMESTAMP', 'LOCALTIMESTAMP', 'USER', 'UID', 'SQLCODE', 'SQLERRM', 'ROWNUM', 'LEVEL', 'TRUE', 'FALSE', 'NULL', 'DBTIMEZONE', 'SESSIONTIMEZONE', 'SQL', 'DEFAULT', 'YEAR', 'MONTH', 'DAY', 'HOUR', 'MINUTE', 'SECOND']);
const STANDALONE_CALLS = new Set(['RAISE_APPLICATION_ERROR', 'COMMIT', 'ROLLBACK', 'SAVEPOINT', 'NULL', 'SET', 'PIPE']);
const CURSOR_STATEMENTS = new Set(['open', 'fetch', 'close']);
const NAMED_PARTS = 2;
const PLAIN_NAME = /^[A-Z\uE000-\uEFFF][\w$#\uE000-\uEFFF]*$/;

class SemanticRefusal extends Error {
  constructor(readonly failureText: string, readonly offset: number) { super(failureText); }
}

function undeclared(name: string, offset: number): SemanticRefusal {
  return new SemanticRefusal(oracleError(ORACLE_ERRORS.PLS_00201, writtenName(name.split('.').slice(0, NAMED_PARTS).join('.'))), offset);
}

function missingComponent(name: string, offset: number): SemanticRefusal {
  return new SemanticRefusal(oracleError(ORACLE_ERRORS.PLS_00302, writtenName(name)), offset);
}

function wrongArguments(name: string, offset: number): SemanticRefusal {
  return new SemanticRefusal(oracleError(ORACLE_ERRORS.PLS_00306, writtenName(name)), offset);
}

class SemanticNames {
  private readonly cursors = new Map<string, CursorDecl>();
  private loops = 0;
  private returnsValue = false;
  private readonly failures: SemanticFailure[] = [];

  constructor(private readonly settings: SemanticSettings) {}

  failuresOf(program: Block, declared: ReadonlyMap<string, Components>): SemanticFailure[] {
    this.block(program, declared);
    return this.failures;
  }

  private block(block: Block, outer: ReadonlyMap<string, Components>): void {
    const scope = new Map(outer);
    for (const declaration of block.declarations) this.declare(declaration, scope);
    for (const statement of block.body) this.labels(statement, scope);
    for (const declaration of block.declarations) {
      if (declaration.kind !== 'subprogram' || declaration.block === null) continue;
      const inner = new Map(scope);
      for (const parameter of declaration.params) inner.set(parameter.name.toUpperCase(), this.componentsOf(parameter.type, scope));
      this.subprogram(declaration.block, declaration.isFunction, inner);
    }
    this.statements(block.body, scope);
    for (const handler of block.handlers) this.statements(handler.body, scope);
  }

  private subprogram(block: Block, returnsValue: boolean, scope: ReadonlyMap<string, Components>): void {
    const { loops, returnsValue: outer } = this;
    this.loops = 0;
    this.returnsValue = returnsValue;
    this.block(block, scope);
    this.loops = loops;
    this.returnsValue = outer;
  }

  private loop(body: readonly Stmt[], scope: ReadonlyMap<string, Components>): void {
    this.loops++;
    this.statements(body, scope);
    this.loops--;
  }

  private labels(statement: Stmt, scope: Map<string, Components>): void {
    if (statement.kind === 'labelMark') scope.set(statement.label.toUpperCase(), null);
    if ('label' in statement && typeof statement.label === 'string') scope.set(statement.label.toUpperCase(), null);
  }

  private declare(declaration: Declaration, scope: Map<string, Components>): void {
    if (declaration.kind === 'pragma' || declaration.kind === 'pragma_exception_init') return;
    const name = declaration.name.toUpperCase();
    if (declaration.kind === 'var') { scope.set(name, this.componentsOf(declaration.type, scope)); return; }
    if (declaration.kind === 'type' && declaration.def.form === 'record') { scope.set(name, new Set(declaration.def.fields.map(field => field.name.toUpperCase()))); return; }
    if (declaration.kind === 'cursor') this.cursors.set(name, declaration);
    scope.set(name, null);
  }

  private componentsOf(type: TypeRef, scope: ReadonlyMap<string, Components>): Components {
    if (type.anchored === undefined) return scope.get(type.name.toUpperCase()) ?? null;
    const parts = type.anchored.target.split('.');
    if (type.anchored.kind === 'TYPE') return parts.length === 1 ? scope.get(parts[0]) ?? null : null;
    if (parts.length === 1 && scope.has(parts[0])) return null;
    const columns = this.settings.dictionary.columns(parts.length > 1 ? parts[0] : null, parts[parts.length - 1]);
    return columns === null ? null : new Set(columns);
  }

  private statements(statements: readonly Stmt[], scope: ReadonlyMap<string, Components>): void {
    for (const statement of statements) {
      try {
        this.own(statement, scope);
      } catch (error) {
        if (!(error instanceof SemanticRefusal)) throw error;
        this.failures.push({ text: error.failureText, offset: error.offset, statementOffset: statement.at ?? error.offset, ofSql: CURSOR_STATEMENTS.has(statement.kind) });
      }
      this.nested(statement, scope);
    }
  }

  private nested(statement: Stmt, scope: ReadonlyMap<string, Components>): void {
    switch (statement.kind) {
      case 'block': this.block(statement, scope); return;
      case 'if': for (const branch of statement.branches) this.statements(branch.body, scope); this.statements(statement.elseBody ?? [], scope); return;
      case 'case': for (const branch of statement.whens) this.statements(branch.body, scope); this.statements(statement.elseBody ?? [], scope); return;
      case 'loop': case 'while': this.loop(statement.body, this.with(scope, statement.label)); return;
      case 'forNum': case 'forCursor': this.loop(statement.body, this.with(scope, statement.label, statement.varName)); return;
      default:
    }
  }

  private with(scope: ReadonlyMap<string, Components>, ...names: Array<string | null>): ReadonlyMap<string, Components> {
    const inner = new Map(scope);
    for (const name of names) if (name !== null) inner.set(name.toUpperCase(), null);
    return inner;
  }

  private own(statement: Stmt, scope: ReadonlyMap<string, Components>): void {
    switch (statement.kind) {
      case 'assign': this.target(statement.target, scope); this.expression(statement.value, scope); return;
      case 'call':
        this.callee(statement.name.toUpperCase(), statement.offset, scope, true);
        this.ambiguous(statement.name.toUpperCase(), statement.args, statement.offset);
        for (const argument of statement.args) this.expression(argument.value, scope);
        return;
      case 'if': for (const branch of statement.branches) this.expression(branch.cond, scope); return;
      case 'case': this.expression(statement.selector, scope); for (const branch of statement.whens) this.expression(branch.match, scope); return;
      case 'while': this.expression(statement.cond, scope); return;
      case 'forNum': this.expression(statement.low, scope); this.expression(statement.high, scope); return;
      case 'exit': case 'continue':
        if (this.loops === 0 && statement.at !== undefined) throw new SemanticRefusal(ORACLE_ERRORS.PLS_00376, statement.at);
        this.expression(statement.when, scope); return;
      case 'return':
        if (statement.value !== null && !this.returnsValue && statement.at !== undefined) throw new SemanticRefusal(ORACLE_ERRORS.PLS_00372, statement.at);
        this.expression(statement.value, scope); return;
      case 'forCursor': if (statement.cursorName !== null) this.cursor(statement.cursorName, statement.cursorAt, scope, statement.args, statement.cursorAt); return;
      case 'open': this.cursor(statement.cursorName, statement.cursorAt, scope, statement.args, statement.at); return;
      case 'close': this.cursor(statement.cursorName, statement.cursorAt, scope); return;
      case 'fetch':
        this.cursor(statement.cursorName, statement.cursorAt, scope);
        for (const target of statement.intoTargets) this.target(target, scope); return;
      default:
    }
  }

  private cursor(written: string, offset: number | undefined, scope: ReadonlyMap<string, Components>, args?: readonly CallArg[], missingAt?: number): void {
    const name = written.toUpperCase();
    if (offset === undefined || !PLAIN_NAME.test(name)) return;
    if (!scope.has(name)) throw undeclared(name, offset);
    const declaration = this.cursors.get(name);
    if (declaration === undefined || args === undefined) return;
    if (args.length > declaration.params.length) throw wrongArguments(name, offset);
    const missing = declaration.params.some((parameter, position) => parameter.init === null
      && !args.some((argument, given) => (argument.name === null ? given === position : argument.name.toUpperCase() === parameter.name.toUpperCase())));
    if (missing) throw wrongArguments(name, missingAt ?? offset);
  }

  private declares(name: string, scope: ReadonlyMap<string, Components>): boolean {
    return scope.has(name) || this.settings.known.has(name) || PSEUDO_NAMES.has(name) || !PLAIN_NAME.test(name) || this.settings.dictionary.namesCallable(name);
  }

  private qualifies(name: string): boolean {
    const { dictionary } = this.settings;
    return dictionary.namesQualifier(name) || dictionary.sequenceExists(null, name) || dictionary.columns(null, name) !== null;
  }

  private target(target: AssignTarget, scope: ReadonlyMap<string, Components>): void {
    if (target.kind === 'index') { this.target(target.base, scope); return; }
    if (target.kind === 'member') {
      if (target.object.kind === 'ident') this.component(target.object.name, target.name, target.at, scope);
      return;
    }
    if (target.at !== undefined && !scope.has(target.name) && PLAIN_NAME.test(target.name)) throw undeclared(target.name, target.at);
  }

  private component(record: string, name: string, offset: number | undefined, scope: ReadonlyMap<string, Components>): void {
    const components = scope.get(record) ?? null;
    if (components !== null && offset !== undefined && !components.has(name)) throw missingComponent(name, offset);
  }

  private ambiguous(name: string, args: readonly CallArg[], offset: number | undefined): void {
    if (offset === undefined || !/^(?:SYS\.)?DBMS_SQL\.PARSE$/.test(name)) return;
    const statement = args.find((argument, index) => (argument.name === null ? index === 1 : argument.name.toUpperCase() === 'STATEMENT'));
    if (args.length === 3 && statement?.value.kind === 'null') throw new SemanticRefusal(oracleError(ORACLE_ERRORS.PLS_00307, 'PARSE'), offset);
  }

  private requireExecutable(name: string, offset: number, scope: ReadonlyMap<string, Components>): void {
    if (scope.has(name.split('.')[0])) return;
    const refused = this.settings.dictionary.refusedPackage?.(name) ?? null;
    if (refused !== null) throw undeclared(refused, offset);
  }

  private callee(name: string, offset: number | undefined, scope: ReadonlyMap<string, Components>, statement: boolean): void {
    if (offset === undefined || STANDALONE_CALLS.has(name)) return;
    const parts = name.split('.');
    this.requireExecutable(name, offset, scope);
    if (parts.length === 2 && !scope.has(parts[0]) && this.settings.dictionary.packageLacks(parts[0], parts[1])) throw missingComponent(parts[1], offset + parts[0].length + 1);
    if (this.declares(parts[0], scope)) return;
    if (parts.length === 1) {
      if (!statement && SQL_ONLY_FUNCTIONS.has(name)) throw new SemanticRefusal(oracleError(ORACLE_ERRORS.PLS_00204, name), offset);
      if (statement || (!this.settings.packageMember && !STANDARD_FUNCTIONS.has(name) && !PUBLIC_TYPE_CONSTRUCTORS.has(name))) throw undeclared(name, offset);
      return;
    }
    if (!this.settings.packageMember && !this.qualifies(parts[0])) throw undeclared(name, offset);
  }

  private expression(expression: Expr | null | undefined, scope: ReadonlyMap<string, Components>): void {
    if (expression === null || expression === undefined || this.settings.packageMember) return;
    switch (expression.kind) {
      case 'ident':
        if (expression.at !== undefined && !this.declares(expression.name.toUpperCase(), scope)) throw undeclared(expression.name.toUpperCase(), expression.at);
        return;
      case 'member': {
        if (expression.object.kind !== 'ident') { if (expression.object.kind !== 'member') this.expression(expression.object, scope); return; }
        const qualifier = expression.object.name.toUpperCase();
        this.component(qualifier, expression.name, expression.at, scope);
        if (expression.object.at !== undefined) this.requireExecutable(`${qualifier}.${expression.name.toUpperCase()}`, expression.object.at, scope);
        if (expression.object.at !== undefined && !this.declares(qualifier, scope) && !this.qualifies(qualifier)) throw undeclared(`${qualifier}.${expression.name}`, expression.object.at);
        return;
      }
      case 'call':
        this.callee(expression.name.toUpperCase(), expression.at, scope, false);
        for (const argument of expression.args) this.expression(argument.value, scope);
        return;
      case 'index': this.expression(expression.collection, scope); this.expression(expression.index, scope); return;
      case 'unary': case 'isnull': this.expression(expression.operand, scope); return;
      case 'binary': this.expression(expression.left, scope); this.expression(expression.right, scope); return;
      case 'between': this.expression(expression.operand, scope); this.expression(expression.low, scope); this.expression(expression.high, scope); return;
      case 'in': this.expression(expression.operand, scope); for (const item of expression.list) this.expression(item, scope); return;
      case 'like': this.expression(expression.operand, scope); this.expression(expression.pattern, scope); this.expression(expression.escape, scope); return;
      case 'case':
        this.expression(expression.selector, scope);
        for (const branch of expression.whens) { this.expression(branch.when, scope); this.expression(branch.then, scope); }
        this.expression(expression.elseExpr, scope);
        return;
      default:
    }
  }
}

export function semanticFailures(program: Block, declared: ReadonlySet<string>, settings: SemanticSettings): SemanticFailure[] {
  return new SemanticNames(settings).failuresOf(program, new Map([...declared].map(name => [name, null])));
}

export function recordComponents(program: Block, dictionary: StaticSqlDictionary): Map<string, ReadonlySet<string>> {
  const found = new Map<string, ReadonlySet<string>>();
  for (const declaration of program.declarations) {
    if (declaration.kind !== 'var' || declaration.type.anchored?.kind !== 'ROWTYPE') continue;
    const parts = declaration.type.anchored.target.split('.');
    const columns = dictionary.columns(parts.length > 1 ? parts[0] : null, parts[parts.length - 1]);
    if (columns !== null) found.set(declaration.name.toUpperCase(), new Set(columns));
  }
  return found;
}

export function anchoredTypeFailure(program: Block, declared: ReadonlySet<string>, dictionary: StaticSqlDictionary, exists: (qualifier: string | null, name: string) => boolean): SemanticFailure | null {
  for (const declaration of program.declarations) {
    const failure = declaration.kind === 'var' ? anchorFailure(declaration.type, declared, dictionary, exists) : declaration.kind === 'subprogram' && declaration.block !== null ? anchoredTypeFailure(declaration.block, declared, dictionary, exists) : null;
    if (failure !== null) return failure;
  }
  return null;
}

function anchorFailure(type: TypeRef, declared: ReadonlySet<string>, dictionary: StaticSqlDictionary, exists: (qualifier: string | null, name: string) => boolean): SemanticFailure | null {
  if (type.anchored === undefined || type.at === undefined) return null;
  const parts = type.anchored.target.split('.');
  if (declared.has(parts[0]) || dictionary.namesCallable(parts[0]) || !parts.every(part => PLAIN_NAME.test(part))) return null;
  const column = type.anchored.kind === 'TYPE' ? parts.pop() : undefined;
  if (parts.length === 0) return { ...failureOf(undeclared(column!, type.at)), statementOffset: null };
  const name = parts[parts.length - 1];
  const qualifier = parts.length > 1 ? parts[0] : null;
  if (!exists(qualifier, name)) return { ...failureOf(undeclared(type.anchored.target, type.at)), statementOffset: null };
  const columns = column === undefined ? null : dictionary.columns(qualifier, name);
  if (columns === null || columns.includes(column!)) return null;
  return { ...failureOf(missingComponent(column!, type.at + parts.join('.').length + 1)), statementOffset: null };
}

function failureOf(error: SemanticRefusal): { text: string; offset: number } {
  return { text: error.failureText, offset: error.offset };
}
