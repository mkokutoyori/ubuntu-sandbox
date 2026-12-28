import { sysPackageAccess } from '../naming/SysPackages';
import { ORACLE_ERRORS, oracleError } from '../OracleConfig';
import type { PackageCallFault, PackageUse } from '../packages/BuiltinPackageCalls';
import { writtenName } from '../naming/QuotedNames';
import type { AssignTarget, Block, CallArg, CursorDecl, Declaration, ExceptionHandler, Expr, Stmt, SubprogramDecl, TypeRef } from './PlsqlAst';
import { findPredefinedException } from './PlsqlException';
import { refusedTargetText } from './assignmentTargetText';
import { INCOMPLETE_NAME, OPAQUE_NAME, type Components, type DeclaredName, type DeclaredState, type Nature, type SemanticScope } from './SemanticScope';
import { natureOfType, ValueTyping, type TypeFault } from './SemanticTypes';
import { PUBLIC_TYPE_CONSTRUCTORS, SQL_ONLY_FUNCTIONS, STANDARD_FUNCTIONS, STANDARD_TYPES } from './standardFunctions';
import { selectedColumnNames, type FormalArgument, type StaticSqlDictionary } from './StaticSqlCheck';

interface LocatedText {
  readonly text: string;
  readonly offset: number;
}

export type IgnoredPart = 'Statement' | 'SQL Statement' | 'Item' | 'Declaration';

export interface SemanticFailure {
  readonly texts: readonly LocatedText[];
  readonly statementOffset: number;
  readonly listedAt?: number;
  readonly ignored: IgnoredPart | 'unit';
}

export interface SemanticReport {
  readonly failures: readonly SemanticFailure[];
  readonly incomplete: ReadonlySet<string>;
  readonly unread: ReadonlySet<Stmt>;
}

export interface SemanticSettings {
  readonly known: ReadonlySet<string>;
  readonly dictionary: StaticSqlDictionary;
  readonly packageMember: boolean;
  readonly storedUnit?: boolean;
  readonly ownPackage?: OwnPackage;
}

export interface OwnPackage {
  readonly name: string;
  readonly part: 'specification' | 'body';
  readonly published: readonly Declaration[];
}

type HandlerOwner = { readonly ignored: 'unit' } | { readonly ignored: 'Item' | 'Statement'; readonly at: number };

export const PSEUDO_NAMES: ReadonlySet<string> = new Set(['SYSDATE', 'SYSTIMESTAMP', 'CURRENT_DATE', 'CURRENT_TIMESTAMP', 'LOCALTIMESTAMP', 'USER', 'UID', 'SQLCODE', 'SQLERRM', 'ROWNUM', 'LEVEL', 'TRUE', 'FALSE', 'NULL', 'DBTIMEZONE', 'SESSIONTIMEZONE', 'SQL', 'DEFAULT', 'YEAR', 'MONTH', 'DAY', 'HOUR', 'MINUTE', 'SECOND']);
const STANDALONE_CALLS = new Set(['RAISE_APPLICATION_ERROR', 'COMMIT', 'ROLLBACK', 'SAVEPOINT', 'NULL', 'SET', 'PIPE']);
const SQL_STATEMENTS = new Set(['open', 'fetch', 'close', 'selectInto']);
const NAMED_PARTS = 2;
const PLAIN_NAME = /^[A-Z\uE000-\uEFFF][\w$#\uE000-\uEFFF]*$/;

class SemanticRefusal extends Error {
  readonly texts: readonly LocatedText[];

  constructor(text: string, offset: number, ...others: readonly LocatedText[]) {
    super(text);
    this.texts = [{ text, offset }, ...others];
  }
}

const STATE_TEMPLATES: Readonly<Record<DeclaredState, string>> = {
  'incomplete': ORACLE_ERRORS.PLS_00320,
  'duplicate': ORACLE_ERRORS.PLS_00371,
  'undeclared-subprogram': ORACLE_ERRORS.PLS_00313,
};

function notATarget(expression: string): string {
  return oracleError(ORACLE_ERRORS.PLS_00363, expression);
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

function refuseFault(fault: TypeFault | null): void {
  if (fault !== null) throw new SemanticRefusal(fault.text, fault.offset);
}

const FAULT_TEMPLATES: Readonly<Record<Exclude<PackageCallFault, 'missing' | 'not-a-function'>, string>> = {
  'not-a-procedure': ORACLE_ERRORS.PLS_00221,
  'no-function': ORACLE_ERRORS.PLS_00222,
  'wrong-arguments': ORACLE_ERRORS.PLS_00306,
  'repeated-argument': ORACLE_ERRORS.PLS_00703,
  ambiguous: ORACLE_ERRORS.PLS_00307,
};

class SemanticNames {
  private readonly cursors = new Map<string, CursorDecl>();
  private readonly incomplete = new Set<string>();
  private readonly unread = new Set<Stmt>();
  private loops = 0;
  private returnsValue = false;
  private returned: Nature | undefined;
  private readonly typing = new ValueTyping(name => this.settings.dictionary.returnType?.(name) ?? null);
  private readonly failures: SemanticFailure[] = [];

  constructor(private readonly settings: SemanticSettings) {}

  report(program: Block, declared: SemanticScope): SemanticReport {
    const { ownPackage } = this.settings;
    if (ownPackage !== undefined) {
      const published = new Map(declared);
      const seen = new Set<string>();
      for (const declaration of ownPackage.published) this.declare(declaration, published, seen);
      this.failures.length = 0;
      this.incomplete.clear();
      this.block(program, published, { ignored: 'unit' });
      return { failures: this.failures, incomplete: this.incomplete, unread: this.unread };
    }
    const unit = this.settings.storedUnit === true ? program.declarations[0] : undefined;
    if (unit?.kind === 'subprogram' && unit.block !== null) this.body(unit, declared, { ignored: 'unit' });
    else this.block(program, declared, { ignored: 'unit' });
    return { failures: this.failures, incomplete: this.incomplete, unread: this.unread };
  }

  signatureFailures(unit: SubprogramDecl, declared: SemanticScope): readonly SemanticFailure[] {
    this.attempt(() => this.signature(unit, declared), 0, 'unit');
    return this.failures;
  }

  private attempt(check: () => void, statementOffset: number, ignored: SemanticFailure['ignored'], listedWithText = false): boolean {
    try {
      check();
      return true;
    } catch (error) {
      if (!(error instanceof SemanticRefusal)) throw error;
      this.failures.push({ texts: error.texts, statementOffset, ignored, ...(listedWithText ? { listedAt: error.texts[0].offset } : {}) });
      return false;
    }
  }

  private block(block: Block, outer: SemanticScope, owner: HandlerOwner): void {
    const scope = new Map(outer);
    const seen = new Set<string>();
    for (const declaration of block.declarations) if ('name' in declaration && declaration.kind !== 'pragma' && declaration.kind !== 'subprogram') scope.set(declaration.name.toUpperCase(), INCOMPLETE_NAME);
    for (const declaration of block.declarations) this.declare(declaration, scope, seen);
    for (const statement of block.body) this.labels(statement, scope);
    for (const declaration of block.declarations) {
      if (declaration.kind === 'subprogram' && scope.get(declaration.name.toUpperCase())?.state === undefined) this.body(declaration, scope, { ignored: 'Item', at: declaration.at ?? 0 });
    }
    this.statements(block.body, scope);
    this.handlers(block.handlers, scope, owner);
  }

  private body(declaration: SubprogramDecl, scope: SemanticScope, owner: HandlerOwner): void {
    if (declaration.block === null) return;
    const inner = new Map(scope);
    for (const parameter of declaration.params) {
      inner.set(parameter.name.toUpperCase(), { components: this.componentsOf(parameter.type, scope), role: parameter.mode === 'IN' ? 'read-only' : 'variable', nature: natureOfType(parameter.type, scope) });
    }
    const { loops, returnsValue, returned } = this;
    this.returned = natureOfType(declaration.returnType, scope);
    this.loops = 0;
    this.returnsValue = declaration.isFunction;
    this.block(declaration.block, inner, owner);
    this.loops = loops;
    this.returnsValue = returnsValue;
    this.returned = returned;
  }

  private handlers(handlers: readonly ExceptionHandler[], scope: SemanticScope, owner: HandlerOwner): void {
    for (const handler of handlers) {
      const named = this.attempt(
        () => handler.names.forEach((name, index) => this.exceptionName(name.toUpperCase(), handler.nameOffsets?.[index], scope, true)),
        owner.ignored === 'unit' ? handler.nameOffsets?.[0] ?? 0 : owner.at, owner.ignored, true,
      );
      if (!named) return;
      this.statements(handler.body, scope);
    }
  }

  private exceptionName(name: string, offset: number | undefined, scope: SemanticScope, handled: boolean): void {
    if (offset === undefined || findPredefinedException(name.replace(/^(?:SYS\.)?STANDARD\./, '')) !== undefined) return;
    const parts = name.split('.');
    const declared = scope.get(parts[0]);
    if (declared !== undefined) {
      this.requireUsable(parts[0], offset, scope);
      if (parts.length === 1 && declared.role !== undefined && declared.role !== 'exception') {
        throw new SemanticRefusal(oracleError(ORACLE_ERRORS.PLS_00485, writtenName(name)), handled ? declared.nameAt ?? offset : offset);
      }
      return;
    }
    if (this.settings.packageMember) return;
    this.packageReference(name, offset, scope);
    if (parts.length === 1 || !(this.settings.dictionary.namesCallable(parts[0]) || this.qualifies(parts[0]))) throw undeclared(name, offset);
  }

  private packageReference(name: string, offset: number, scope: SemanticScope): void {
    const parts = name.split('.');
    if (parts.length === NAMED_PARTS && !scope.has(parts[0]) && this.packageLacks(parts[0], parts[1], scope)) throw missingComponent(parts[1], offset + parts[0].length + 1);
    this.suppliedPackage(name, offset, [], 'reference', scope);
  }

  private requireUsable(name: string, offset: number, scope: SemanticScope): void {
    const state = scope.get(name)?.state;
    if (state !== undefined) throw new SemanticRefusal(oracleError(STATE_TEMPLATES[state], writtenName(name)), offset);
  }

  private loop(body: readonly Stmt[], scope: SemanticScope): void {
    this.loops++;
    this.statements(body, scope);
    this.loops--;
  }

  private labels(statement: Stmt, scope: Map<string, DeclaredName>): void {
    if ('label' in statement && typeof statement.label === 'string') scope.set(statement.label.toUpperCase(), OPAQUE_NAME);
  }

  private declare(declaration: Declaration, scope: Map<string, DeclaredName>, seen: Set<string>): void {
    if (declaration.kind === 'pragma' || declaration.kind === 'pragma_exception_init') return;
    const name = declaration.name.toUpperCase();
    const repeated = seen.has(name);
    seen.add(name);
    if (this.derivesFromIncomplete(declaration, scope)) { this.incomplete.add(name); scope.set(name, INCOMPLETE_NAME); return; }
    const specification = this.settings.ownPackage?.part === 'specification';
    if (this.attempt(() => this.declarationTypes(declaration, scope), declaration.at ?? 0, specification ? 'Declaration' : 'Item')) {
      scope.set(name, repeated && declaration.kind !== 'subprogram' ? { components: null, state: 'duplicate' } : this.declaredName(declaration, scope, repeated));
      return;
    }
    this.incomplete.add(name);
    if (declaration.kind === 'subprogram') this.skip(declaration.block?.body ?? []);
    scope.set(name, declaration.kind === 'subprogram' ? { components: null, state: 'undeclared-subprogram' } : INCOMPLETE_NAME);
  }

  private derivesFromIncomplete(declaration: Declaration, scope: SemanticScope): boolean {
    return declaration.kind === 'var' && declaration.type.anchored === undefined && scope.get(declaration.type.name.split('.')[0])?.state === 'incomplete';
  }

  private packageLacks(packageName: string, member: string, scope: SemanticScope): boolean {
    return packageName === this.settings.ownPackage?.name ? !scope.has(member) : this.settings.dictionary.packageLacks(packageName, member);
  }

  private declaredName(declaration: Exclude<Declaration, { kind: 'pragma' | 'pragma_exception_init' }>, scope: SemanticScope, repeated: boolean): DeclaredName {
    switch (declaration.kind) {
      case 'var': return { components: this.componentsOf(declaration.type, scope), role: declaration.constant ? 'read-only' : 'variable', nature: natureOfType(declaration.type, scope), notNull: declaration.notNull || declaration.type.notNull === true, elementNotNull: scope.get(declaration.type.name)?.elementNotNull, nameAt: declaration.nameAt };
      case 'exception': return { components: null, role: 'exception' };
      case 'subprogram': return { components: null, role: 'subprogram', nature: natureOfType(declaration.returnType, scope), ...(repeated ? {} : { params: declaration.params }) };
      case 'cursor': this.cursors.set(declaration.name.toUpperCase(), declaration); return OPAQUE_NAME;
      default: return declaration.def.form === 'record' ? { components: new Set(declaration.def.fields.map(field => field.name.toUpperCase())) }
        : declaration.def.form !== 'subtype' && declaration.def.element.notNull === true ? { components: null, elementNotNull: true } : OPAQUE_NAME;
    }
  }

  private declarationTypes(declaration: Declaration, scope: SemanticScope): void {
    switch (declaration.kind) {
      case 'var': this.typed(declaration, scope); return;
      case 'cursor': for (const parameter of declaration.params) this.typed(parameter, scope); return;
      case 'subprogram': this.signature(declaration, scope); return;
      case 'type':
        if (declaration.def.form === 'record') for (const field of declaration.def.fields) this.typed(field, scope);
        else this.type(declaration.def.form === 'subtype' ? declaration.def.base : declaration.def.element, scope);
        return;
      default:
    }
  }

  private signature(declaration: SubprogramDecl, scope: SemanticScope): void {
    for (const parameter of declaration.params) this.typed(parameter, scope);
    if (declaration.returnType !== null) this.type(declaration.returnType, scope);
  }

  private typed(declared: { readonly type: TypeRef; readonly init: Expr | null }, scope: SemanticScope): void {
    this.type(declared.type, scope);
    this.expression(declared.init, scope);
    this.expect(declared.init, natureOfType(declared.type, scope), scope);
  }

  private type(type: TypeRef, scope: SemanticScope): void {
    if (type.at === undefined) return;
    if (type.anchored !== undefined) { this.anchor(type.anchored, type.at, scope); return; }
    const parts = type.name.split('.');
    if (this.settings.packageMember || STANDARD_TYPES.has(type.name) || !parts.every(part => PLAIN_NAME.test(part))) return;
    if (scope.has(parts[0])) { this.requireUsable(parts[0], type.at, scope); return; }
    const { dictionary } = this.settings;
    if (parts.length > 1) {
      this.packageReference(type.name, type.at, scope);
      const known = parts[0] === this.settings.ownPackage?.name || dictionary.namesCallable(parts[0]) || (parts[0] === 'SYS' || parts.length > NAMED_PARTS ? this.qualifies(parts[0]) : this.isSuppliedPackage(parts[0]) || dictionary.namesCallable(type.name));
      if (!known) throw undeclared(type.name, type.at);
      return;
    }
    if (this.isSuppliedPackage(type.name)) throw new SemanticRefusal(oracleError(ORACLE_ERRORS.PLS_00488, type.name), type.at);
    if (dictionary.namesCallable(type.name) || dictionary.namesQualifier(type.name) || this.settings.known.has(type.name)) return;
    if (dictionary.exists(null, type.name)) throw new SemanticRefusal(oracleError(ORACLE_ERRORS.PLS_00488, writtenName(type.name)), type.at);
    throw undeclared(type.name, type.at);
  }

  private isSuppliedPackage(name: string): boolean {
    const { dictionary } = this.settings;
    return sysPackageAccess(name) !== null && !dictionary.namesCallable(name) && dictionary.namesQualifier(name);
  }

  private anchor(anchored: NonNullable<TypeRef['anchored']>, offset: number, scope: SemanticScope): void {
    const { dictionary } = this.settings;
    const parts = anchored.target.split('.');
    if (scope.has(parts[0])) { this.requireUsable(parts[0], offset, scope); return; }
    if (dictionary.namesCallable(parts[0]) || !parts.every(part => PLAIN_NAME.test(part))) return;
    const column = anchored.kind === 'TYPE' ? parts.pop() : undefined;
    if (parts.length === 0) {
      if (this.settings.packageMember) return;
      throw undeclared(column!, offset);
    }
    const name = parts[parts.length - 1];
    const qualifier = parts.length > 1 ? parts[0] : null;
    if (!dictionary.exists(qualifier, name)) throw undeclared(anchored.target, offset);
    const columns = column === undefined ? null : dictionary.columns(qualifier, name);
    if (columns !== null && !columns.includes(column!)) throw missingComponent(column!, offset + parts.join('.').length + 1);
  }

  private componentsOf(type: TypeRef, scope: SemanticScope): Components {
    if (type.anchored === undefined) return scope.get(type.name.toUpperCase())?.components ?? null;
    const parts = type.anchored.target.split('.');
    const cursor = parts.length === 1 ? this.cursors.get(parts[0]) : undefined;
    if (cursor !== undefined) return this.queryComponents(cursor.query);
    if (type.anchored.kind === 'TYPE') return parts.length === 1 ? scope.get(parts[0])?.components ?? null : null;
    if (parts.length === 1 && scope.has(parts[0])) return null;
    const columns = this.settings.dictionary.columns(parts.length > 1 ? parts[0] : null, parts[parts.length - 1]);
    return columns === null ? null : new Set(columns);
  }

  private queryComponents(query: string): Components {
    const names = selectedColumnNames(query, this.settings.dictionary);
    return names === null ? null : new Set(names);
  }

  private loopRecord(statement: Extract<Stmt, { kind: 'forCursor' }>): DeclaredName {
    const query = statement.query ?? (statement.cursorName === null ? undefined : this.cursors.get(statement.cursorName.toUpperCase())?.query);
    return query === undefined ? OPAQUE_NAME : { components: this.queryComponents(query) };
  }

  private statements(statements: readonly Stmt[], scope: SemanticScope): void {
    for (const statement of statements) {
      const read = this.attempt(() => this.own(statement, scope), statement.at ?? 0, SQL_STATEMENTS.has(statement.kind) ? 'SQL Statement' : 'Statement');
      if (read) this.nested(statement, scope);
      else this.skip(nestedStatements(statement));
    }
  }

  private nested(statement: Stmt, scope: SemanticScope): void {
    switch (statement.kind) {
      case 'block': this.block(statement, scope, { ignored: 'Statement', at: statement.at ?? 0 }); return;
      case 'if': this.branches(statement.branches.map(({ cond, body }) => ({ test: cond, body })), statement.elseBody, statement.at, scope, true); return;
      case 'case': this.branches(statement.whens.map(({ match, body }) => ({ test: match, body })), statement.elseBody, statement.at, scope, statement.selector === null); return;
      case 'loop': case 'while': this.loop(statement.body, this.with(scope, statement.label)); return;
      case 'forNum': this.loop(statement.body, this.with(scope, statement.label).set(statement.varName.toUpperCase(), { components: null, role: 'read-only', nature: 'scalar' })); return;
      case 'forCursor': this.loop(statement.body, this.with(scope, statement.label).set(statement.varName.toUpperCase(), this.loopRecord(statement))); return;
      default:
    }
  }

  private branches(branches: readonly { readonly test: Expr; readonly body: readonly Stmt[] }[], otherwise: readonly Stmt[] | null, at: number | undefined, scope: SemanticScope, tested: boolean): void {
    for (const [index, branch] of branches.entries()) {
      if (!this.attempt(() => (tested ? this.condition(branch.test, scope) : this.expression(branch.test, scope)), at ?? 0, 'Statement', true)) {
        this.skip([...branches.slice(index).flatMap(({ body }) => body), ...(otherwise ?? [])]);
        return;
      }
      this.statements(branch.body, scope);
    }
    this.statements(otherwise ?? [], scope);
  }

  private skip(statements: readonly Stmt[]): void {
    for (const statement of statements) this.unread.add(statement);
  }

  private with(scope: SemanticScope, ...names: Array<string | null>): Map<string, DeclaredName> {
    const inner = new Map(scope);
    for (const name of names) if (name !== null) inner.set(name.toUpperCase(), OPAQUE_NAME);
    return inner;
  }

  private own(statement: Stmt, scope: SemanticScope): void {
    switch (statement.kind) {
      case 'assign': this.target(statement.target, scope); this.expression(statement.value, scope);
        if (statement.target.kind === 'ident') {
          const assigned = scope.get(statement.target.name.toUpperCase());
          if (assigned?.notNull === true && statement.value.kind === 'null' && statement.value.at !== undefined) throw new SemanticRefusal(ORACLE_ERRORS.PLS_00382, statement.value.at);
          this.expect(statement.value, assigned?.nature, scope);
        }
        if (statement.target.kind === 'index' && statement.target.base.kind === 'ident' && statement.value.kind === 'null' && statement.value.at !== undefined
          && scope.get(statement.target.base.name.toUpperCase())?.elementNotNull === true) throw new SemanticRefusal(ORACLE_ERRORS.PLS_00382, statement.value.at);
        return;
      case 'call':
        this.callee(statement.name.toUpperCase(), statement.offset, scope, true);
        this.ambiguous(statement.name.toUpperCase(), statement.args, statement.offset);
        for (const argument of statement.args) this.expression(argument.value, scope);
        this.arguments(statement.name.toUpperCase(), statement.offset, statement.args, 'statement', scope);
        return;
      case 'raise': if (statement.name !== null) this.exceptionName(statement.name.toUpperCase(), statement.nameAt, scope, false); return;
      case 'case': this.expression(statement.selector, scope); return;
      case 'while': this.condition(statement.cond, scope); return;
      case 'forNum': this.expression(statement.low, scope); this.expression(statement.high, scope); return;
      case 'exit': case 'continue':
        if (this.loops === 0 && statement.at !== undefined) throw new SemanticRefusal(ORACLE_ERRORS.PLS_00376, statement.at);
        if (statement.when !== null) this.condition(statement.when, scope); return;
      case 'return':
        if (statement.value !== null && !this.returnsValue && statement.at !== undefined) throw new SemanticRefusal(ORACLE_ERRORS.PLS_00372, statement.at);
        this.expression(statement.value, scope);
        this.expect(statement.value, this.returned, scope); return;
      case 'forCursor': if (statement.cursorName !== null) this.cursor(statement.cursorName, statement.cursorAt, scope, statement.args, statement.cursorAt); return;
      case 'open': this.cursor(statement.cursorName, statement.cursorAt, scope, statement.args, statement.at); return;
      case 'close': this.cursor(statement.cursorName, statement.cursorAt, scope); return;
      case 'fetch':
        this.cursor(statement.cursorName, statement.cursorAt, scope);
        for (const target of statement.intoTargets) this.target(target, scope); return;
      case 'selectInto': refuseFault(statement.refusal ?? null); return;
      default:
    }
  }

  private condition(test: Expr, scope: SemanticScope): void {
    this.expression(test, scope);
    this.expect(test, 'boolean', scope);
  }

  private expect(value: Expr | null, nature: Nature | undefined, scope: SemanticScope): void {
    if (!this.settings.packageMember) refuseFault(this.typing.expectNature(value, nature, scope));
  }

  private cursor(written: string, offset: number | undefined, scope: SemanticScope, args?: readonly CallArg[], missingAt?: number): void {
    const name = written.toUpperCase();
    if (offset === undefined || !PLAIN_NAME.test(name)) return;
    if (!scope.has(name)) throw undeclared(name, offset);
    this.requireUsable(name, offset, scope);
    const declaration = this.cursors.get(name);
    if (declaration === undefined || args === undefined) return;
    if (args.length > declaration.params.length) throw wrongArguments(name, offset);
    const missing = declaration.params.some((parameter, position) => parameter.init === null
      && !args.some((argument, given) => (argument.name === null ? given === position : argument.name.toUpperCase() === parameter.name.toUpperCase())));
    if (missing) throw wrongArguments(name, missingAt ?? offset);
  }

  private declares(name: string, scope: SemanticScope): boolean {
    return scope.has(name) || this.settings.known.has(name) || PSEUDO_NAMES.has(name) || !PLAIN_NAME.test(name) || this.settings.dictionary.namesCallable(name);
  }

  private qualifies(name: string): boolean {
    const { dictionary } = this.settings;
    return dictionary.namesQualifier(name) || dictionary.sequenceExists(null, name) || dictionary.columns(null, name) !== null;
  }

  private target(target: AssignTarget, scope: SemanticScope): void {
    if (target.kind === 'index') { this.target(target.base, scope); return; }
    if (target.kind === 'member') {
      if (target.object.kind === 'ident') this.memberTarget(target.object, target.name, target.at, scope);
      return;
    }
    if (target.at === undefined || !PLAIN_NAME.test(target.name)) return;
    const declared = scope.get(target.name);
    if (declared === undefined) throw undeclared(target.name, target.at);
    this.requireUsable(target.name, target.at, scope);
    if (declared.role === 'read-only') throw new SemanticRefusal(notATarget(writtenName(target.name)), target.at);
  }

  private memberTarget(object: Extract<AssignTarget, { kind: 'ident' }>, name: string, offset: number | undefined, scope: SemanticScope): void {
    if (object.at !== undefined) this.requireUsable(object.name, object.at, scope);
    this.component(object.name, name, offset, scope);
    if (object.at === undefined || offset === undefined || scope.has(object.name)) return;
    this.suppliedPackage(`${object.name}.${name}`, object.at, [], 'reference', scope);
    if (this.settings.dictionary.packageCallFault?.(object.name, name, [], 'statement') === 'not-a-procedure') throw new SemanticRefusal(notATarget(`${object.name}.${name}`), offset);
  }

  private component(record: string, name: string, offset: number | undefined, scope: SemanticScope): void {
    const components = scope.get(record)?.components ?? null;
    if (components !== null && offset !== undefined && !components.has(name)) throw missingComponent(name, offset);
  }

  private ambiguous(name: string, args: readonly CallArg[], offset: number | undefined): void {
    if (offset === undefined || !/^(?:SYS\.)?DBMS_SQL\.PARSE$/.test(name)) return;
    const statement = args.find((argument, index) => (argument.name === null ? index === 1 : argument.name.toUpperCase() === 'STATEMENT'));
    if (args.length === 3 && statement?.value.kind === 'null') throw new SemanticRefusal(oracleError(ORACLE_ERRORS.PLS_00307, 'PARSE'), offset);
  }

  private requireExecutable(name: string, offset: number, scope: SemanticScope): void {
    if (scope.has(name.split('.')[0])) return;
    const invalid = name.includes('.') ? this.settings.dictionary.invalidPackage?.(name.slice(0, name.lastIndexOf('.'))) ?? null : null;
    if (invalid !== null) throw new SemanticRefusal(oracleError(ORACLE_ERRORS.PLS_00905, invalid), offset);
    const refused = this.settings.dictionary.refusedPackage?.(name) ?? null;
    if (refused !== null) throw undeclared(refused, offset);
  }

  private callee(name: string, offset: number | undefined, scope: SemanticScope, statement: boolean): void {
    if (offset === undefined || STANDALONE_CALLS.has(name)) return;
    const parts = name.split('.');
    this.requireUsable(parts[0], offset, scope);
    this.requireExecutable(name, offset, scope);
    if (parts.length === 2 && !scope.has(parts[0]) && this.packageLacks(parts[0], parts[1], scope)) throw missingComponent(parts[1], offset + parts[0].length + 1);
    if (statement && !scope.has(name) && (STANDARD_FUNCTIONS.has(name) || PSEUDO_NAMES.has(name) || name === 'DECODE')) throw new SemanticRefusal(oracleError(ORACLE_ERRORS.PLS_00221, name), offset);
    if (this.declares(parts[0], scope)) return;
    if (parts.length === 1) {
      if (!statement && SQL_ONLY_FUNCTIONS.has(name)) throw new SemanticRefusal(oracleError(ORACLE_ERRORS.PLS_00204, name), offset);
      if (statement || (!this.settings.packageMember && !STANDARD_FUNCTIONS.has(name) && !PUBLIC_TYPE_CONSTRUCTORS.has(name))) throw undeclared(name, offset);
      return;
    }
    if (!this.settings.packageMember && !this.qualifies(parts[0])) throw undeclared(name, offset);
  }

  private arguments(name: string, offset: number | undefined, given: readonly CallArg[], use: PackageUse, scope: SemanticScope): void {
    if (!this.settings.packageMember) refuseFault(this.typing.argumentFault(name, offset, given, scope));
    this.suppliedPackage(name, offset, given, use, scope);
    this.requirePositionalFirst(given);
    if (offset === undefined) return;
    const attributes = scope.has(name) ? undefined : this.settings.dictionary.objectAttributeCount?.(name);
    if (attributes !== undefined && given.length !== attributes) throw wrongArguments(name, offset);
    const own = name.startsWith(`${this.settings.ownPackage?.name}.`) ? name.slice(name.indexOf('.') + 1) : name;
    const formals: readonly FormalArgument[] | null = scope.has(own) ? scope.get(own)!.params ?? null : this.settings.dictionary.callModes?.(name, given) ?? null;
    const refused = given.flatMap((argument, index): LocatedText[] => {
      const formal = argument.name === null ? formals?.[index] : formals?.find(candidate => candidate.name.toUpperCase() === argument.name!.toUpperCase());
      if (formal?.type?.notNull === true && argument.value.kind === 'null' && argument.at !== undefined) return [{ text: ORACLE_ERRORS.PLS_00567, offset: argument.at }];
      if (formal === undefined || formal.mode === 'IN' || argument.at === undefined || this.assignable(argument.value, scope)) return [];
      const text = refusedTargetText(argument.value, PSEUDO_NAMES, argument.written);
      return text === null ? [] : [{ text: notATarget(text), offset: argument.name === null && argument.value.kind === 'member' ? argument.value.at ?? argument.at : argument.at }];
    });
    if (refused.length > 0) throw new SemanticRefusal(refused[0].text, refused[0].offset, ...refused.slice(1));
  }

  private requirePositionalFirst(given: readonly CallArg[]): void {
    const named = given.findIndex(argument => argument.name !== null);
    const late = named < 0 ? undefined : given.slice(named).find(argument => argument.name === null);
    if (late?.at !== undefined) throw new SemanticRefusal(ORACLE_ERRORS.PLS_00312, late.at);
  }

  private assignable(value: Expr, scope: SemanticScope): boolean {
    switch (value.kind) {
      case 'num': case 'str': case 'null': case 'unary': case 'binary': return false;
      case 'ident': return scope.has(value.name.toUpperCase()) ? scope.get(value.name.toUpperCase())!.role !== 'read-only' : !PSEUDO_NAMES.has(value.name.toUpperCase());
      case 'member':
        return value.object.kind !== 'ident' || scope.has(value.object.name.toUpperCase())
          || this.settings.dictionary.packageCallFault?.(value.object.name.toUpperCase(), value.name.toUpperCase(), [], 'statement') !== 'not-a-procedure';
      case 'call': return !STANDARD_FUNCTIONS.has(value.name.toUpperCase()) || scope.has(value.name.toUpperCase());
      default: return true;
    }
  }

  private suppliedPackage(written: string, offset: number | undefined, given: readonly CallArg[], use: PackageUse, scope: SemanticScope): void {
    const parts = written.split('.');
    if (offset === undefined || scope.has(parts[0])) return;
    const [packageName, member] = parts.slice(-NAMED_PARTS);
    if (member === undefined || (parts.length > NAMED_PARTS && parts[0] !== 'SYS') || parts.length > NAMED_PARTS + 1) return;
    const fault = this.settings.dictionary.packageCallFault?.(packageName, member, given.map(({ name, value }) => ({ name, text: value.kind === 'str' })), use) ?? null;
    if (fault === null) return;
    const memberAt = offset + written.length - member.length;
    if (fault === 'missing') throw missingComponent(member, memberAt);
    this.requirePositionalFirst(given);
    if (fault === 'not-a-function') throw new SemanticRefusal(oracleError(ORACLE_ERRORS.PLS_00224, `${packageName}.${member}`), memberAt);
    throw new SemanticRefusal(oracleError(FAULT_TEMPLATES[fault], member), use === 'reference' ? memberAt : offset);
  }

  private nestedMember(expression: Extract<Expr, { kind: 'member' }>, scope: SemanticScope): void {
    const { object } = expression;
    if (object.kind !== 'member') { this.expression(object, scope); return; }
    if (object.object.kind !== 'ident' || object.object.at === undefined || object.object.name.toUpperCase() !== 'SYS') return;
    this.suppliedPackage(`SYS.${object.name}.${expression.name}`.toUpperCase(), object.object.at, [], 'reference', scope);
  }

  private expression(expression: Expr | null | undefined, scope: SemanticScope): void {
    if (expression === null || expression === undefined || this.settings.packageMember) return;
    switch (expression.kind) {
      case 'ident':
        if (expression.at !== undefined) this.requireUsable(expression.name.toUpperCase(), expression.at, scope);
        if (expression.at !== undefined && !this.declares(expression.name.toUpperCase(), scope)) throw undeclared(expression.name.toUpperCase(), expression.at);
        return;
      case 'member': {
        if (expression.object.kind !== 'ident') { this.nestedMember(expression, scope); return; }
        const qualifier = expression.object.name.toUpperCase();
        if (expression.object.at !== undefined) this.requireUsable(qualifier, expression.object.at, scope);
        this.component(qualifier, expression.name, expression.at, scope);
        if (expression.object.at !== undefined) this.requireExecutable(`${qualifier}.${expression.name.toUpperCase()}`, expression.object.at, scope);
        if (expression.object.at !== undefined && !this.declares(qualifier, scope) && !this.qualifies(qualifier)) throw undeclared(`${qualifier}.${expression.name}`, expression.object.at);
        this.suppliedPackage(`${qualifier}.${expression.name.toUpperCase()}`, expression.object.at, [], 'reference', scope);
        return;
      }
      case 'call':
        this.callee(expression.name.toUpperCase(), expression.at, scope, false);
        for (const argument of expression.args) this.expression(argument.value, scope);
        this.arguments(expression.name.toUpperCase(), expression.at, expression.args, 'expression', scope);
        return;
      case 'index': this.expression(expression.collection, scope); this.expression(expression.index, scope); return;
      case 'unary': case 'isnull': this.expression(expression.operand, scope); refuseFault(this.typing.operandFault(expression, scope)); return;
      case 'binary': this.expression(expression.left, scope); this.expression(expression.right, scope); refuseFault(this.typing.operandFault(expression, scope)); return;
      case 'between': this.expression(expression.operand, scope); this.expression(expression.low, scope); this.expression(expression.high, scope); return;
      case 'in': this.expression(expression.operand, scope); for (const item of expression.list) this.expression(item, scope); return;
      case 'like': this.expression(expression.operand, scope); this.expression(expression.pattern, scope); this.expression(expression.escape, scope); return;
      case 'case':
        this.expression(expression.selector, scope);
        for (const branch of expression.whens) {
          if (expression.selector === null) this.condition(branch.when, scope); else this.expression(branch.when, scope);
          this.expression(branch.then, scope);
        }
        this.expression(expression.elseExpr, scope);
        return;
      default:
    }
  }
}

export function nestedStatements(statement: Stmt): Stmt[] {
  switch (statement.kind) {
    case 'if': return [...statement.branches.flatMap(branch => branch.body), ...(statement.elseBody ?? [])];
    case 'case': return [...statement.whens.flatMap(branch => branch.body), ...(statement.elseBody ?? [])];
    case 'loop': case 'while': case 'forNum': case 'forCursor': return statement.body;
    case 'block': return [...statement.body, ...statement.handlers.flatMap(handler => handler.body)];
    default: return [];
  }
}

const scopeOf = (declared: ReadonlySet<string>): SemanticScope => new Map([...declared].map(name => [name, OPAQUE_NAME]));

export function semanticReport(program: Block, declared: ReadonlySet<string>, settings: SemanticSettings): SemanticReport {
  return new SemanticNames(settings).report(program, scopeOf(declared));
}

export function signatureFailures(unit: SubprogramDecl, settings: SemanticSettings): readonly SemanticFailure[] {
  return new SemanticNames(settings).signatureFailures(unit, new Map());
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
