/**
 * OracleParser — SQL parser for Oracle dialect.
 *
 * Extends BaseParser with Oracle-specific syntax:
 *   - CONNECT BY / START WITH (hierarchical queries)
 *   - STARTUP / SHUTDOWN
 *   - ALTER SYSTEM / ALTER DATABASE
 *   - CREATE TABLESPACE
 *   - Oracle outer join (+)
 */

import { PLSQL_ROUTINES_OF_STANDARD, SQL_ONLY_FUNCTIONS, STANDARD_FUNCTIONS } from './plsql/standardFunctions';
import { TokenType } from '../engine/lexer/Token';
import { INVALID_TABLE_OPTION, MISSING_DIRECTORY_NAME, MISSING_OBJECT_NAME, MISSING_SYNONYM_NAME, MISSING_TABLE_NAME, MISSING_TABLESPACE_NAME, MISSING_TRIGGER_NAME } from '../engine/parser/BaseParser';
import { XmlCallParser } from './xml/XmlCallParser';
import { ParserError } from '../engine/parser/ParserError';
import { ORACLE_ERRORS } from './OracleConfig';
import { isSystemPrivilege } from './security/systemPrivileges';
import { PROFILE_RESOURCE_NAMES } from './security/ProfileLimitValidator';
import { oracleFailureAt } from './OracleFailure';
import { NATIVE_COLUMN_TYPES } from './metadata/NativeTypes';
import { CLUSTER_SIZE_LIMIT } from './clusters/ClusterRules';
import type {
  AlterClusterStatement, ClusterColumnDefinition, ColumnDefinition, CreateTableStatement, ClusterPlacement, ClusterTarget, CreateClusterStatement, DropClusterStatement, PhysicalAttributes, TruncateClusterStatement,
} from '../engine/parser/ASTNode';
import type { IntervalLiteralText, LiteralExpr, ViewConstraintChange, ViewConstraintTarget } from '../engine/parser/ASTNode';
import { takesExactlySeveralArguments } from './functions/functionArity';
import { readIntervalLiteral } from './functions/intervalLiteral';
import { parseSize } from './views/_fileSize';
import type {
  Statement, ConnectByClause, StartupStatement, ShutdownStatement,
  AlterSystemStatement, AlterDatabaseStatement, ParameterValueForm, SessionSetting,
  DatafileSpec, CreateTablespaceStatement, DropTablespaceStatement,
  MergeStatement, Expression, SetTransactionStatement,
  AuditStatement, NoauditStatement, CreateContextStatement, CreateControlFileStatement,
} from '../engine/parser/ASTNode';
import type { AlterTypeStatement, ExternalTableClause, MalformedType, NamedDirectory, TypeAlteration, TypeAttribute, TypeSize } from '../engine/parser/ASTNode';
import type { SourcePosition } from '../engine/lexer/Token';
import { AFTER_ATTRIBUTE_COMMA, AFTER_ATTRIBUTE_WORD, AFTER_OBJECT, AFTER_TYPE_CHANGE, AFTER_TYPE_PROPERTY, ATTRIBUTE_NAME } from './plsql/ExpectedSymbols';

const TYPES_REFUSED_IN_PRIVATE_TABLES: ReadonlySet<string> = new Set(['CLOB', 'NCLOB', 'BLOB', 'BFILE', 'XMLTYPE', 'ANYDATA']);
const SIZED_TYPES: ReadonlySet<string> = new Set(['VARCHAR2', 'VARCHAR', 'CHAR', 'CHARACTER', 'NVARCHAR2', 'NCHAR', 'RAW']);

const PARAMETER_VALUE_FORMS: ReadonlyMap<string, ParameterValueForm> = new Map([
  [TokenType.NUMBER_LITERAL, 'number'], [TokenType.STRING_LITERAL, 'string'], [TokenType.ARITHMETIC_OP, 'signed'],
]);

export const SESSION_TIMEOUT_NOT_INTEGER = 'TIMEOUT value is not an integer';
export const SESSION_TIMEOUT_NOT_NUMBER = 'TIMEOUT value is not a number';

const ALTER_SESSION_WORDS: ReadonlySet<string> = new Set([
  'PARALLEL', 'DML', 'DDL', 'QUERY', 'RESUMABLE', 'TIMEOUT', 'COMMIT', 'ROLLBACK', 'NOTHING', 'IN', 'PROCEDURE', 'GUARD', 'WITH', 'PRIMARY', 'SHARD', 'OPERATIONS',
]);
const CLUSTERED_TABLE_REFUSES: ReadonlySet<string> = new Set([
  'TABLESPACE', 'PCTFREE', 'PCTUSED', 'INITRANS', 'MAXTRANS', 'STORAGE', 'CACHE', 'NOCACHE', 'PARALLEL', 'NOPARALLEL', 'CLUSTER',
]);
const INDEX_REBUILD_WORDS: ReadonlySet<string> = new Set(['ONLINE', 'COMPUTE', 'STATISTICS']);
const EXTENT_OPTIONS: ReadonlySet<string> = new Set(['SIZE', 'DATAFILE', 'INSTANCE']);
const INDEX_SPACE_WORDS: ReadonlySet<string> = new Set(['COMPACT', 'CASCADE']);
const ALTER_SESSION_OPTIONS: ReadonlySet<string> = new Set(['ENABLE', 'DISABLE', 'FORCE', 'ADVISE', 'SYNC', 'SET', 'CLOSE']);

export const EXPLAINED_STATEMENT_MISSING = 'No statement to explain';
export const EXPLAINED_STATEMENT_REFUSED = 'A statement EXPLAIN PLAN does not take';
const EXPLAINED_VERBS: ReadonlySet<string> = new Set(['SELECT', 'WITH', '(', 'INSERT', 'UPDATE', 'DELETE', 'MERGE', 'CREATE', 'ALTER']);
export const NO_SESSION_PARAMETER = 'Nothing after ALTER SESSION SET';
export const FLUSH_GLOBAL_ALONE = 'Nothing after FLUSH GLOBAL';
const FLUSH_TARGETS: readonly string[] = ['SHARED_POOL', 'BUFFER_POOL', 'FLASH_CACHE', 'BUFFER_CACHE', 'GLOBAL', 'PASSWORDFILE_METADATA_CACHE', 'REDO'];
const BUFFER_POOLS: readonly string[] = ['DEFAULT', 'KEEP', 'RECYCLE', 'POOL_2K', 'POOL_4K', 'POOL_8K', 'POOL_16K', 'POOL_32K', 'ALL'];

const CONTROL_FILE_LIMITS = ['MAXLOGFILES', 'MAXLOGMEMBERS', 'MAXLOGHISTORY', 'MAXDATAFILES', 'MAXINSTANCES'] as const;
const LOG_FILE_UNITS = ['K', 'M', 'G'] as const;
const DEFAULT_LOG_FILE_BYTES = 104_857_600;

const TABLESPACE_CLAUSE_WORDS: ReadonlySet<string> = new Set([
  'MINIMUM', 'DEFAULT', 'STORAGE', 'TABLE', 'INDEX', 'COMPRESS', 'NOCOMPRESS', 'ROW', 'STORE', 'BASIC', 'ADVANCED', 'LOW', 'HIGH', 'INMEMORY', 'GROUP', 'TABLESPACE', 'RETENTION', 'GUARANTEE', 'NOGUARANTEE',
  'LOST', 'WRITE', 'PROTECTION', 'ENABLE', 'SUSPEND', 'INITIAL', 'NEXT', 'MINEXTENTS', 'MAXEXTENTS', 'PCTINCREASE', 'ENCRYPT', 'USING', 'LOCAL', 'SHARED', 'SMALLFILE', '(', ')', 'FOR', 'ALL', 'OPERATIONS', 'OLTP', 'QUERY', 'ARCHIVE', 'UNLIMITED',
]);

const DATAFILE_CLAUSES: ReadonlySet<string> = new Set(['ONLINE', 'OFFLINE', 'RESIZE', 'AUTOEXTEND', 'END', 'DROP', 'ENABLE', 'REMOVE', 'SUSPEND', 'ENCRYPT', 'DECRYPT']);

const NAMED_BY_STANDARD: ReadonlySet<string> = new Set(['REMAINDER', 'NANVL']);

export class OracleParser extends XmlCallParser {

  private parseViewConstraintChange(): ViewConstraintChange | null {
    if (this.matchKeyword('ADD')) {
      const grouped = this.match(TokenType.LPAREN);
      const constraint = this.parseViewConstraint();
      if (grouped) this.expect(TokenType.RPAREN);
      if (!this.atStatementEnd()) throw this.error(INVALID_TABLE_OPTION);
      return { kind: 'ADD', constraint };
    }
    const modifying = this.matchKeyword('MODIFY');
    if (!modifying && !this.matchKeyword('DROP')) return null;
    const target = this.parseViewConstraintTarget();
    const rely = modifying && (this.matchWord('RELY') ? true : this.matchWord('NORELY') ? false : this.refuseViewOption());
    if (!this.atStatementEnd()) throw this.error(INVALID_TABLE_OPTION);
    return modifying ? { kind: 'MODIFY', target, rely } : { kind: 'DROP', target };
  }

  private refuseViewOption(): never {
    throw this.error(INVALID_TABLE_OPTION);
  }

  private parseViewConstraintTarget(): ViewConstraintTarget {
    if (this.matchKeyword('CONSTRAINT')) return { name: this.expectIdentifier().toUpperCase() };
    if (this.matchKeyword('PRIMARY')) { this.expectKeyword('KEY'); return { key: 'PRIMARY' }; }
    if (!this.matchKeyword('UNIQUE')) throw this.error(INVALID_TABLE_OPTION);
    this.expect(TokenType.LPAREN);
    const columns = this.parseIdentifierList().map(column => column.toUpperCase());
    this.expect(TokenType.RPAREN);
    return { key: 'UNIQUE', columns };
  }

  protected override acceptsNamedArguments(routine: string): boolean {
    const name = routine.toUpperCase();
    const named = this.peekNext()?.type === TokenType.ASSOC_OP;
    if (named && NAMED_BY_STANDARD.has(name)) return true;
    if (named && takesExactlySeveralArguments(name)) throw oracleFailureAt(this.peekAt(-2)!.position.offset, ORACLE_ERRORS.ORA_00909);
    return !SQL_ONLY_FUNCTIONS.has(name) && (!STANDARD_FUNCTIONS.has(name) || PLSQL_ROUTINES_OF_STANDARD.has(name));
  }

  // ── PRIOR as unary operator ──────────────────────────────────────

  protected override parseUnary(): Expression {
    if (this.checkKeyword('PRIOR')) {
      const pos = this.current().position;
      this.advance();
      const operand = this.parseUnary();
      return { type: 'UnaryExpr', position: pos, operator: 'PRIOR', operand };
    }
    return super.parseUnary();
  }

  // ── CONNECT BY / START WITH ───────────────────────────────────────

  protected override parseConnectByClause(): ConnectByClause | null {
    const pos = this.current().position;

    if (this.matchKeyword('START')) {
      this.expectKeyword('WITH');
      const startWith = this.parseCondition();
      this.expectKeyword('CONNECT');
      this.expectKeyword('BY');
      const noCycle = this.matchKeyword('NOCYCLE');
      const condition = this.parseCondition();
      return { type: 'ConnectByClause', position: pos, condition, noCycle, startWith };
    }

    if (this.matchKeyword('CONNECT')) {
      this.expectKeyword('BY');
      const noCycle = this.matchKeyword('NOCYCLE');
      const condition = this.parseCondition();
      let startWith = undefined;
      if (this.matchKeyword('START')) {
        this.expectKeyword('WITH');
        startWith = this.parseCondition();
      }
      return { type: 'ConnectByClause', position: pos, condition, noCycle, startWith };
    }

    return null;
  }

  // ── Dialect-specific statements ───────────────────────────────────

  protected override parseDialectStatement(): Statement | null {
    const token = this.current();
    if (token.type !== TokenType.KEYWORD) return null;

    switch (token.value) {
      case 'STARTUP': return this.parseStartup();
      case 'SHUTDOWN': return this.parseShutdown();
      case 'MERGE': return this.parseMerge();
      case 'EXPLAIN': return this.parseExplainPlan();
      case 'AUDIT': return this.parseAudit();
      case 'NOAUDIT': return this.parseNoaudit();
      case 'ADMINISTER': return this.parseAdministerKeyManagement();
      case 'LOCK': return this.parseLockTable();
      case 'RENAME': return this.parseRename();
    }
    return null;
  }

  private parseRename(): import('../engine/parser/ASTNode').RenameStatement {
    const pos = this.current().position;
    this.expectKeyword('RENAME');
    let schema: string | undefined;
    let name = this.expectObjectName(MISSING_TABLE_NAME);
    if (this.match(TokenType.DOT)) { schema = name; name = this.expectObjectName(MISSING_TABLE_NAME); }
    this.expectKeyword('TO');
    const newName = this.expectObjectName(MISSING_TABLE_NAME);
    return { type: 'RenameStatement', position: pos, schema: schema?.toUpperCase(), name: name.toUpperCase(), newName: newName.toUpperCase() };
  }

  /**
   * `LOCK TABLE [schema.]table IN <mode> MODE [NOWAIT]`. The mode is a
   * one-to-three keyword phrase; we normalise it to the canonical
   * space-separated form so the executor can map it to a TM lock level.
   */
  private parseLockTable(): import('../engine/parser/ASTNode').LockTableStatement {
    const pos = this.current().position;
    this.expectKeyword('LOCK');
    this.expectKeyword('TABLE');
    let schema: string | undefined;
    let table = this.expectIdentifier();
    if (this.match(TokenType.DOT)) { schema = table; table = this.expectIdentifier(); }
    this.expectKeyword('IN');
    const words: string[] = [];
    while (!this.checkIdentifierOrKeyword('MODE') && !this.check(TokenType.EOF)) {
      words.push(this.expectIdentifierOrKeyword().toUpperCase());
    }
    const modeOffset = this.current().position.offset;
    this.expectIdentifierOrKeyword(); // MODE
    const nowait = this.checkIdentifierOrKeyword('NOWAIT');
    if (nowait) this.advance();
    const lockMode = this.normalizeLockMode(words.join(' '));
    return { type: 'LockTableStatement', position: pos, schema, table, lockMode: lockMode ?? 'INVALID', nowait, modeOffset };
  }

  private parseCreateFlashbackArchive(pos: SourcePosition): import('../engine/parser/ASTNode').CreateFlashbackArchiveStatement {
    this.expectWord('ARCHIVE');
    const isDefault = this.matchKeyword('DEFAULT');
    const name = this.expectIdentifier();
    this.expectKeyword('TABLESPACE');
    const tablespace = this.expectIdentifier();
    let quotaMb: number | null = null;
    if (this.matchKeyword('QUOTA')) {
      quotaMb = Number(this.expect(TokenType.NUMBER_LITERAL).value);
      this.matchWord('M');
    }
    let retentionDays = 0;
    if (this.matchWord('RETENTION')) {
      retentionDays = Number(this.expect(TokenType.NUMBER_LITERAL).value);
      if (this.matchWord('DAY') || this.matchWord('MONTH') || this.matchWord('YEAR')) { /* unit captured */ }
    }
    return { type: 'CreateFlashbackArchiveStatement', position: pos, name, isDefault, tablespace, quotaMb, retentionDays };
  }

  private parsePluggableDatabase(pos: SourcePosition, operation: 'CREATE' | 'DROP' | 'ALTER'): import('../engine/parser/ASTNode').PluggableDatabaseStatement {
    this.expectKeyword('DATABASE');
    const name = this.expectIdentifier();
    let openMode: 'READ ONLY' | 'READ WRITE' | undefined;
    let close = false;
    if (operation === 'ALTER') {
      if (this.matchWord('OPEN')) {
        if (this.matchWord('READ')) {
          if (this.matchWord('ONLY')) openMode = 'READ ONLY';
          else { this.matchWord('WRITE'); openMode = 'READ WRITE'; }
        } else {
          openMode = 'READ WRITE';
        }
      } else if (this.matchWord('CLOSE')) {
        close = true;
      }
    }
    while (!this.check(TokenType.SEMICOLON) && !this.check(TokenType.EOF)) this.advance();
    return { type: 'PluggableDatabaseStatement', position: pos, operation, name, openMode, close };
  }

  private parseCreateType(pos: SourcePosition, replace = false): import('../engine/parser/ASTNode').CreateTypeStatement {
    let schema: string | undefined;
    const sourceOffset = this.tokens[this.pos - 1].position.offset;
    const nameOffset = this.current().position.offset;
    let name = this.expectIdentifier();
    if (this.match(TokenType.DOT)) { schema = name; name = this.expectIdentifier(); }
    const force = this.matchWord('FORCE');
    const head = { type: 'CreateTypeStatement' as const, position: pos, schema, name, replace, force, nameOffset, sourceOffset };
    if (this.atStatementEnd()) return { ...head, form: 'object', attributes: [], forward: true };
    if (!this.matchKeyword('AS') && !this.matchKeyword('IS')) this.expectKeyword('AS');

    if (this.matchWord('VARRAY') || this.matchWord('VARYING')) {
      this.matchWord('ARRAY');
      let upperBound: number | null = null;
      if (this.match(TokenType.LPAREN)) {
        upperBound = Number(this.expect(TokenType.NUMBER_LITERAL).value);
        this.expect(TokenType.RPAREN);
      }
      this.expectWord('OF');
      return { ...head, ...this.parseElementType(), form: 'collection', collKind: 'VARRAY', upperBound };
    }
    if (this.matchWord('TABLE')) {
      this.expectWord('OF');
      return { ...head, ...this.parseElementType(), form: 'collection', collKind: 'TABLE', upperBound: null };
    }

    this.expectWord('OBJECT');
    const attributes: TypeAttribute[] = [];
    const stoppedAt = (expected: readonly string[]): import('../engine/parser/ASTNode').CreateTypeStatement => {
      const { value, position } = this.current();
      this.consumeRestOfStatement();
      return { ...head, form: 'object', attributes, malformed: { offset: position.offset, symbol: value === '' ? ';' : value, expected } };
    };
    if (this.atStatementEnd()) return stoppedAt(AFTER_OBJECT);
    this.expect(TokenType.LPAREN);
    if (!this.check(TokenType.RPAREN)) {
      do {
        if (this.check(TokenType.RPAREN)) return stoppedAt(AFTER_ATTRIBUTE_COMMA);
        if (this.isTypeMethodAhead()) { this.skipMember(); continue; }
        attributes.push(this.parseTypeAttribute());
      } while (this.match(TokenType.COMMA));
    }
    this.expect(TokenType.RPAREN);
    const finalType = !(this.matchWord('NOT') && this.matchWord('FINAL'));
    if (finalType) this.matchWord('FINAL');
    return { ...head, form: 'object', attributes, finalType };
  }

  private parseTypeAttribute(): TypeAttribute {
    const nameOffset = this.current().position.offset;
    const name = this.expectIdentifier().toUpperCase();
    return { name, nameOffset, ...this.parseAttributeType() };
  }

  private parseElementType(): { elemType: string; elemSize: TypeSize; elemOffset?: number; elemSizeOffset?: number } {
    const { typeName, typeOffset, sizeOffset, ...elemSize } = this.parseAttributeType();
    return { elemType: typeName, elemSize, elemOffset: typeOffset, elemSizeOffset: sizeOffset };
  }

  private parseAttributeType(): Omit<TypeAttribute, 'name'> {
    const typeOffset = this.current().position.offset;
    const start = this.pos;
    const { name, precision, scale, lengthUnit, written } = this.parseTypeSpec();
    const native = NATIVE_COLUMN_TYPES.has(name.toUpperCase());
    const typeName = (native ? name : (written ?? name).replace(/\(.*$/, '')).toUpperCase();
    const opening = this.tokens.slice(start, this.pos).find(token => token.type === TokenType.LPAREN);
    const size: TypeSize = SIZED_TYPES.has(typeName)
      ? { ...(precision === undefined ? {} : { length: precision, charUsed: lengthUnit === 'CHAR' ? 'C' : 'B' }) }
      : { ...(precision === undefined ? {} : { precision }), ...(scale === undefined ? {} : { scale }) };
    return { typeName, typeOffset, ...(opening === undefined ? {} : { sizeOffset: opening.position.offset + 1 }), ...size };
  }

  private malformedHere(expected: readonly string[], ignored = false): MalformedType {
    const { value, position } = this.current();
    const symbol = this.atStatementEnd() ? 'end-of-file' : value.toUpperCase();
    this.consumeRestOfStatement();
    return { offset: position.offset, symbol, expected, ...(ignored ? { ignored } : {}) };
  }

  private parseAlterType(pos: SourcePosition): AlterTypeStatement {
    const nameOffset = this.current().position.offset;
    let name = this.expectIdentifier();
    let schema: string | undefined;
    if (this.match(TokenType.DOT)) { schema = name.toUpperCase(); name = this.expectIdentifier(); }
    const alterations: TypeAlteration[] = [];
    const finished = (rest: Partial<AlterTypeStatement> = {}): AlterTypeStatement => ({ type: 'AlterTypeStatement', position: pos, schema, name: name.toUpperCase(), alterations, ...rest });
    if (this.atStatementEnd()) throw oracleFailureAt(nameOffset, ORACLE_ERRORS.ORA_00922);
    if (this.matchWord('REPLACE')) {
      const definition = this.parseReplacedType(pos, name);
      return finished({ alterations: [{ action: 'replace', definition }] });
    }
    do {
      const holds = !this.matchWord('NOT');
      if (this.matchWord('FINAL')) { alterations.push({ action: 'final', holds }); break; }
      if (this.matchWord('INSTANTIABLE')) { alterations.push({ action: 'instantiable', holds }); break; }
      const change = this.parseTypeChange();
      if ('expected' in change) return finished({ malformed: change });
      alterations.push(change);
    } while (this.match(TokenType.COMMA));
    if (this.check(TokenType.COMMA)) return finished({ malformed: this.malformedHere(AFTER_TYPE_PROPERTY, true) });
    return this.parseTypeDependents(finished);
  }

  private parseReplacedType(pos: SourcePosition, name: string): import('../engine/parser/ASTNode').CreateTypeStatement {
    if (!this.matchKeyword('AS') && !this.matchKeyword('IS')) this.refuseHere(ORACLE_ERRORS.ORA_00922);
    this.expectWord('OBJECT');
    this.expect(TokenType.LPAREN);
    const attributes: TypeAttribute[] = [];
    do {
      if (this.isTypeMethodAhead()) this.skipMember();
      else attributes.push(this.parseTypeAttribute());
    } while (this.match(TokenType.COMMA));
    this.expect(TokenType.RPAREN);
    this.consumeRestOfStatement();
    return { type: 'CreateTypeStatement', position: pos, name, form: 'object', attributes };
  }

  private parseTypeChange(): TypeAlteration | MalformedType {
    const action = this.matchWord('ADD') ? 'add' as const : this.matchWord('DROP') ? 'drop' as const : this.matchWord('MODIFY') ? 'modify' as const : this.refuseHere(ORACLE_ERRORS.ORA_00922);
    if (action === 'modify') {
      const offset = this.current().position.offset;
      if (this.matchWord('LIMIT')) return { action: 'limit', limit: Number(this.expect(TokenType.NUMBER_LITERAL).value), offset };
      if (this.matchWord('ELEMENT')) {
        this.expectWord('TYPE');
        return { action: 'element', element: { name: '', ...this.parseAttributeType() } };
      }
    } else if (this.isTypeMethodAhead()) {
      while (!this.atStatementEnd() && !this.check(TokenType.COMMA) && !this.checkIdentifierOrKeyword('CASCADE') && !this.checkIdentifierOrKeyword('INVALIDATE')) {
        if (this.match(TokenType.LPAREN)) { this.skipMemberArguments(); continue; }
        this.advance();
      }
      return { action: 'method' };
    }
    if (!this.matchWord('ATTRIBUTE')) return this.malformedHere(action === 'modify' ? ['attribute'] : AFTER_TYPE_CHANGE);
    const several = this.match(TokenType.LPAREN);
    if (this.atStatementEnd()) return this.malformedHere(several ? ATTRIBUTE_NAME : AFTER_ATTRIBUTE_WORD);
    const names: string[] = [];
    const attributes: TypeAttribute[] = [];
    do {
      if (action === 'drop') names.push(this.expectIdentifier().toUpperCase());
      else attributes.push(this.parseTypeAttribute());
    } while (several && this.match(TokenType.COMMA));
    if (several) this.expect(TokenType.RPAREN);
    return action === 'drop' ? { action, names } : { action, attributes };
  }

  private skipMemberArguments(): void {
    this.skipToClosing();
    this.expect(TokenType.RPAREN);
  }

  private skipToClosing(): void {
    let depth = 0;
    while (!this.check(TokenType.EOF)) {
      if (this.check(TokenType.LPAREN)) depth++;
      if (this.check(TokenType.RPAREN) && depth-- === 0) return;
      this.advance();
    }
  }

  private parseTypeDependents(finished: (rest?: Partial<AlterTypeStatement>) => AlterTypeStatement): AlterTypeStatement {
    if (this.matchWord('NOT')) return finished({ malformed: this.malformedHere(['null']) });
    const dependents = this.matchWord('INVALIDATE') ? 'invalidate' as const : this.matchWord('CASCADE') ? 'cascade' as const : undefined;
    let convertsToSubstitutable = false;
    if (dependents === 'cascade') {
      if (this.matchWord('CONVERT')) { this.expectWord('TO'); this.expectWord('SUBSTITUTABLE'); convertsToSubstitutable = true; }
      else if (this.matchWord('NOT') || this.checkIdentifierOrKeyword('INCLUDING')) { this.expectWord('INCLUDING'); this.expectWord('TABLE'); this.expectWord('DATA'); }
      this.matchWord('FORCE');
    }
    if (!this.atStatementEnd()) this.refuseHere(ORACLE_ERRORS.ORA_00922);
    return finished({ ...(dependents === undefined ? {} : { dependents }), ...(convertsToSubstitutable ? { convertsToSubstitutable } : {}) });
  }

  private isTypeMethodAhead(): boolean {
    for (const w of ['MEMBER', 'STATIC', 'MAP', 'ORDER', 'CONSTRUCTOR', 'OVERRIDING', 'FINAL', 'NOT']) {
      if (this.checkIdentifierOrKeyword(w)) return true;
    }
    return false;
  }

  private skipMember(): void {
    let depth = 0;
    while (!this.check(TokenType.EOF)) {
      if (this.check(TokenType.LPAREN)) depth++;
      else if (this.check(TokenType.RPAREN)) { if (depth === 0) break; depth--; }
      else if (depth === 0 && this.check(TokenType.COMMA)) break;
      this.advance();
    }
  }

  private parseAlterCompile(pos: SourcePosition): import('../engine/parser/ASTNode').AlterCompileStatement {
    const isPublic = this.checkIdentifierOrKeyword('PUBLIC');
    if (isPublic) this.advance();
    const objectKind = this.advance().value.toUpperCase() as import('../engine/parser/ASTNode').AlterCompileStatement['objectKind'];
    let name = this.expectIdentifier();
    let schema: string | undefined;
    if (this.match(TokenType.DOT)) { schema = name; name = this.expectIdentifier(); }
    let part: 'SPECIFICATION' | 'BODY' | 'PACKAGE' | undefined;
    if (this.matchWord('COMPILE')) part = this.parseCompileOptions();
    else if (!this.matchWord('EDITIONABLE') && !this.matchWord('NONEDITIONABLE')) this.refuseHere(ORACLE_ERRORS.ORA_00922);
    return { type: 'AlterCompileStatement', position: pos, objectKind, schema: schema?.toUpperCase(), name: name.toUpperCase(), part, ...(isPublic ? { isPublic } : {}) };
  }

  private recompilesType(): boolean {
    const name = this.tokens[this.pos + 2]?.type === TokenType.DOT ? 3 : 1;
    return this.tokens[this.pos + name + 1]?.value.toUpperCase() === 'COMPILE';
  }

  private parseCompileOptions(): 'SPECIFICATION' | 'BODY' | 'PACKAGE' | undefined {
    let part: 'SPECIFICATION' | 'BODY' | 'PACKAGE' | undefined;
    this.matchWord('DEBUG');
    for (const word of ['SPECIFICATION', 'BODY', 'PACKAGE'] as const) if (this.matchWord(word)) part = word;
    while (this.peekNext()?.value === '=') {
      this.advance();
      this.advance();
      this.advance();
    }
    if (this.matchWord('REUSE')) this.expectWord('SETTINGS');
    return part;
  }

  private parseAlterSession(pos: SourcePosition): import('../engine/parser/ASTNode').AlterSessionStatement {
    if (this.matchKeyword('CLOSE')) {
      this.matchKeyword('DATABASE');
      this.matchKeyword('LINK');
      const closeDbLink = this.expectIdentifierOrKeyword().toUpperCase();
      while (!this.check(TokenType.SEMICOLON) && !this.check(TokenType.EOF)) this.advance();
      return { type: 'AlterSessionStatement', position: pos, closeDbLink };
    }
    if (this.matchKeyword('SET')) {
      if (this.check(TokenType.EOF) || this.check(TokenType.SEMICOLON)) throw new ParserError(NO_SESSION_PARAMETER, pos);
      return { type: 'AlterSessionStatement', position: pos, settings: this.parseSessionSettings() };
    }
    const firstOption = this.current().value.toUpperCase();
    if (!ALTER_SESSION_OPTIONS.has(firstOption)) {
      this.consumeRestOfStatement();
      return { type: 'AlterSessionStatement', position: pos, invalidOption: true };
    }
    this.advance();
    const words = this.consumeOptions(ALTER_SESSION_WORDS);
    if (words[0] === 'RESUMABLE' && this.matchWord('NAME')) this.expectStringLiteralText();
    if (words.length === 0) this.refuseHere(ORACLE_ERRORS.ORA_00922);
    if (!this.atStatementEnd() && words.includes('PARALLEL')) throw oracleFailureAt(pos.offset, ORACLE_ERRORS.ORA_00922);
    return { type: 'AlterSessionStatement', position: pos };
  }

  private parseSessionSettings(): SessionSetting[] {
    const settings: SessionSetting[] = [];
    while (!this.atStatementEnd()) {
      const setting = this.parseSessionSetting();
      settings.push(setting);
      if (setting.nameIsWord === false || setting.value === undefined) break;
      if (setting.name === 'CONTAINER' && this.matchWord('SERVICE')) {
        this.matchOperator(TokenType.COMPARISON_OP, '=');
        if (!this.atStatementEnd()) this.advance();
      }
    }
    while (!this.atStatementEnd()) this.advance();
    return settings;
  }

  private parseSessionSetting(): SessionSetting {
    const written = this.advance();
    const nameIsQuoted = written.type === TokenType.QUOTED_IDENTIFIER;
    const setting: SessionSetting = {
      name: (nameIsQuoted ? written.value.replace(/"/g, '') : written.value).toUpperCase(), nameIsQuoted, nameOffset: written.position.offset,
      nameIsWord: nameIsQuoted || written.type === TokenType.IDENTIFIER || written.type === TokenType.KEYWORD,
    };
    if (setting.nameIsWord === false) return setting;
    const equalSign = this.matchOperator(TokenType.COMPARISON_OP, '=');
    const token = this.current();
    Object.assign(setting, { equalSign, valueOffset: token.position.offset });
    if (this.atStatementEnd()) return setting;
    this.advance();
    const words = [token.type === TokenType.STRING_LITERAL ? token.value.slice(1, -1).replace(/''/g, "'") : token.value.replace(/"/g, '').toUpperCase()];
    if (token.type === TokenType.ARITHMETIC_OP && this.check(TokenType.NUMBER_LITERAL)) words.push(this.advance().value);
    if (setting.name === 'ISOLATION_LEVEL' && words[0] === 'READ' && !this.atStatementEnd()) words.push(' ', this.advance().value.toUpperCase());
    return { ...setting, value: words.join(''), writtenAs: PARAMETER_VALUE_FORMS.get(token.type) ?? 'word' };
  }

  private normalizeLockMode(phrase: string): import('../engine/parser/ASTNode').LockTableStatement['lockMode'] | null {
    const p = phrase.replace(/\s+/g, ' ').trim();
    switch (p) {
      case 'ROW SHARE': return 'ROW SHARE';
      case 'SHARE UPDATE': return 'SHARE UPDATE';
      case 'ROW EXCLUSIVE': return 'ROW EXCLUSIVE';
      case 'SHARE': return 'SHARE';
      case 'SHARE ROW EXCLUSIVE': return 'SHARE ROW EXCLUSIVE';
      case 'EXCLUSIVE': return 'EXCLUSIVE';
      default: return null;
    }
  }

  /**
   * `ADMINISTER KEY MANAGEMENT <operation> …` — Transparent Data
   * Encryption administration. Real Oracle accepts a small grammar
   * built from CREATE / OPEN / CLOSE / SET / BACKUP / EXPORT / IMPORT
   * verbs operating on keystores and master keys. The parser captures
   * just enough to execute the operation; freeform clauses (e.g.
   * `WITH BACKUP`, `TO 'path'`) are surfaced on the AST node.
   */
  private parseAdministerKeyManagement(): import('../engine/parser/ASTNode').AdministerKeyManagementStatement {
    const pos = this.current().position;
    this.expectKeyword('ADMINISTER');
    this.expectIdentifierOrKeyword(); // KEY
    this.expectIdentifierOrKeyword(); // MANAGEMENT

    let operation: import('../engine/parser/ASTNode').AdministerKeyManagementStatement['operation'] = 'CREATE_KEYSTORE';
    let location: string | undefined;
    let toLocation: string | undefined;
    let password: string | undefined;
    let tag: string | undefined;
    let backupId: string | undefined;
    let withBackup = false;
    let newPassword: string | undefined;
    let forceKeystore = false;

    const peek = (): string => this.current().value.toUpperCase();

    if (this.matchKeyword('CREATE')) {
      if (this.matchKeyword('AUTO_LOGIN')) {
        this.expectKeyword('KEYSTORE');
        this.expectKeyword('FROM');
        this.expectKeyword('KEYSTORE');
        if (this.check(TokenType.STRING_LITERAL)) location = this.expectIdentifierOrString();
        operation = 'CREATE_AUTO_LOGIN_KEYSTORE';
      } else {
        this.matchKeyword('LOCAL');
        this.expectKeyword('KEYSTORE');
        if (this.check(TokenType.STRING_LITERAL)) location = this.expectIdentifierOrString();
        operation = 'CREATE_KEYSTORE';
      }
    } else if (this.matchKeyword('SET')) {
      if (this.matchKeyword('KEYSTORE')) {
        if (this.matchKeyword('OPEN')) operation = 'OPEN_KEYSTORE';
        else if (this.matchKeyword('CLOSE')) operation = 'CLOSE_KEYSTORE';
        else operation = 'OPEN_KEYSTORE';
      } else if (this.matchKeyword('KEY')) {
        operation = 'SET_KEY';
        if (this.matchKeyword('USING')) {
          this.expectKeyword('TAG');
          tag = this.expectIdentifierOrString();
        }
      }
    } else if (this.matchKeyword('ALTER')) {
      this.expectKeyword('KEYSTORE');
      this.expectKeyword('PASSWORD');
      operation = 'ALTER_PASSWORD';
    } else if (this.matchKeyword('BACKUP')) {
      this.expectKeyword('KEYSTORE');
      operation = 'BACKUP_KEYSTORE';
      if (this.matchKeyword('USING')) backupId = this.expectIdentifierOrString();
    } else if (this.matchKeyword('MERGE')) {
      this.expectKeyword('KEYSTORE');
      operation = 'MERGE_KEYSTORE';
      location = this.expectIdentifierOrString();
    } else if (this.matchKeyword('EXPORT')) {
      this.expectKeyword('KEYS');
      operation = 'EXPORT_KEYS';
    } else if (this.matchKeyword('IMPORT')) {
      this.expectKeyword('KEYS');
      operation = 'IMPORT_KEYS';
    }

    // Tail clauses: IDENTIFIED BY "<pwd>", TO '<path>', WITH BACKUP — order is free.
    while (!this.check(TokenType.SEMICOLON) && !this.check(TokenType.EOF)) {
      if (this.matchKeyword('IDENTIFIED')) {
        this.expectKeyword('BY');
        password = this.expectIdentifierOrString();
      } else if (this.matchKeyword('SET')) {
        newPassword = this.expectIdentifierOrString();
      } else if (this.matchKeyword('TO')) {
        toLocation = this.expectIdentifierOrString();
      } else if (this.matchKeyword('WITH')) {
        this.expectKeyword('BACKUP');
        withBackup = true;
      } else if (this.matchKeyword('USING')) {
        // Some variants place USING here (CREATE AUTO_LOGIN ... USING tag).
        if (peek() === 'TAG') { this.advance(); tag = this.expectIdentifierOrString(); }
        else backupId = this.expectIdentifierOrString();
      } else if (this.matchKeyword('FORCE')) {
        this.expectKeyword('KEYSTORE');
        forceKeystore = true;
      } else if (this.matchKeyword('CONTAINER')) {
        // Tolerated keyword chatter — consume the value if any.
        if (peek() === '=') this.advance();
        if (this.check(TokenType.IDENTIFIER) || this.check(TokenType.STRING_LITERAL)) this.advance();
      } else {
        // Unknown trailing token — swallow to keep the parser robust.
        this.advance();
      }
    }

    return {
      type: 'AdministerKeyManagementStatement', position: pos,
      operation, location, toLocation, password, newPassword, forceKeystore, tag, backupId, withBackup,
    };
  }

  // ── MERGE ────────────────────────────────────────────────────────

  private parseMerge(): MergeStatement {
    const pos = this.current().position;
    this.expectKeyword('MERGE');
    this.expectKeyword('INTO');

    // Target table
    const targetSchema = this.parseSchemaPrefix();
    const targetName = this.expectIdentifier();
    const targetAlias = this.parseOptionalAlias();
    const target = {
      type: 'TableRef' as const, position: pos,
      schema: targetSchema, name: targetName, alias: targetAlias,
    };

    this.expectKeyword('USING');
    let source: MergeStatement['source'];
    if (this.match(TokenType.LPAREN)) {
      const query = this.parseSelect();
      this.expect(TokenType.RPAREN);
      source = { type: 'SubqueryTableRef', position: pos, query, alias: this.parseOptionalAlias() ?? 'SOURCE' };
    } else {
      const sourceSchema = this.parseSchemaPrefix();
      const sourceName = this.expectIdentifier();
      const sourceAlias = this.parseOptionalAlias();
      source = { type: 'TableRef', position: pos, schema: sourceSchema, name: sourceName, alias: sourceAlias };
    }

    this.expectKeyword('ON');
    this.expect(TokenType.LPAREN);
    const on = this.parseExpression();
    this.expect(TokenType.RPAREN);

    let whenMatched: MergeStatement['whenMatched'];
    let whenNotMatched: MergeStatement['whenNotMatched'];
    if (!this.checkKeyword('WHEN')) this.expectKeyword('WHEN');

    // WHEN MATCHED / WHEN NOT MATCHED (in any order)
    for (let i = 0; i < 2; i++) {
      if (!this.checkKeyword('WHEN')) break;
      this.advance(); // WHEN
      if ((this.checkKeyword('MATCHED') && whenMatched !== undefined) || (this.checkKeyword('NOT') && whenNotMatched !== undefined)) throw this.error("Expected keyword 'WHEN'");

      if (this.matchKeyword('MATCHED')) {
        this.expectKeyword('THEN');
        this.expectKeyword('UPDATE');
        this.expectKeyword('SET');

        const assignments: import('../engine/parser/ASTNode').Assignment[] = [];
        do {
          const target = this.parseAssignmentTarget();
          this.expect(TokenType.COMPARISON_OP, '=');
          const value = this.parseExpression();
          assignments.push({ type: 'Assignment', ...target, value });
        } while (this.match(TokenType.COMMA));

        let matchedWhere: Expression | undefined;
        let deleteWhere: Expression | undefined;
        if (this.matchKeyword('WHERE')) matchedWhere = this.parseExpression();
        if (this.matchKeyword('DELETE')) {
          this.expectKeyword('WHERE');
          deleteWhere = this.parseExpression();
        }
        whenMatched = { assignments, where: matchedWhere, deleteWhere };
      } else if (this.matchKeyword('NOT')) {
        this.expectKeyword('MATCHED');
        this.expectKeyword('THEN');
        this.expectKeyword('INSERT');

        const columnTargets = this.match(TokenType.LPAREN) ? this.parseColumnTargets() : [];
        const columns = columnTargets.map(target => target.column);

        this.expectKeyword('VALUES');
        this.expect(TokenType.LPAREN);
        const values: Expression[] = [];
        do { values.push(this.parseExpression()); } while (this.match(TokenType.COMMA));
        this.expect(TokenType.RPAREN);

        let insertWhere: Expression | undefined;
        if (this.matchKeyword('WHERE')) insertWhere = this.parseExpression();
        whenNotMatched = { columns, columnTargets, values, where: insertWhere };
      }
    }

    return { type: 'MergeStatement', position: pos, target, source, on, whenMatched, whenNotMatched, errorLogging: this.parseErrorLoggingClause() ?? undefined };
  }

  private parseSchemaPrefix(): string | undefined {
    // Look ahead for schema.name pattern
    if ((this.check(TokenType.IDENTIFIER) || this.check(TokenType.QUOTED_IDENTIFIER) || this.check(TokenType.KEYWORD))
        && this.peekNext()?.type === TokenType.DOT) {
      const schema = this.expectIdentifier();
      this.advance(); // consume .
      return schema;
    }
    return undefined;
  }

  protected override intervalLiteral(position: LiteralExpr['position'], written: IntervalLiteralText): LiteralExpr {
    const { value, precision } = readIntervalLiteral(written, this.current().position.offset);
    return { type: 'Literal', position, dataType: 'interval', value, intervalPrecision: precision };
  }

  protected override foldUnquotedAlias(alias: string): string { return alias.toUpperCase(); }

  private parseFlushTarget(statementStart: SourcePosition): { parameter: string; value?: string } {
    const word = this.checkKeywordOrIdentifier() ? this.current().value.toUpperCase() : '';
    if (!FLUSH_TARGETS.includes(word)) throw new ParserError(`Missing ${FLUSH_TARGETS.join('/').replace('GLOBAL', 'GLOBAL CONTEXT').replace('/REDO', '')} keyword`, statementStart);
    this.advance();
    if (word === 'BUFFER_CACHE' || word === 'FLASH_CACHE') {
      if (!this.matchWord('LOCAL')) this.matchWord('GLOBAL');
    } else if (word === 'GLOBAL') {
      if (this.check(TokenType.EOF) || this.check(TokenType.SEMICOLON)) throw this.error(FLUSH_GLOBAL_ALONE);
      this.advance();
    } else if (word === 'BUFFER_POOL') {
      const pool = this.current().value.toUpperCase();
      if (!BUFFER_POOLS.includes(pool)) throw new ParserError(`Missing ${BUFFER_POOLS.join('/')} keyword`, statementStart);
      this.advance();
      return { parameter: word, value: pool };
    } else if (word === 'REDO') {
      this.expectKeyword('TO');
      const target = this.expectIdentifierOrString();
      if (this.matchWord('NO')) this.expectWord('CONFIRM');
      else if (!this.matchWord('CONFIRM')) return { parameter: word, value: target };
      this.expectWord('APPLY');
      return { parameter: word, value: target };
    }
    return { parameter: word };
  }

  private checkKeywordOrIdentifier(): boolean {
    return this.check(TokenType.KEYWORD) || this.check(TokenType.IDENTIFIER);
  }

  protected override parseOptionalAlias(): string | undefined {
    // Check for alias (optional AS keyword)
    if (this.checkKeyword('ON') || this.checkKeyword('USING') || this.checkKeyword('WHEN') ||
        this.check(TokenType.SEMICOLON) || this.check(TokenType.EOF) ||
        this.check(TokenType.LPAREN) || this.errorLoggingAhead()) {
      return undefined;
    }
    if (this.matchKeyword('AS')) {
      return this.expectIdentifier();
    }
    if (this.check(TokenType.IDENTIFIER) || this.check(TokenType.QUOTED_IDENTIFIER)) return this.expectIdentifier();
    return this.clauseWordUsedAsAlias();
  }

  private parseCreatePrivateTable(pos: SourcePosition): CreateTableStatement {
    if (this.peekNext()?.value.toUpperCase() !== 'TEMPORARY') this.refuseHere(ORACLE_ERRORS.ORA_00901);
    this.advance(); this.advance();
    if (!this.matchKeyword('TABLE')) this.refuseHere(ORACLE_ERRORS.ORA_00966);
    let schema: string | undefined;
    let name = this.expectObjectName(MISSING_TABLE_NAME);
    if (this.match(TokenType.DOT)) { schema = name; name = this.expectObjectName(MISSING_TABLE_NAME); }
    const fromQuery = this.createsTableFromQuery();
    const columns: ColumnDefinition[] = [];
    if (!fromQuery || this.check(TokenType.LPAREN)) {
      this.expect(TokenType.LPAREN);
      do columns.push(this.parsePrivateColumn(fromQuery)); while (this.match(TokenType.COMMA));
      this.expect(TokenType.RPAREN);
    }
    const table: CreateTableStatement = {
      type: 'CreateTableStatement', position: pos, schema, name, columns, constraints: [], temporary: true, onCommit: 'PRESERVE_ROWS', ...this.parsePrivateTableProperties(),
    };
    if (!fromQuery) return table;
    this.expectKeyword('AS');
    return { ...table, asSelect: this.parseSelect() };
  }

  private parsePrivateColumn(typedByQuery: boolean): ColumnDefinition {
    if (this.check(TokenType.RPAREN)) this.refuseHere(ORACLE_ERRORS.ORA_00904_UNNAMED);
    if (this.atTableConstraint()) {
      this.parseTableConstraint();
      this.refuseHere(ORACLE_ERRORS.ORA_14451);
    }
    const column = this.parseColumnDefinition(typedByQuery);
    if (column.virtual !== undefined) this.refuseHere(ORACLE_ERRORS.ORA_54010);
    const type = column.dataType.name.toUpperCase().replace(/\s*\(.*?\)/g, '');
    const storable = type === '' || (NATIVE_COLUMN_TYPES.has(type) && !TYPES_REFUSED_IN_PRIVATE_TABLES.has(type));
    if (!storable || column.constraints.length > 0 || column.defaultValue !== undefined || column.identity !== undefined) this.refuseHere(ORACLE_ERRORS.ORA_14451);
    return column;
  }

  private parsePrivateTableProperties(): { tablespace?: string; privateDefinition: 'DROP' | 'PRESERVE' } {
    let tablespace: string | undefined;
    let kept: 'DROP' | 'PRESERVE' | undefined;
    while (!this.atStatementEnd() && !this.isAsBeforeQuery(this.pos)) {
      if (this.matchKeyword('TABLESPACE')) { tablespace = this.expectIdentifier(); continue; }
      if (this.matchWord('CACHE') || this.matchWord('NOCACHE')) continue;
      if (this.matchWord('ORGANIZATION')) {
        if (this.checkKeyword('INDEX')) this.refuseHere(ORACLE_ERRORS.ORA_14458);
        this.refuseHere(ORACLE_ERRORS.ORA_14451);
      }
      if (kept !== undefined || !this.checkKeyword('ON')) this.refuseHere(ORACLE_ERRORS.ORA_00922);
      this.advance();
      this.expectWord('COMMIT');
      kept = this.matchWord('DROP') ? 'DROP' : this.matchWord('PRESERVE') ? 'PRESERVE' : this.refuseHere(ORACLE_ERRORS.ORA_00901);
      if (!this.matchWord('DEFINITION')) this.refuseHere(ORACLE_ERRORS.ORA_00905);
    }
    return { ...(tablespace === undefined ? {} : { tablespace }), privateDefinition: kept ?? 'DROP' };
  }

  protected override parseDialectCreate(pos: SourcePosition, orReplace: boolean): Statement | null {
    if (!orReplace && this.matchWord('CLUSTER')) return this.parseCreateCluster(pos);
    if (!orReplace && this.checkIdentifierOrKeyword('PRIVATE')) return this.parseCreatePrivateTable(pos);
    if (this.checkIdentifierOrKeyword('RESTORE') && this.peekNext()?.value.toUpperCase() === 'POINT') {
      this.advance(); this.advance();
      const name = this.expectIdentifier();
      let guarantee = false;
      let asOf: { kind: 'SCN' | 'TIMESTAMP'; expr: Expression } | undefined;
      if (this.matchKeyword('AS') || this.matchWord('AS')) {
        this.expectWord('OF');
        const kind = this.matchKeyword('TIMESTAMP') || this.matchWord('TIMESTAMP') ? 'TIMESTAMP' : 'SCN';
        if (kind === 'SCN' && !this.matchKeyword('SCN')) this.expectWord('SCN');
        asOf = { kind, expr: this.parseExpression() };
      }
      const preserve = this.matchWord('PRESERVE');
      if (!preserve && this.matchWord('GUARANTEE')) {
        this.expectWord('FLASHBACK');
        this.expectWord('DATABASE');
        guarantee = true;
      }
      return { type: 'CreateRestorePointStatement', position: pos, name, guarantee, preserve, asOf };
    }
    if (this.matchKeyword('FLASHBACK')) return this.parseCreateFlashbackArchive(pos);
    if (this.matchWord('PLUGGABLE')) return this.parsePluggableDatabase(pos, 'CREATE');
    if (this.matchKeyword('TYPE')) return this.parseCreateType(pos, orReplace);
    if (this.matchKeyword('TABLESPACE')) return this.parseCreateTablespace(pos);
    if (this.checkIdentifierOrKeyword('BIGFILE') || this.checkIdentifierOrKeyword('SMALLFILE')) {
      const bigfile = this.advance().value.toUpperCase() === 'BIGFILE';
      if (this.matchKeyword('TEMPORARY')) {
        this.expectKeyword('TABLESPACE');
        return this.parseCreateTablespace(pos, true, false, bigfile);
      }
      if (this.matchKeyword('UNDO')) {
        this.expectKeyword('TABLESPACE');
        return this.parseCreateTablespace(pos, false, true, bigfile);
      }
      this.expectKeyword('TABLESPACE');
      return this.parseCreateTablespace(pos, false, false, bigfile);
    }
    if (this.matchKeyword('TEMPORARY')) {
      this.expectKeyword('TABLESPACE');
      return this.parseCreateTablespace(pos, true);
    }
    if (this.matchKeyword('UNDO')) {
      this.expectKeyword('TABLESPACE');
      return this.parseCreateTablespace(pos, false, true);
    }
    if (this.matchKeyword('PFILE')) return this.parseCreatePfileOrSpfile(pos, 'PFILE');
    if (this.matchKeyword('SPFILE')) return this.parseCreatePfileOrSpfile(pos, 'SPFILE');
    if (this.matchWord('CONTROLFILE')) return this.parseCreateControlFile(pos);
    if (this.matchKeyword('DISKGROUP')) return this.parseCreateDiskgroup(pos);
    if (this.matchKeyword('TRIGGER')) return this.parseCreateTrigger(pos, orReplace);
    if (this.matchKeyword('SYNONYM')) return this.parseCreateSynonym(pos, orReplace, false);
    if (this.matchKeyword('PUBLIC')) {
      if (this.matchKeyword('SYNONYM')) return this.parseCreateSynonym(pos, orReplace, true);
      if (this.matchKeyword('DATABASE')) { this.expectKeyword('LINK'); return this.parseCreateDbLink(pos, true); }
    }
    if (this.matchKeyword('DATABASE')) { this.expectKeyword('LINK'); return this.parseCreateDbLink(pos, false); }
    if (this.matchKeyword('DIRECTORY')) return this.parseCreateDirectory(pos, orReplace);
    if (this.matchKeyword('CONTEXT')) return this.parseCreateContext(pos, orReplace);
    if (this.matchKeyword('MATERIALIZED')) {
      this.expectKeyword('VIEW');
      if (this.matchKeyword('LOG')) return this.parseCreateMviewLog(pos);
      return this.parseCreateMaterializedView(pos, orReplace);
    }
    if (this.matchKeyword('AUDIT')) {
      this.expectKeyword('POLICY');
      return this.parseCreateAuditPolicy(pos);
    }
    return null;
  }

  protected override parseDialectAlter(pos: SourcePosition): Statement | null {
    if (this.matchWord('CLUSTER')) return this.parseAlterCluster(pos);
    if (this.matchKeyword('AUDIT')) {
      this.expectKeyword('POLICY');
      return this.parseAlterAuditPolicy(pos);
    }
    if (this.matchWord('PLUGGABLE')) return this.parsePluggableDatabase(pos, 'ALTER');
    if (this.matchKeyword('SESSION')) return this.parseAlterSession(pos);
    if (this.checkIdentifierOrKeyword('TYPE') && !this.recompilesType()) { this.advance(); return this.parseAlterType(pos); }
    if (this.checkIdentifierOrKeyword('PROCEDURE') || this.checkIdentifierOrKeyword('FUNCTION') || this.checkIdentifierOrKeyword('PACKAGE') || this.checkIdentifierOrKeyword('SYNONYM') || this.checkIdentifierOrKeyword('TYPE')
      || (this.checkIdentifierOrKeyword('PUBLIC') && this.peekNext()?.value.toUpperCase() === 'SYNONYM')) {
      return this.parseAlterCompile(pos);
    }
    if (this.matchKeyword('SYSTEM')) return this.parseAlterSystem(pos);
    if (this.matchKeyword('DATABASE')) return this.parseAlterDatabase(pos);
    if (this.matchKeyword('TRIGGER')) {
      const schema = this.parseSchemaPrefix();
      const name = this.expectIdentifier();
      if (this.matchWord('COMPILE')) { this.parseCompileOptions(); return { type: 'AlterTriggerStatement', position: pos, schema, name, action: 'COMPILE' }; }
      if (this.matchWord('RENAME')) { this.expectKeyword('TO'); return { type: 'AlterTriggerStatement', position: pos, schema, name, action: 'RENAME', newName: this.expectIdentifier() }; }
      const action = this.matchWord('ENABLE') ? 'ENABLE' : this.matchWord('DISABLE') ? 'DISABLE' : null;
      if (action === null) throw this.error('Expected ENABLE, DISABLE, COMPILE or RENAME after ALTER TRIGGER');
      return { type: 'AlterTriggerStatement', position: pos, schema, name, action };
    }
    if (this.matchKeyword('SEQUENCE')) return this.parseAlterSequence(pos);
    if (this.matchKeyword('MATERIALIZED')) return this.parseAlterMaterializedView(pos);
    if (this.matchKeyword('VIEW')) {
      const schema = this.parseSchemaPrefix();
      const name = this.expectIdentifier();
      if (this.checkIdentifierOrKeyword('READ')) {
        this.consumeRestOfStatement();
        return { type: 'AlterViewStatement', position: pos, schema, name, editioningOnly: true };
      }
      const constraintChange = this.parseViewConstraintChange();
      if (constraintChange !== null) return { type: 'AlterViewStatement', position: pos, schema, name, constraintChange };
      if (!this.matchKeyword('COMPILE')) throw this.error(INVALID_TABLE_OPTION);
      return { type: 'AlterViewStatement', position: pos, schema, name };
    }
    if (this.matchKeyword('INDEX')) return this.parseAlterIndex(pos);
    if (this.matchKeyword('TABLESPACE')) return this.parseAlterTablespace(pos);
    if (this.matchKeyword('DISKGROUP')) return this.parseAlterDiskgroup(pos);
    return null;
  }

  /**
   * CREATE PFILE[=path] FROM SPFILE[=path]
   * CREATE PFILE[=path] FROM MEMORY
   * CREATE SPFILE[=path] FROM PFILE[=path]
   * CREATE SPFILE[=path] FROM MEMORY
   */
  private parseCreatePfileOrSpfile(
    pos: SourcePosition,
    target: 'PFILE' | 'SPFILE',
  ): import('../engine/parser/ASTNode').CreatePfileSpfileStatement {
    const readQuoted = (): string => {
      const raw = this.advance().value;
      return raw.startsWith("'") ? raw.slice(1, -1) : raw;
    };
    let outputPath: string | undefined;
    if (this.matchOperator(TokenType.COMPARISON_OP, '=')) outputPath = readQuoted();
    this.expectKeyword('FROM');
    let source: 'PFILE' | 'SPFILE' | 'MEMORY';
    let sourcePath: string | undefined;
    if (this.matchKeyword('MEMORY')) source = 'MEMORY';
    else if (this.matchKeyword('PFILE')) {
      source = 'PFILE';
      if (this.matchOperator(TokenType.COMPARISON_OP, '=')) sourcePath = readQuoted();
    } else {
      this.expectKeyword('SPFILE');
      source = 'SPFILE';
      if (this.matchOperator(TokenType.COMPARISON_OP, '=')) sourcePath = readQuoted();
    }
    return {
      type: 'CreatePfileSpfileStatement', position: pos,
      target, outputPath, source, sourcePath,
    };
  }

  private parseCreateControlFile(pos: SourcePosition): CreateControlFileStatement {
    this.matchWord('REUSE');
    const setsName = this.matchWord('SET');
    this.expectWord('DATABASE');
    const statement: CreateControlFileStatement = {
      type: 'CreateControlFileStatement', position: pos, database: this.expectIdentifier().toUpperCase(), setsName,
      resetlogs: false, archiveLogMode: false, redoGroups: [], datafiles: [],
    };
    while (!this.check(TokenType.SEMICOLON) && !this.check(TokenType.EOF)) this.parseControlFileClause(statement);
    return statement;
  }

  private parseControlFileClause(statement: CreateControlFileStatement): void {
    if (this.matchWord('RESETLOGS')) statement.resetlogs = true;
    else if (this.matchWord('NORESETLOGS')) statement.resetlogs = false;
    else if (this.matchWord('ARCHIVELOG')) statement.archiveLogMode = true;
    else if (this.matchWord('NOARCHIVELOG')) statement.archiveLogMode = false;
    else if (this.matchWord('FORCE')) this.expectWord('LOGGING');
    else if (this.matchWord('CHARACTER')) { this.expectWord('SET'); this.expectIdentifier(); }
    else if (this.matchWord('LOGFILE')) this.parseList(() => { statement.redoGroups.push(this.parseLogGroupClause(statement.redoGroups.length + 1)); });
    else if (this.matchWord('DATAFILE')) this.parseList(() => { statement.datafiles.push(this.expectStringLiteralText()); });
    else {
      if (!CONTROL_FILE_LIMITS.some((limit) => this.matchWord(limit))) throw this.error('Invalid CREATE CONTROLFILE clause');
      this.advance();
    }
  }

  private parseList(item: () => void): void {
    do { item(); } while (this.match(TokenType.COMMA));
  }

  private parseLogGroupClause(position: number): CreateControlFileStatement['redoGroups'][number] {
    const group = this.matchWord('GROUP') ? Number(this.advance().value) : position;
    const members: string[] = [];
    if (this.match(TokenType.LPAREN)) {
      this.parseList(() => { members.push(this.expectStringLiteralText()); });
      this.expect(TokenType.RPAREN);
    } else members.push(this.expectStringLiteralText());
    let sizeBytes = DEFAULT_LOG_FILE_BYTES;
    if (this.matchWord('SIZE')) sizeBytes = this.parseLogFileBytes();
    if (this.matchWord('BLOCKSIZE')) this.advance();
    this.matchWord('REUSE');
    return { group, members, sizeBytes };
  }

  protected override requireSpaceWord(word: string): void {
    if (!this.matchWord(word)) this.refuseHere(ORACLE_ERRORS.ORA_00905);
  }

  protected override parseExtentRequest(): { bytes?: number; file?: string } {
    const request: { bytes?: number; file?: string } = {};
    const written = new Set<string>();
    this.expect(TokenType.LPAREN);
    if (this.check(TokenType.RPAREN)) this.refuseHere(ORACLE_ERRORS.ORA_03282);
    while (!this.match(TokenType.RPAREN)) {
      const option = this.current().value.toUpperCase();
      if (!EXTENT_OPTIONS.has(option)) this.refuseHere(ORACLE_ERRORS.ORA_03281);
      if (written.has(option)) this.refuseHere(ORACLE_ERRORS.ORA_03278);
      written.add(option);
      this.advance();
      if (option === 'SIZE') request.bytes = this.parseExtentBytes();
      else if (option === 'DATAFILE') {
        if (!this.check(TokenType.STRING_LITERAL)) this.refuseHere(ORACLE_ERRORS.ORA_03280);
        request.file = this.expectStringLiteralText();
      } else this.expect(TokenType.NUMBER_LITERAL);
    }
    return request;
  }

  protected override parseExtentBytes(): number {
    if (!this.check(TokenType.NUMBER_LITERAL)) this.refuseHere(ORACLE_ERRORS.ORA_03277);
    return this.parseLogFileBytes();
  }

  private parseLogFileBytes(): number {
    const digits = this.advance().value;
    const unit = /^\d+$/.test(digits) ? LOG_FILE_UNITS.find((candidate) => this.matchWord(candidate)) ?? '' : '';
    return parseSize(`${digits}${unit}`);
  }

  // ── CREATE / ALTER / DROP DISKGROUP ──────────────────────────────

  private parseCreateDiskgroup(pos: SourcePosition): import('../engine/parser/ASTNode').CreateDiskgroupStatement {
    const name = this.expectIdentifier();
    let redundancy: 'EXTERNAL' | 'NORMAL' | 'HIGH' = 'EXTERNAL';
    if (this.matchKeyword('EXTERNAL')) { redundancy = 'EXTERNAL'; this.matchKeyword('REDUNDANCY'); }
    else if (this.matchKeyword('NORMAL')) { redundancy = 'NORMAL'; this.matchKeyword('REDUNDANCY'); }
    else if (this.matchKeyword('HIGH')) { redundancy = 'HIGH'; this.matchKeyword('REDUNDANCY'); }
    else if (this.matchKeyword('REDUNDANCY')) {
      const r = this.expectIdentifier().toUpperCase();
      if (r === 'EXTERNAL' || r === 'NORMAL' || r === 'HIGH') redundancy = r;
    }
    this.matchKeyword('DISK');
    const disks: { path: string; name?: string; sizeMb?: number }[] = [];
    do {
      disks.push(this.parseDiskSpec());
    } while (this.match(TokenType.COMMA));
    // Optional ATTRIBUTE clause / FAILGROUP — swallow.
    while (!this.check(TokenType.SEMICOLON) && !this.check(TokenType.EOF)) this.advance();
    return { type: 'CreateDiskgroupStatement', position: pos, name, redundancy, disks };
  }

  private parseDropDiskgroup(pos: SourcePosition): import('../engine/parser/ASTNode').DropDiskgroupStatement {
    const name = this.expectIdentifier();
    let includingContents = false;
    if (this.matchKeyword('INCLUDING')) { this.expectKeyword('CONTENTS'); includingContents = true; }
    if (this.matchKeyword('FORCE')) { this.matchKeyword('INCLUDING'); this.matchKeyword('CONTENTS'); includingContents = true; }
    return { type: 'DropDiskgroupStatement', position: pos, name, includingContents };
  }

  private parseAlterDiskgroup(pos: SourcePosition): import('../engine/parser/ASTNode').AlterDiskgroupStatement {
    type Action = import('../engine/parser/ASTNode').AlterDiskgroupAction;
    const name = this.expectIdentifier();
    let action: Action;
    if (this.matchKeyword('ADD')) {
      // ADD [FAILGROUP fg] DISK 'path' [NAME x] [SIZE n M] [, …]
      let failgroup: string | undefined;
      if (this.matchKeyword('FAILGROUP')) failgroup = this.expectIdentifier();
      this.expectKeyword('DISK');
      const disks: { path: string; name?: string; sizeMb?: number; failgroup?: string }[] = [];
      do {
        const d = this.parseDiskSpec();
        disks.push({ ...d, failgroup });
      } while (this.match(TokenType.COMMA));
      action = { kind: 'ADD_DISK', disks };
    } else if (this.matchKeyword('DROP')) {
      this.expectKeyword('DISK');
      const ids: string[] = [];
      do {
        if (this.check(TokenType.STRING_LITERAL)) {
          const raw = this.advance().value;
          ids.push(raw.slice(1, -1));
        } else {
          ids.push(this.expectIdentifier());
        }
      } while (this.match(TokenType.COMMA));
      action = { kind: 'DROP_DISK', identifiers: ids };
    } else if (this.matchKeyword('REBALANCE')) {
      let power: number | undefined;
      if (this.matchKeyword('POWER')) power = Number(this.advance().value);
      action = { kind: 'REBALANCE', power };
    } else if (this.matchKeyword('MOUNT')) {
      action = { kind: 'MOUNT' };
    } else if (this.matchKeyword('DISMOUNT')) {
      action = { kind: 'DISMOUNT' };
    } else {
      while (!this.check(TokenType.SEMICOLON) && !this.check(TokenType.EOF)) this.advance();
      action = { kind: 'REBALANCE' };
    }
    // Swallow optional trailing clauses (NOWAIT, WAIT, etc.)
    while (!this.check(TokenType.SEMICOLON) && !this.check(TokenType.EOF)) this.advance();
    return { type: 'AlterDiskgroupStatement', position: pos, name, action };
  }

  private parseDiskSpec(): { path: string; name?: string; sizeMb?: number } {
    let path = '';
    if (this.check(TokenType.STRING_LITERAL)) {
      const raw = this.advance().value;
      path = raw.slice(1, -1);
    } else {
      path = this.expectIdentifier();
    }
    let name: string | undefined;
    let sizeMb: number | undefined;
    // Use matchKeyword (which also matches non-reserved IDENTIFIER tokens)
    // in a loop until neither NAME nor SIZE is found.
    for (;;) {
      if (this.matchKeyword('NAME')) { name = this.expectIdentifier(); continue; }
      if (this.matchKeyword('SIZE')) {
        const n = Number(this.advance().value);
        let mult = 1;
        if (this.check(TokenType.IDENTIFIER) || this.check(TokenType.KEYWORD)) {
          const u = this.current().value.toUpperCase();
          if (u === 'M' || u === 'G' || u === 'K' || u === 'T') {
            this.advance();
            mult = u === 'K' ? 1 / 1024 : u === 'M' ? 1 : u === 'G' ? 1024 : 1024 * 1024;
          }
        }
        sizeMb = n * mult;
        continue;
      }
      break;
    }
    return { path, name, sizeMb };
  }

  private parseAlterTablespace(pos: SourcePosition): import('../engine/parser/ASTNode').AlterTablespaceStatement {
    const name = this.expectIdentifier();
    type Action = import('../engine/parser/ASTNode').AlterTablespaceAction;
    const action: Action = this.parseAlterTablespaceAction();
    return { type: 'AlterTablespaceStatement', position: pos, name, action };
  }

  private parseAlterTablespaceAction(): import('../engine/parser/ASTNode').AlterTablespaceAction {
    const readQuoted = (): string => {
      const raw = this.advance().value;
      return raw.startsWith("'") ? raw.slice(1, -1) : raw;
    };
    const readSize = (): string => {
      let s = this.advance().value;
      if (this.check(TokenType.IDENTIFIER)) s += this.advance().value;
      return s;
    };
    if (this.matchKeyword('ADD')) {
      const temporary = this.matchWord('TEMPFILE');
      if (!temporary) this.expectKeyword('DATAFILE');
      return { kind: 'ADD_DATAFILE', file: this.parseDatafileSpec(), temporary };
    }
    if (this.matchWord('RESIZE')) return { kind: 'RESIZE', size: readSize() };
    if (this.matchKeyword('AUTOEXTEND')) {
      let on: boolean;
      if (this.matchKeyword('ON')) on = true;
      else if (this.matchKeyword('OFF')) on = false;
      else throw this.error('Missing ON or OFF in AUTOEXTEND clause');
      let nextSize: string | undefined;
      let maxSize: string | undefined;
      for (;;) {
        if (this.matchKeyword('NEXT')) { nextSize = readSize(); continue; }
        if (this.matchKeyword('MAXSIZE')) { maxSize = this.matchKeyword('UNLIMITED') ? 'UNLIMITED' : readSize(); continue; }
        break;
      }
      return { kind: 'AUTOEXTEND', on, nextSize, maxSize };
    }
    if (this.matchKeyword('ONLINE')) return { kind: 'ONLINE' };
    if (this.matchKeyword('OFFLINE')) {
      let mode: 'NORMAL' | 'TEMPORARY' | 'IMMEDIATE' | undefined;
      if (this.matchKeyword('NORMAL')) mode = 'NORMAL';
      else if (this.matchKeyword('TEMPORARY')) mode = 'TEMPORARY';
      else if (this.matchKeyword('IMMEDIATE')) mode = 'IMMEDIATE';
      return { kind: 'OFFLINE', mode };
    }
    if (this.matchWord('TEMPFILE')) {
      if (this.matchKeyword('ONLINE')) return { kind: 'TEMPFILE_STATE', online: true };
      this.expectKeyword('OFFLINE');
      return { kind: 'TEMPFILE_STATE', online: false };
    }
    if (this.matchKeyword('READ')) {
      if (this.matchKeyword('ONLY')) return { kind: 'READ_ONLY' };
      if (this.matchKeyword('WRITE')) return { kind: 'READ_WRITE' };
    }
    if (this.matchKeyword('RENAME')) {
      if (this.matchKeyword('TO')) {
        const newName = this.expectIdentifier();
        return { kind: 'RENAME_TO', newName };
      }
      if (this.matchKeyword('DATAFILE')) {
        const oldPath = readQuoted();
        this.expectKeyword('TO');
        const newPath = readQuoted();
        return { kind: 'RENAME_DATAFILE', oldPath, newPath };
      }
    }
    if (this.matchKeyword('DROP')) {
      const temporary = this.matchWord('TEMPFILE');
      if (!temporary) this.expectKeyword('DATAFILE');
      const file = this.advance().value;
      return { kind: 'DROP_DATAFILE', file: file.startsWith("'") ? file.slice(1, -1) : Number.isInteger(Number(file)) ? Number(file) : file, temporary };
    }
    if (this.matchKeyword('BEGIN')) { this.expectKeyword('BACKUP'); return { kind: 'BEGIN_BACKUP' }; }
    if (this.matchKeyword('END')) { this.expectKeyword('BACKUP'); return { kind: 'END_BACKUP' }; }
    if (this.matchKeyword('NOLOGGING')) return { kind: 'NOLOGGING' };
    if (this.matchKeyword('LOGGING')) return { kind: 'LOGGING' };
    if (this.matchKeyword('FORCE')) { this.expectKeyword('LOGGING'); return { kind: 'FORCE_LOGGING' }; }
    if (this.matchKeyword('NO')) { this.expectKeyword('FORCE'); this.expectKeyword('LOGGING'); return { kind: 'NO_FORCE_LOGGING' }; }
    if (this.matchKeyword('FLASHBACK')) {
      if (this.matchKeyword('ON')) return { kind: 'FLASHBACK_ON' };
      if (this.matchKeyword('OFF')) return { kind: 'FLASHBACK_OFF' };
    }
    if (this.matchKeyword('SHRINK')) { this.matchKeyword('SPACE'); return { kind: 'SHRINK_SPACE' }; }
    if (this.matchKeyword('COALESCE')) return { kind: 'COALESCE' };
    if (this.matchWord('RETENTION')) {
      const guarantee = this.matchWord('GUARANTEE');
      if (!guarantee) this.expectWord('NOGUARANTEE');
      return { kind: 'RETENTION', guarantee };
    }
    if (this.matchKeyword('ENCRYPTION')) {
      if (!this.matchKeyword('ONLINE')) this.matchKeyword('OFFLINE');
      const algorithm = this.matchKeyword('USING') ? this.parseEncryptionAlgorithm() : undefined;
      const verb = this.matchWord('DECRYPT') ? 'DECRYPT' : this.matchWord('REKEY') ? 'REKEY' : (this.matchWord('ENCRYPT'), 'ENCRYPT');
      return { kind: 'ENCRYPTION', verb, algorithm };
    }
    if (this.checkKeyword('DEFAULT')) {
      while (!this.check(TokenType.SEMICOLON) && !this.check(TokenType.EOF)) this.advance();
      return { kind: 'DEFAULT_ATTRIBUTES' };
    }
    throw this.error('Invalid ALTER TABLESPACE option');
  }

  protected override parseDialectDrop(pos: SourcePosition): Statement | null {
    if (this.matchWord('CLUSTER')) return this.parseDropCluster(pos);
    if (this.checkIdentifierOrKeyword('RESTORE') && this.peekNext()?.value.toUpperCase() === 'POINT') {
      this.advance(); this.advance();
      return { type: 'DropRestorePointStatement', position: pos, name: this.expectIdentifier() };
    }
    if (this.matchKeyword('FLASHBACK')) {
      this.expectWord('ARCHIVE');
      const name = this.expectIdentifier();
      return { type: 'DropFlashbackArchiveStatement', position: pos, name } as import('../engine/parser/ASTNode').DropFlashbackArchiveStatement;
    }
    if (this.matchWord('PLUGGABLE')) return this.parsePluggableDatabase(pos, 'DROP');
    if (this.matchKeyword('AUDIT')) {
      this.expectKeyword('POLICY');
      const name = this.expectIdentifier().toUpperCase();
      return { type: 'DropAuditPolicyStatement', position: pos, name } as import('../engine/parser/ASTNode').DropAuditPolicyStatement;
    }
    if (this.matchKeyword('TABLESPACE')) return this.parseDropTablespace(pos);
    if (this.matchKeyword('DISKGROUP')) return this.parseDropDiskgroup(pos);
    if (this.matchKeyword('TRIGGER')) {
      const schema = this.parseSchemaPrefix();
      const name = this.expectIdentifier();
      return { type: 'DropTriggerStatement', position: pos, schema, name } as import('../engine/parser/ASTNode').DropTriggerStatement;
    }
    if (this.matchKeyword('SYNONYM')) {
      const schema = this.parseSynonymOwner();
      const name = this.expectObjectName(MISSING_SYNONYM_NAME);
      return { type: 'DropSynonymStatement', position: pos, isPublic: false, schema, name } as import('../engine/parser/ASTNode').DropSynonymStatement;
    }
    if (this.matchKeyword('PUBLIC')) {
      if (this.matchKeyword('SYNONYM')) {
        const name = this.expectIdentifier();
        return { type: 'DropSynonymStatement', position: pos, isPublic: true, name } as import('../engine/parser/ASTNode').DropSynonymStatement;
      }
      if (this.matchKeyword('DATABASE')) {
        this.expectKeyword('LINK');
        const name = this.expectIdentifier();
        return { type: 'DropDbLinkStatement', position: pos, isPublic: true, name };
      }
    }
    if (this.matchKeyword('DATABASE')) {
      this.expectKeyword('LINK');
      const name = this.expectIdentifier();
      return { type: 'DropDbLinkStatement', position: pos, isPublic: false, name };
    }
    if (this.matchKeyword('DIRECTORY')) {
      const name = this.expectIdentifier();
      return { type: 'DropDirectoryStatement', position: pos, name } as import('../engine/parser/ASTNode').DropDirectoryStatement;
    }
    if (this.matchKeyword('CONTEXT')) return { type: 'DropContextStatement', position: pos, namespace: this.parseContextNamespace() };
    if (this.matchKeyword('MATERIALIZED')) {
      this.expectKeyword('VIEW');
      if (this.matchKeyword('LOG')) {
        this.expectKeyword('ON');
        const schema = this.parseSchemaPrefix();
        const table = this.expectIdentifier();
        return { type: 'DropMviewLogStatement', position: pos, schema, table } as import('../engine/parser/ASTNode').DropMviewLogStatement;
      }
      const schema = this.parseSchemaPrefix();
      const name = this.expectIdentifier();
      return { type: 'DropMaterializedViewStatement', position: pos, schema, name };
    }
    return null;
  }

  // ── STARTUP ───────────────────────────────────────────────────────

  private parseStartup(): StartupStatement {
    const pos = this.current().position;
    this.expectKeyword('STARTUP');
    let mode: StartupStatement['mode'];
    let force = false;
    let restrict = false;
    let pfile: string | undefined;
    for (;;) {
      if (this.matchKeyword('FORCE')) force = true;
      else if (/^PFILE$/i.test(this.current().value)) pfile = this.parseStartupParameterFile();
      else if (this.matchKeyword('RESTRICT')) restrict = true;
      else if (this.matchKeyword('NOMOUNT')) mode = 'NOMOUNT';
      else if (this.matchKeyword('MOUNT') || this.matchKeyword('UPGRADE') || this.matchKeyword('DOWNGRADE')) mode = 'MOUNT';
      else if (!this.matchKeyword('OPEN')) break;
    }
    this.consumeRestOfStatement();
    return { type: 'StartupStatement', position: pos, mode, force, restrict, pfile };
  }

  private parseStartupParameterFile(): string {
    this.advance();
    if (this.current().value === '=') this.advance();
    let last = this.advance();
    if (last.type === TokenType.STRING_LITERAL) return last.value.slice(1, -1);
    let path = last.raw ?? last.value;
    while (!this.check(TokenType.EOF) && !this.check(TokenType.SEMICOLON) && this.current().position.offset === last.position.offset + (last.raw ?? last.value).length) {
      last = this.advance();
      path += last.raw ?? last.value;
    }
    return path;
  }

  // ── SHUTDOWN ──────────────────────────────────────────────────────

  private parseShutdown(): ShutdownStatement {
    const pos = this.current().position;
    this.expectKeyword('SHUTDOWN');
    let mode: ShutdownStatement['mode'];
    if (this.matchKeyword('IMMEDIATE')) mode = 'IMMEDIATE';
    else if (this.matchKeyword('ABORT')) mode = 'ABORT';
    else if (this.matchKeyword('TRANSACTIONAL')) mode = 'TRANSACTIONAL';
    else if (this.matchKeyword('NORMAL')) mode = 'NORMAL';
    return { type: 'ShutdownStatement', position: pos, mode };
  }

  // ── ALTER SYSTEM ──────────────────────────────────────────────────


  protected override parseGranteePasswords(granteeCount: number): string[] | undefined {
    const passwords = super.parseGranteePasswords(granteeCount);
    if (passwords === undefined) return undefined;
    if (passwords.length < granteeCount) throw this.error(ORACLE_ERRORS.ORA_00988);
    if (this.check(TokenType.COMMA)) throw this.error(ORACLE_ERRORS.ORA_00989);
    return passwords;
  }

  private parseSessionTerminationOption(): { immediate: boolean; noReplay: boolean; force: boolean } {
    const immediate = this.matchKeyword('IMMEDIATE');
    const noReplay = !immediate && this.matchKeyword('NOREPLAY');
    const force = !immediate && !noReplay && this.matchKeyword('FORCE');
    return { immediate, noReplay, force };
  }

  private parseSessionTerminationTimeout(): void {
    const keyword = this.current();
    if (!this.matchKeyword('TIMEOUT')) return;
    const value = this.current();
    if (value.type === TokenType.NUMBER_LITERAL && /^\d+$/.test(value.value)) { this.advance(); return; }
    if (value.type === TokenType.NUMBER_LITERAL) throw this.error(SESSION_TIMEOUT_NOT_INTEGER);
    if (value.type !== TokenType.EOF && value.type !== TokenType.SEMICOLON) throw this.error(SESSION_TIMEOUT_NOT_NUMBER);
    const last = keyword.value.length - 1;
    throw new ParserError(SESSION_TIMEOUT_NOT_NUMBER, { offset: keyword.position.offset + last, line: keyword.position.line, column: keyword.position.column + last });
  }
  private parseParameterValue(): string {
    if (this.check(TokenType.STRING_LITERAL)) return this.advance().value.slice(1, -1);
    if (this.check(TokenType.NUMBER_LITERAL)) {
      const digits = this.advance().value;
      return this.check(TokenType.IDENTIFIER) && /^[KMGT]$/i.test(this.current().value) ? digits + this.advance().value : digits;
    }
    const quoted = this.check(TokenType.QUOTED_IDENTIFIER);
    const word = this.expectIdentifier();
    return quoted ? word : word.toUpperCase();
  }

  private isAssignedWord(word: string): boolean {
    return this.current().value.toUpperCase() === word && this.peekNext().type === TokenType.COMPARISON_OP;
  }

  private parseInstanceSid(): Pick<AlterSystemStatement, 'instanceSid' | 'misplacedSidOffset'> {
    this.advance();
    this.expect(TokenType.COMPARISON_OP, '=');
    if (this.check(TokenType.STRING_LITERAL)) return { instanceSid: this.expectStringLiteralText() };
    const misplacedSidOffset = this.current().position.offset;
    if (!this.atStatementEnd()) this.advance();
    return { misplacedSidOffset };
  }

  private parseAlterSystem(pos: SourcePosition): AlterSystemStatement {
    // ALTER SYSTEM SET param = value [SCOPE = ...]
    // ALTER SYSTEM FLUSH SHARED_POOL / BUFFER_CACHE
    // ALTER SYSTEM SWITCH LOGFILE
    // ALTER SYSTEM CHECKPOINT
    // ALTER SYSTEM ARCHIVE LOG {ALL|NEXT|CURRENT}
    // ALTER SYSTEM ENABLE/DISABLE RESTRICTED SESSION
    if (this.matchKeyword('SET')) {
      const parameter = this.expectIdentifier();
      // ALTER SYSTEM SET EVENTS '…'  — the EVENTS variant accepts a
      // bare string literal (no `=`).
      if (parameter.toUpperCase() === 'EVENTS' && this.check(TokenType.STRING_LITERAL)) {
        const raw = this.advance().value;
        const value = raw.slice(1, -1);
        this.consumeRestOfStatement();
        return { type: 'AlterSystemStatement', position: pos, action: 'SET', parameter, value };
      }
      this.expect(TokenType.COMPARISON_OP, '=');
      const valueToken = this.current();
      if (valueToken.type === TokenType.ARITHMETIC_OP) this.advance();
      const values = [this.parseParameterValue()];
      while (this.match(TokenType.COMMA)) values.push(this.parseParameterValue());
      const value = values.join(', ');
      const optionsOffset = this.current().position.offset;
      let scope: AlterSystemStatement['scope'];
      let comment: string | undefined;
      let deferred: boolean | undefined;
      let instance: Pick<AlterSystemStatement, 'instanceSid' | 'misplacedSidOffset'> | undefined;
      for (;;) {
        if (comment === undefined && this.matchKeyword('COMMENT')) {
          this.expect(TokenType.COMPARISON_OP, '=');
          comment = this.expect(TokenType.STRING_LITERAL).value.slice(1, -1);
        } else if (scope === undefined && this.matchKeyword('SCOPE')) {
          this.expect(TokenType.COMPARISON_OP, '=');
          const s = this.expectIdentifier().toUpperCase();
          if (s === 'MEMORY' || s === 'SPFILE' || s === 'BOTH') scope = s;
        } else if (instance === undefined && this.isAssignedWord('SID')) instance = this.parseInstanceSid();
        else if (deferred === undefined && this.matchWord('DEFERRED')) deferred = scope === undefined;
        else break;
      }
      return { type: 'AlterSystemStatement', position: pos, action: 'SET', parameter, value, scope, deferred, valueOffset: valueToken.position.offset, optionsOffset, writtenAs: PARAMETER_VALUE_FORMS.get(valueToken.type) ?? 'word', ...(comment === undefined ? {} : { comment }), ...instance };
    }
    if (this.matchKeyword('FLUSH')) {
      return { type: 'AlterSystemStatement', position: pos, action: 'FLUSH', ...this.parseFlushTarget(pos) };
    }
    if (this.matchKeyword('SWITCH')) {
      this.expectKeyword('LOGFILE');
      return { type: 'AlterSystemStatement', position: pos, action: 'SWITCH LOGFILE' };
    }
    if (this.matchKeyword('CHECKPOINT')) {
      // ALTER SYSTEM CHECKPOINT [GLOBAL | LOCAL] — both accepted.
      if (!this.matchKeyword('GLOBAL')) this.matchKeyword('LOCAL');
      return { type: 'AlterSystemStatement', position: pos, action: 'CHECKPOINT' };
    }
    if (this.matchKeyword('KILL')) {
      this.expectKeyword('SESSION');
      // Session ID string: 'sid,serial#'
      const raw = this.expect(TokenType.STRING_LITERAL).value;
      const sessionId = raw.slice(1, -1); // strip quotes
      const option = this.parseSessionTerminationOption();
      this.parseSessionTerminationTimeout();
      return { type: 'AlterSystemStatement', position: pos, action: 'KILL SESSION', sessionId, ...option };
    }
    if (this.matchKeyword('DISCONNECT')) {
      this.expectKeyword('SESSION');
      const raw = this.expect(TokenType.STRING_LITERAL).value;
      const sessionId = raw.slice(1, -1);
      const postTransaction = this.matchKeyword('POST_TRANSACTION');
      const option = this.parseSessionTerminationOption();
      this.parseSessionTerminationTimeout();
      return { type: 'AlterSystemStatement', position: pos, action: 'DISCONNECT SESSION', sessionId, postTransaction, ...option };
    }
    if (this.matchKeyword('ARCHIVE')) {
      this.expectKeyword('LOG');
      let target = 'NEXT';
      if (this.matchKeyword('ALL')) target = 'ALL';
      else if (this.matchKeyword('CURRENT')) target = 'CURRENT';
      else if (this.matchKeyword('NEXT')) target = 'NEXT';
      else if (this.matchKeyword('START')) target = 'START';
      else if (this.matchKeyword('STOP')) target = 'STOP';
      return { type: 'AlterSystemStatement', position: pos, action: 'ARCHIVE LOG', parameter: target };
    }
    if (this.matchKeyword('ENABLE')) {
      if (this.matchKeyword('RESTRICTED')) {
        this.matchKeyword('SESSION');
        return { type: 'AlterSystemStatement', position: pos, action: 'ENABLE RESTRICTED SESSION' };
      }
      return { type: 'AlterSystemStatement', position: pos, action: 'ENABLE' };
    }
    if (this.matchKeyword('DISABLE')) {
      if (this.matchKeyword('RESTRICTED')) {
        this.matchKeyword('SESSION');
        return { type: 'AlterSystemStatement', position: pos, action: 'DISABLE RESTRICTED SESSION' };
      }
      return { type: 'AlterSystemStatement', position: pos, action: 'DISABLE' };
    }
    if (this.matchKeyword('RESET')) {
      const parameter = this.expectIdentifier();
      let scope: AlterSystemStatement['scope'];
      if (this.matchKeyword('SCOPE')) {
        this.expect(TokenType.COMPARISON_OP, '=');
        const s = this.expectIdentifier().toUpperCase();
        if (s === 'MEMORY' || s === 'SPFILE' || s === 'BOTH') scope = s;
      }
      const instance = this.isAssignedWord('SID') ? this.parseInstanceSid() : {};
      return { type: 'AlterSystemStatement', position: pos, action: 'RESET', parameter, scope, ...instance };
    }
    // Fallback: consume remaining tokens as generic action
    let action = '';
    while (!this.check(TokenType.SEMICOLON) && !this.check(TokenType.EOF)) {
      action += this.advance().value + ' ';
    }
    return { type: 'AlterSystemStatement', position: pos, action: action.trim() || 'UNKNOWN' };
  }

  // ── ALTER DATABASE ────────────────────────────────────────────────

  private parseAlterDatabase(pos: SourcePosition): AlterDatabaseStatement {
    if (this.matchKeyword('OPEN')) {
      const readOnly = this.matchKeyword('READ') ? (this.expectKeyword('ONLY'), true) : false;
      const resetlogs = this.matchKeyword('RESETLOGS') ? 'RESETLOGS' : this.matchKeyword('NORESETLOGS') ? 'NORESETLOGS' : undefined;
      return { type: 'AlterDatabaseStatement', position: pos, action: 'OPEN', details: readOnly ? 'READ ONLY' : resetlogs };
    }
    if (this.matchKeyword('MOUNT')) {
      const standby = this.matchKeyword('STANDBY') ? (this.matchKeyword('DATABASE'), true) : false;
      return {
        type: 'AlterDatabaseStatement', position: pos, action: 'MOUNT',
        details: standby ? 'STANDBY' : undefined,
      };
    }
    if (this.matchKeyword('ARCHIVELOG')) {
      return { type: 'AlterDatabaseStatement', position: pos, action: 'ARCHIVELOG' };
    }
    if (this.matchKeyword('NOARCHIVELOG')) {
      return { type: 'AlterDatabaseStatement', position: pos, action: 'NOARCHIVELOG' };
    }
    if (this.checkIdentifierOrKeyword('MOVE')) return this.parseDatafileMove(pos);
    if (this.checkIdentifierOrKeyword('RENAME') && this.peekNext()?.value.toUpperCase() === 'FILE') return this.parseDatabaseFileRename(pos);
    if (this.checkIdentifierOrKeyword('DATAFILE') || this.checkIdentifierOrKeyword('TEMPFILE')) return this.parseDatabaseDatafile(pos);
    if (this.checkIdentifierOrKeyword('FLASHBACK')) return { type: 'AlterDatabaseStatement', position: pos, action: this.parseDatabaseFlashback() };
    if (this.checkIdentifierOrKeyword('RENAME')) return { type: 'AlterDatabaseStatement', position: pos, action: this.parseGlobalNameChange() };
    const defaultTablespace = this.parseDefaultTablespaceChange();
    if (defaultTablespace !== null) return { type: 'AlterDatabaseStatement', position: pos, action: defaultTablespace };
    let action = '';
    while (!this.check(TokenType.SEMICOLON) && !this.check(TokenType.EOF)) {
      action += this.advance().value + ' ';
    }
    return { type: 'AlterDatabaseStatement', position: pos, action: action.trim() };
  }

  private parseFileSize(): string {
    const digits = this.advance().value;
    return this.check(TokenType.IDENTIFIER) && /^[KMGTPE]$/i.test(this.current().value) ? digits + this.advance().value : digits;
  }

  private parseFileExtension(): string {
    if (this.matchKeyword('OFF')) {
      if (!this.atStatementEnd()) this.refuseHere(ORACLE_ERRORS.ORA_00900);
      return ' OFF';
    }
    if (!this.matchKeyword('ON')) return this.atStatementEnd() ? '' : ` ${this.advance().value}`;
    let clause = ' ON';
    if (this.matchKeyword('NEXT')) clause += ` NEXT ${this.parseFileSize()}`;
    if (this.matchKeyword('MAXSIZE')) clause += ` MAXSIZE ${this.matchKeyword('UNLIMITED') ? 'UNLIMITED' : this.parseFileSize()}`;
    if (!this.atStatementEnd()) this.refuseHere(ORACLE_ERRORS.ORA_00900);
    return clause;
  }

  private parseDatabaseFlashback(): string {
    this.advance();
    if (this.matchKeyword('ON')) return 'FLASHBACK ON';
    if (this.matchKeyword('OFF')) return 'FLASHBACK OFF';
    return this.refuseHere(ORACLE_ERRORS.ORA_38722);
  }

  private parseGlobalNameChange(): string {
    this.advance();
    if (!this.matchWord('GLOBAL_NAME')) this.refuseHere(ORACLE_ERRORS.ORA_02231);
    if (!this.matchWord('TO')) this.refuseHere(ORACLE_ERRORS.ORA_00946);
    const parts = [this.expectIdentifier()];
    while (this.match(TokenType.DOT)) parts.push(this.expectIdentifier());
    return `RENAME GLOBAL_NAME TO ${parts.join('.')}`;
  }

  private parseDefaultTablespaceChange(): string | null {
    if (!this.checkKeyword('DEFAULT') || this.peekNext()?.value.toUpperCase() === 'EDITION') return null;
    this.advance();
    if (!this.checkKeyword('TABLESPACE') && !this.checkKeyword('TEMPORARY')) this.refuseHere(ORACLE_ERRORS.ORA_02231);
    const temporary = this.matchKeyword('TEMPORARY') ? 'TEMPORARY ' : '';
    this.expectKeyword('TABLESPACE');
    return `DEFAULT ${temporary}TABLESPACE ${this.expectIdentifier()}`;
  }

  private parseDatabaseDatafile(pos: SourcePosition): AlterDatabaseStatement {
    const temporary = this.checkIdentifierOrKeyword('TEMPFILE');
    let action = this.advance().value;
    do action += `${/^(?:data|temp)file$/i.test(action) ? ' ' : ', '}${this.advance().value}`; while (this.match(TokenType.COMMA));
    if (!DATAFILE_CLAUSES.has(this.current().value.toUpperCase()) || (temporary && this.checkKeyword('END'))) this.refuseHere(ORACLE_ERRORS.ORA_01916);
    const switching = this.checkKeyword('ONLINE') || this.checkKeyword('OFFLINE');
    action += ` ${this.advance().value}`;
    if (switching) {
      if (this.matchKeyword('FOR')) action += ' FOR';
      if (this.checkKeyword('DROP')) action += ` ${this.advance().value}`;
      return { type: 'AlterDatabaseStatement', position: pos, action };
    }
    if (/ RESIZE$/i.test(action)) return { type: 'AlterDatabaseStatement', position: pos, action: `${action} ${this.parseFileSize()}` };
    if (/ AUTOEXTEND$/i.test(action)) return { type: 'AlterDatabaseStatement', position: pos, action: `${action}${this.parseFileExtension()}` };
    while (!this.atStatementEnd()) action += ` ${this.advance().value}`;
    return { type: 'AlterDatabaseStatement', position: pos, action };
  }

  protected override isSystemPrivilegeName(name: string): boolean { return isSystemPrivilege(name); }

  protected override enabledRoleName(): string {
    if (!this.check(TokenType.IDENTIFIER) && !this.check(TokenType.QUOTED_IDENTIFIER) && !this.check(TokenType.KEYWORD)) throw oracleFailureAt(this.current().position.offset, ORACLE_ERRORS.ORA_01937);
    return super.enabledRoleName();
  }

  protected override expectRolePassword(): void {
    if (!this.matchKeyword('BY')) throw oracleFailureAt(this.current().position.offset, ORACLE_ERRORS.ORA_00924);
  }

  protected override misplacedWithClause(offset: number): Error { return oracleFailureAt(offset, ORACLE_ERRORS.ORA_32034); }

  protected override missingPrivilege(): Error { return oracleFailureAt(this.current().position.offset, ORACLE_ERRORS.ORA_00990); }

  protected override requireProfileResource(name: string): void {
    if (!PROFILE_RESOURCE_NAMES.has(name)) this.refuseHere(ORACLE_ERRORS.ORA_02376);
  }

  protected override parseClusterOfIndex(unique: boolean, bitmap: boolean): ClusterTarget | undefined {
    if (!this.checkIdentifierOrKeyword('CLUSTER')) return undefined;
    if (unique) this.refuseHere(ORACLE_ERRORS.ORA_01715);
    if (bitmap) this.refuseHere(ORACLE_ERRORS.ORA_25111);
    this.advance();
    const target = this.parseClusterName(ORACLE_ERRORS.ORA_02227);
    if (this.check(TokenType.LPAREN)) this.refuseHere(ORACLE_ERRORS.ORA_02158);
    return target;
  }

  protected override parseClusterPlacement(afterOptions: boolean, indexOrganized: boolean): ClusterPlacement | undefined {
    if (!this.checkIdentifierOrKeyword('CLUSTER')) return undefined;
    if (indexOrganized) this.refuseHere(ORACLE_ERRORS.ORA_25192);
    if (afterOptions) this.refuseHere(ORACLE_ERRORS.ORA_01771);
    this.advance();
    const target = this.parseClusterName(ORACLE_ERRORS.ORA_00903);
    if (!this.match(TokenType.LPAREN)) this.refuseHere(ORACLE_ERRORS.ORA_00906);
    const columns: ClusterPlacement['columns'] = [];
    do { columns.push({ offset: this.current().position.offset, name: this.expectIdentifier() }); } while (this.match(TokenType.COMMA));
    this.expect(TokenType.RPAREN);
    return { ...target, columns };
  }

  protected override refuseOptionOfClusteredTable(): void {
    const word = this.current().value.toUpperCase();
    if (word === 'ORGANIZATION') this.refuseHere(ORACLE_ERRORS.ORA_64303);
    if (word === 'PARTITION') this.refuseHere(ORACLE_ERRORS.ORA_14026);
    if (word === 'LOGGING' || word === 'NOLOGGING') this.refuseHere(ORACLE_ERRORS.ORA_14106);
    if (CLUSTERED_TABLE_REFUSES.has(word)) this.refuseHere(ORACLE_ERRORS.ORA_01771);
  }

  private parseClusterName(missing: string): ClusterTarget {
    const nameHere = (): string => {
      if (!this.check(TokenType.IDENTIFIER) && !this.check(TokenType.QUOTED_IDENTIFIER) && !this.check(TokenType.KEYWORD)) this.refuseHere(missing);
      return this.expectIdentifier();
    };
    let nameOffset = this.current().position.offset;
    let name = nameHere();
    if (!this.match(TokenType.DOT)) return { name, nameOffset };
    const schema = name;
    nameOffset = this.current().position.offset;
    name = nameHere();
    return { schema, name, nameOffset };
  }

  private parseCreateCluster(pos: SourcePosition): CreateClusterStatement {
    const target = this.parseClusterName(ORACLE_ERRORS.ORA_00941);
    if (!this.match(TokenType.LPAREN)) this.refuseHere(ORACLE_ERRORS.ORA_00906);
    const columns: ClusterColumnDefinition[] = [];
    do { columns.push(this.parseClusterColumn()); } while (this.match(TokenType.COMMA));
    this.expect(TokenType.RPAREN);
    const statement: CreateClusterStatement = { type: 'CreateClusterStatement', position: pos, ...target, columns };
    const physical: PhysicalAttributes = {};
    let indexed = false;
    while (!this.atStatementEnd()) {
      if (this.checkIdentifierOrKeyword('INDEX')) {
        if (indexed) this.refuseHere(ORACLE_ERRORS.ORA_02462);
        if (statement.hashKeys !== undefined) this.refuseHere(ORACLE_ERRORS.ORA_02464);
        this.advance();
        indexed = true;
      } else if (this.matchWord('SIZE')) statement.size = this.parseClusterSize();
      else if (this.checkIdentifierOrKeyword('HASHKEYS') || this.checkIdentifierOrKeyword('SINGLE')) this.parseHashKeys(statement, indexed);
      else if (this.matchWord('HASH')) {
        this.expectWord('IS');
        statement.hashExpression = this.parseHashExpression();
      } else if (this.matchKeyword('TABLESPACE')) statement.tablespace = { offset: this.current().position.offset, name: this.expectIdentifier() };
      else if (this.checkIdentifierOrKeyword('LOGGING') || this.checkIdentifierOrKeyword('NOLOGGING') || !this.parsePhysicalAttribute(physical)) this.refuseHere(ORACLE_ERRORS.ORA_00922);
    }
    return Object.keys(physical).length > 0 ? { ...statement, physical } : statement;
  }

  private parseClusterColumn(): ClusterColumnDefinition {
    const position = this.current().position;
    if (this.check(TokenType.RPAREN)) this.refuseHere(ORACLE_ERRORS.ORA_00904_UNNAMED);
    const name = this.expectIdentifier();
    if (this.check(TokenType.RPAREN) || this.check(TokenType.COMMA)) this.refuseHere(ORACLE_ERRORS.ORA_00902);
    const dataType = this.parseTypeSpec();
    if (/^(?:N?VARCHAR2|RAW)$/i.test(dataType.name) && dataType.precision === undefined) this.refuseHere(ORACLE_ERRORS.ORA_00906);
    const sort = this.matchWord('SORT');
    if (this.checkKeyword('DEFAULT')) throw oracleFailureAt(position.offset, ORACLE_ERRORS.ORA_02254);
    if (['NOT', 'NULL', 'CONSTRAINT', 'PRIMARY', 'UNIQUE', 'CHECK', 'REFERENCES'].includes(this.current().value.toUpperCase())) throw oracleFailureAt(position.offset, ORACLE_ERRORS.ORA_02253);
    return { name, position, dataType, ...(sort ? { sort } : {}) };
  }

  private parseClusterSize(): number {
    const offset = this.current().position.offset;
    if (!this.check(TokenType.NUMBER_LITERAL)) this.refuseHere(ORACLE_ERRORS.ORA_02229);
    const bytes = this.parseLogFileBytes();
    if (bytes >= CLUSTER_SIZE_LIMIT) throw oracleFailureAt(offset, ORACLE_ERRORS.ORA_02229);
    return bytes;
  }

  private parseHashKeys(statement: CreateClusterStatement, indexed: boolean): void {
    if (this.matchWord('SINGLE')) {
      this.expectKeyword('TABLE');
      if (!this.checkIdentifierOrKeyword('HASHKEYS')) this.refuseHere(ORACLE_ERRORS.ORA_25135);
      statement.singleTable = true;
    }
    if (indexed) this.refuseHere(ORACLE_ERRORS.ORA_02464);
    this.advance();
    if (!this.check(TokenType.NUMBER_LITERAL)) this.refuseHere(ORACLE_ERRORS.ORA_02452);
    statement.hashKeys = Number(this.advance().value);
  }

  private parseHashExpression(): string {
    const start = this.pos;
    this.parseExpression();
    return this.writtenText(start, this.pos);
  }

  private parseAlterCluster(pos: SourcePosition): AlterClusterStatement {
    const statement: AlterClusterStatement = { type: 'AlterClusterStatement', position: pos, ...this.parseClusterName(ORACLE_ERRORS.ORA_02227) };
    if (this.atStatementEnd()) this.refuseHere(ORACLE_ERRORS.ORA_02144);
    const physical: PhysicalAttributes = {};
    while (!this.atStatementEnd()) {
      const space = this.parseSegmentSpaceChange();
      if (space !== undefined) statement.space = space;
      else if (this.matchWord('SIZE')) statement.size = this.parseClusterSize();
      else if (this.checkIdentifierOrKeyword('LOGGING') || this.checkIdentifierOrKeyword('NOLOGGING') || !this.parsePhysicalAttribute(physical)) this.refuseHere(ORACLE_ERRORS.ORA_02230);
    }
    return Object.keys(physical).length > 0 ? { ...statement, physical } : statement;
  }

  private parseDropCluster(pos: SourcePosition): DropClusterStatement {
    const statement: DropClusterStatement = { type: 'DropClusterStatement', position: pos, ...this.parseClusterName(ORACLE_ERRORS.ORA_02227) };
    if (this.matchKeyword('INCLUDING')) {
      if (!this.matchWord('TABLES')) this.refuseHere(ORACLE_ERRORS.ORA_02190);
      statement.includingTables = true;
      if (this.matchKeyword('CASCADE')) {
        this.expectKeyword('CONSTRAINTS');
        statement.cascadeConstraints = true;
      }
    }
    if (!this.atStatementEnd()) this.refuseHere(ORACLE_ERRORS.ORA_00905);
    return statement;
  }

  protected override parseTruncateCluster(pos: SourcePosition): TruncateClusterStatement | null {
    if (!this.matchWord('CLUSTER')) return null;
    const statement: TruncateClusterStatement = { type: 'TruncateClusterStatement', position: pos, ...this.parseClusterName(ORACLE_ERRORS.ORA_02227) };
    if (this.checkIdentifierOrKeyword('DROP') || this.checkIdentifierOrKeyword('REUSE')) {
      statement.reuseStorage = this.advance().value.toUpperCase() === 'REUSE';
      this.expectKeyword('STORAGE');
    }
    return statement;
  }

  protected override unknownTruncateOption(): Error {
    return oracleFailureAt(this.current().position.offset, ORACLE_ERRORS.ORA_03291);
  }

  private refuseHere(template: string, ...values: string[]): never {
    throw oracleFailureAt(this.current().position.offset, template, ...values);
  }

  private parseFileName(): string {
    if (!this.check(TokenType.STRING_LITERAL)) this.refuseHere(ORACLE_ERRORS.ORA_02236);
    return this.expectStringLiteralText();
  }

  private parseFileNames(): string[] {
    const names = [this.parseFileName()];
    while (this.match(TokenType.COMMA)) names.push(this.parseFileName());
    return names;
  }

  private parseDatafileMove(pos: SourcePosition): AlterDatabaseStatement {
    this.advance();
    if (!this.matchWord('DATAFILE')) this.refuseHere(ORACLE_ERRORS.ORA_00905);
    const file = this.check(TokenType.NUMBER_LITERAL) ? Number(this.advance().value) : this.parseFileName();
    const target = this.matchWord('TO') ? this.parseFileName() : undefined;
    const options = new Set<string>();
    while (!this.atStatementEnd()) {
      const word = this.current().value.toUpperCase();
      if ((word !== 'REUSE' && word !== 'KEEP') || options.has(word)) this.refuseHere(ORACLE_ERRORS.ORA_02231);
      options.add(word);
      this.advance();
    }
    return { type: 'AlterDatabaseStatement', position: pos, action: 'MOVE DATAFILE', datafileMove: { file, target, reuse: options.has('REUSE'), keep: options.has('KEEP') } };
  }

  private parseDatabaseFileRename(pos: SourcePosition): AlterDatabaseStatement {
    this.advance();
    this.advance();
    const sources = this.parseFileNames();
    if (!this.matchWord('TO')) this.refuseHere(ORACLE_ERRORS.ORA_00946);
    const targets = this.parseFileNames();
    if (sources.length !== targets.length) this.refuseHere(ORACLE_ERRORS.ORA_02238);
    this.consumeRestOfStatement();
    return { type: 'AlterDatabaseStatement', position: pos, action: 'RENAME FILE', fileRenames: sources.map((source, index): [string, string] => [source, targets[index]]) };
  }

  // ── CREATE TABLESPACE ─────────────────────────────────────────────

  private parseDatafileSpec(): DatafileSpec {
    const nameAt = this.current().position.offset;
    let path = '';
    let size = '';
    let autoextend: DatafileSpec['autoextend'];
    if (this.check(TokenType.STRING_LITERAL)) path = this.advance().value.slice(1, -1);
    if (this.matchKeyword('SIZE')) {
      size = this.advance().value;
      if (this.check(TokenType.IDENTIFIER)) size += this.advance().value;
    }
    const reuse = this.matchWord('REUSE');
    if (this.matchKeyword('AUTOEXTEND')) {
      if (this.matchKeyword('ON')) {
        let next: string | undefined;
        let maxSize: string | undefined;
        if (this.matchKeyword('NEXT')) {
          next = this.advance().value;
          if (this.check(TokenType.IDENTIFIER)) next += this.advance().value;
        }
        if (this.matchKeyword('MAXSIZE')) {
          if (this.matchKeyword('UNLIMITED')) maxSize = 'UNLIMITED';
          else {
            maxSize = this.advance().value;
            if (this.check(TokenType.IDENTIFIER)) maxSize += this.advance().value;
          }
        }
        autoextend = { on: true, next, maxSize };
      } else {
        this.matchKeyword('OFF');
        autoextend = { on: false };
      }
    }
    return { path, size, reuse, autoextend, nameAt };
  }

  private parseCreateTablespace(pos: SourcePosition, temporary: boolean = false, undo: boolean = false, bigfile?: boolean): CreateTablespaceStatement {
    const name = this.expectObjectName(MISSING_TABLESPACE_NAME);
    const fileKeyword = temporary ? 'TEMPFILE' : 'DATAFILE';
    const datafiles: DatafileSpec[] = [];
    if (this.matchKeyword(fileKeyword)) {
      do datafiles.push(this.parseDatafileSpec()); while (this.match(TokenType.COMMA));
    }

    // Parse trailing storage-attribute clauses so they reach the meta.
    let logging: boolean | undefined;
    let extentManagement: 'LOCAL' | 'DICTIONARY' | undefined;
    let segmentSpaceManagement: 'AUTO' | 'MANUAL' | undefined;
    let allocationType: 'SYSTEM' | 'UNIFORM' | 'USER' | undefined;
    let encrypted: boolean | undefined;
    let encryptionAlgorithm: import('../engine/parser/ASTNode').EncryptionAlgorithmName | undefined;
    let blockSize: string | undefined;
    let uniformSize: string | undefined;
    const unknownClause = temporary ? ORACLE_ERRORS.ORA_25139 : ORACLE_ERRORS.ORA_02180;
    let forceLogging: boolean | undefined;
    let offline: boolean | undefined;
    let flashbackOn: boolean | undefined;
    while (!this.check(TokenType.SEMICOLON) && !this.check(TokenType.EOF)) {
      if (this.matchWord('FORCE')) { this.expectKeyword('LOGGING'); forceLogging = true; continue; }
      if (this.matchWord('ONLINE')) { offline = false; continue; }
      if (this.matchWord('OFFLINE')) { offline = true; continue; }
      if (this.matchWord('FLASHBACK')) { flashbackOn = !this.matchWord('OFF'); if (flashbackOn) this.expectKeyword('ON'); continue; }
      if (this.matchKeyword('LOGGING')) { logging = true; continue; }
      if (this.matchKeyword('NOLOGGING')) { logging = false; continue; }
      if (this.matchKeyword('BLOCKSIZE')) {
        blockSize = this.advance().value;
        if (this.check(TokenType.IDENTIFIER)) blockSize += this.advance().value;
        continue;
      }
      if (this.matchKeyword('EXTENT')) {
        this.expectKeyword('MANAGEMENT');
        extentManagement = this.matchKeyword('DICTIONARY') ? 'DICTIONARY' : (this.matchKeyword('LOCAL'), 'LOCAL');
        continue;
      }
      if (/^(?:UNIFORM|AUTOALLOCATE)$/i.test(this.current().value)) {
        if (allocationType !== undefined) this.refuseHere(ORACLE_ERRORS.ORA_25145);
        allocationType = this.advance().value.toUpperCase() === 'UNIFORM' ? 'UNIFORM' : 'SYSTEM';
        if (allocationType === 'UNIFORM' && this.matchKeyword('SIZE')) { uniformSize = this.advance().value; if (this.check(TokenType.IDENTIFIER)) uniformSize += this.advance().value; }
        continue;
      }
      if (this.matchKeyword('SEGMENT')) {
        this.expectKeyword('SPACE'); this.expectKeyword('MANAGEMENT');
        segmentSpaceManagement = this.matchKeyword('MANUAL') ? 'MANUAL' : (this.matchKeyword('AUTO'), 'AUTO');
        continue;
      }
      if (this.matchKeyword('ENCRYPTION')) {
        encrypted = true;
        if (this.matchKeyword('USING')) encryptionAlgorithm = this.parseEncryptionAlgorithm();
        while (!this.check(TokenType.SEMICOLON) && !this.check(TokenType.EOF) && !this.checkKeyword('LOGGING') && !this.checkKeyword('NOLOGGING')) {
          this.advance();
        }
        continue;
      }
      if (!TABLESPACE_CLAUSE_WORDS.has(this.current().value.toUpperCase())) this.refuseHere(unknownClause);
      this.advance();
    }

    return {
      type: 'CreateTablespaceStatement', position: pos,
      name, temporary: temporary || undefined, undo: undo || undefined, endsAt: this.current().position.offset,
      datafiles, ...(uniformSize === undefined ? {} : { uniformSize }),
      logging, forceLogging, offline, flashbackOn, extentManagement, segmentSpaceManagement, allocationType, encrypted, encryptionAlgorithm, bigfile, blockSize,
    };
  }

  // ── DROP TABLESPACE ───────────────────────────────────────────────

  private parseDropTablespace(pos: SourcePosition): DropTablespaceStatement {
    const name = this.expectIdentifier();
    let includeContents = false;
    let includeDatafiles = false;
    if (this.matchKeyword('INCLUDING')) {
      this.expectKeyword('CONTENTS');
      includeContents = true;
      if (this.matchKeyword('AND')) {
        this.expectKeyword('DATAFILES');
        includeDatafiles = true;
      }
    }
    // Optional trailing CASCADE CONSTRAINTS — accepted, no effect in the simulator.
    if (this.matchKeyword('CASCADE')) {
      this.matchKeyword('CONSTRAINTS');
    }
    // KEEP DATAFILES (Oracle 12c+) — accepted for symmetry.
    if (this.matchKeyword('KEEP')) {
      this.matchKeyword('DATAFILES');
    }
    return {
      type: 'DropTablespaceStatement', position: pos, name,
      includeContents: includeContents || undefined,
      includeDatafiles: includeDatafiles || undefined,
    };
  }

  // ── CREATE TRIGGER ─────────────────────────────────────────────────

  private parseCreateTrigger(pos: import('../engine/lexer/Token').SourcePosition, orReplace?: boolean): import('../engine/parser/ASTNode').CreateTriggerStatement {
    const schema = this.parseSchemaPrefix();
    const name = this.expectObjectName(MISSING_TRIGGER_NAME);

    // Timing: BEFORE | AFTER | INSTEAD OF
    let timing: 'BEFORE' | 'AFTER' | 'INSTEAD OF';
    if (this.matchKeyword('BEFORE')) {
      timing = 'BEFORE';
    } else if (this.matchKeyword('AFTER')) {
      timing = 'AFTER';
    } else if (this.matchKeyword('INSTEAD')) {
      this.expectKeyword('OF');
      timing = 'INSTEAD OF';
    } else {
      throw this.error('Expected BEFORE, AFTER, or INSTEAD OF');
    }

    // Events: INSERT | UPDATE | DELETE (separated by OR)
    const events: Array<'INSERT' | 'UPDATE' | 'DELETE'> = [];
    do {
      if (this.matchKeyword('INSERT')) events.push('INSERT');
      else if (this.matchKeyword('UPDATE')) events.push('UPDATE');
      else if (this.matchKeyword('DELETE')) events.push('DELETE');
      else throw this.error('Expected INSERT, UPDATE, or DELETE');
    } while (this.matchKeyword('OR'));

    // ON table
    this.expectKeyword('ON');
    const tableSchema = this.parseSchemaPrefix();
    const tableName = this.expectIdentifier();

    // Optional: FOR EACH ROW
    let forEachRow = false;
    if (this.matchKeyword('FOR')) {
      this.expectKeyword('EACH');
      this.expectKeyword('ROW');
      forEachRow = true;
    }

    let disabled = false;
    const follows: Array<{ schema?: string; name: string }> = [];
    for (;;) {
      if (this.matchWord('FOLLOWS')) {
        do {
          const followedSchema = this.parseSchemaPrefix();
          follows.push({ schema: followedSchema, name: this.expectIdentifier() });
        } while (this.match(TokenType.COMMA));
      }
      else if (this.matchWord('DISABLE')) disabled = true;
      else if (this.matchWord('ENABLE')) disabled = false;
      else break;
    }

    // Optional: WHEN (condition) - skip for now, consume as string
    let whenCondition: string | undefined;
    if (this.matchKeyword('WHEN')) {
      // Consume everything in parens
      this.expect(TokenType.LPAREN);
      let depth = 1;
      const parts: string[] = [];
      while (depth > 0 && !this.check(TokenType.EOF) && !this.check(TokenType.SEMICOLON)) {
        if (this.check(TokenType.LPAREN)) depth++;
        if (this.check(TokenType.RPAREN)) depth--;
        if (depth > 0) parts.push(this.advance().value);
        else this.advance(); // consume closing paren
      }
      whenCondition = parts.join(' ');
    }

    // Body: everything from BEGIN/DECLARE to END; (or just a single PL/SQL statement)
    // Consume all remaining tokens as body text
    const bodyParts: string[] = [];
    while (!this.check(TokenType.EOF) && !this.check(TokenType.SEMICOLON)) {
      bodyParts.push(this.advance().value);
    }
    const body = bodyParts.join(' ');

    return {
      type: 'CreateTriggerStatement', position: pos,
      orReplace, schema, name, timing, events,
      tableName, tableSchema,
      forEachRow, whenCondition, body, ...(disabled ? { disabled } : {}), ...(follows.length > 0 ? { follows } : {}),
    };
  }

  // ── EXPLAIN PLAN ──────────────────────────────────────────────────

  protected override parseExternalOrganization(temporary: boolean): ExternalTableClause {
    if (temporary) this.refuseHere(ORACLE_ERRORS.ORA_30658);
    this.advance();
    if (!this.match(TokenType.LPAREN)) this.refuseHere(ORACLE_ERRORS.ORA_00906);
    const clause: ExternalTableClause = {};
    if (this.matchWord('TYPE')) clause.driver = this.expectIdentifier().toUpperCase();
    this.parseExternalDefault(clause);
    this.parseExternalAccess(clause);
    this.parseExternalLocations(clause);
    if (!this.match(TokenType.RPAREN)) this.refuseHere(ORACLE_ERRORS.ORA_00907);
    return clause;
  }

  protected override parseExternalTableOption(clause: ExternalTableClause): boolean {
    if (this.parseRejectLimit(clause)) return true;
    if (this.matchWord('PARALLEL')) {
      this.match(TokenType.NUMBER_LITERAL);
      return true;
    }
    if (this.matchWord('NOPARALLEL') || this.matchWord('MONITORING') || this.matchWord('NOMONITORING')) return true;
    clause.unsupportedOption = true;
    return false;
  }

  protected override parseExternalAlteration(): ExternalTableClause | undefined {
    const clause: ExternalTableClause = {};
    const start = this.pos;
    while (this.parseRejectLimit(clause) || this.parseExternalDefault(clause) || this.parseExternalAccess(clause) || this.parseExternalLocations(clause)) continue;
    return this.pos === start ? undefined : clause;
  }

  private parseRejectLimit(clause: ExternalTableClause): boolean {
    if (!this.checkIdentifierOrKeyword('REJECT')) return false;
    this.advance();
    this.expectWord('LIMIT');
    if (this.matchWord('UNLIMITED')) clause.rejectLimit = 'UNLIMITED';
    else if (this.check(TokenType.NUMBER_LITERAL)) clause.rejectLimit = Number(this.advance().value);
    else this.refuseHere(ORACLE_ERRORS.ORA_30645);
    return true;
  }

  private parseExternalDefault(clause: ExternalTableClause): boolean {
    if (!this.checkIdentifierOrKeyword('DEFAULT') || this.peekNext()?.value.toUpperCase() !== 'DIRECTORY') return false;
    this.advance(); this.advance();
    clause.defaultDirectory = this.parseDirectoryName();
    return true;
  }

  private parseDirectoryName(): NamedDirectory {
    const { offset } = this.current().position;
    return { name: this.expectIdentifier().toUpperCase(), offset };
  }

  private parseExternalAccess(clause: ExternalTableClause): boolean {
    if (!this.checkIdentifierOrKeyword('ACCESS') || this.peekNext()?.value.toUpperCase() !== 'PARAMETERS') return false;
    this.advance(); this.advance();
    const opening = this.current();
    if (!this.match(TokenType.LPAREN)) this.refuseHere(ORACLE_ERRORS.ORA_00906);
    let depth = 1;
    while (!this.check(TokenType.EOF)) {
      const token = this.current();
      if (token.type === TokenType.LPAREN) depth += 1;
      else if (token.type === TokenType.RPAREN) depth -= 1;
      if (depth === 0) {
        clause.accessParameters = { start: opening.position.offset + 1, end: token.position.offset };
        this.advance();
        return true;
      }
      this.advance();
    }
    return this.refuseHere(ORACLE_ERRORS.ORA_00907);
  }

  private parseExternalLocations(clause: ExternalTableClause): boolean {
    if (!this.checkIdentifierOrKeyword('LOCATION')) return false;
    this.advance();
    if (!this.match(TokenType.LPAREN)) this.refuseHere(ORACLE_ERRORS.ORA_00906);
    const locations: NonNullable<ExternalTableClause['locations']> = [];
    do {
      const directory = this.check(TokenType.STRING_LITERAL) ? undefined : this.parseDirectoryName();
      if (directory !== undefined && this.current().value === ':') this.advance();
      if (!this.check(TokenType.STRING_LITERAL)) this.refuseHere(ORACLE_ERRORS.ORA_00905);
      locations.push({ ...(directory === undefined ? {} : { directory }), file: this.expectStringLiteralText() });
    } while (this.match(TokenType.COMMA));
    if (!this.match(TokenType.RPAREN)) this.refuseHere(ORACLE_ERRORS.ORA_00907);
    clause.locations = locations;
    return true;
  }

  protected override parseSharingClause(): void {
    if (!this.matchWord('SHARING')) return;
    if (this.current().value !== '=') this.refuseHere(ORACLE_ERRORS.ORA_02000, '=');
    this.advance();
    if (this.matchWord('NONE')) return;
    this.refuseHere(['METADATA', 'DATA', 'EXTENDED'].some(word => this.checkIdentifierOrKeyword(word)) ? ORACLE_ERRORS.ORA_65021 : ORACLE_ERRORS.ORA_65014);
  }

  private parseExplainPlan(): import('../engine/parser/ASTNode').ExplainPlanStatement {
    const pos = this.current().position;
    this.expectKeyword('EXPLAIN');
    this.expectKeyword('PLAN');

    let statementId: string | undefined;
    if (this.matchKeyword('SET')) {
      this.expectKeyword('STATEMENT_ID');
      // Consume '=' (tokenized as COMPARISON_OP)
      if (this.current().type === TokenType.COMPARISON_OP && this.current().value === '=') {
        this.advance();
      }
      statementId = this.expectStringLiteralText();
    }

    let targetSchema: string | undefined;
    let targetTable: string | undefined;
    let targetTableOffset: number | undefined;
    if (this.matchKeyword('INTO')) {
      targetTableOffset = this.current().position.offset;
      targetTable = this.expectIdentifier();
      if (this.match(TokenType.DOT)) {
        targetSchema = targetTable;
        targetTableOffset = this.current().position.offset;
        targetTable = this.expectIdentifier();
      }
    }

    this.expectKeyword('FOR');

    if (!EXPLAINED_VERBS.has(this.current().value.toUpperCase())) throw this.error(EXPLAINED_STATEMENT_MISSING);
    const statement = this.parseStatement();
    if (statement.type === 'AlterTableStatement') throw this.error(EXPLAINED_STATEMENT_REFUSED);

    return {
      type: 'ExplainPlanStatement', position: pos,
      statementId, targetSchema, targetTable, targetTableOffset, statement,
    };
  }

  // ── CREATE SYNONYM ─────────────────────────────────────────────────

  private parseSynonymOwner(): string | undefined {
    if (this.checkKeyword('PUBLIC') && this.peekNext()?.type === TokenType.DOT) this.refuseHere(ORACLE_ERRORS.ORA_00995);
    return this.parseSchemaPrefix();
  }

  private parseCreateSynonym(pos: SourcePosition, orReplace: boolean, isPublic: boolean): import('../engine/parser/ASTNode').CreateSynonymStatement {
    const schema = this.parseSynonymOwner();
    const name = this.expectObjectName(MISSING_SYNONYM_NAME);
    this.expectKeyword('FOR');
    const targetSchema = this.parseSchemaPrefix();
    const targetName = this.expectIdentifier();
    let dbLink: string | undefined;
    if (this.match(TokenType.AT)) {
      dbLink = this.expectIdentifier();
      while (this.match(TokenType.DOT)) dbLink += `.${this.expectIdentifier()}`;
    }
    return { type: 'CreateSynonymStatement', position: pos, orReplace: orReplace || undefined, isPublic: isPublic || undefined, schema, name, targetSchema, targetName, dbLink };
  }

  // ── ALTER SEQUENCE ─────────────────────────────────────────────────

  private parseAlterSequence(pos: SourcePosition): import('../engine/parser/ASTNode').AlterSequenceStatement {
    const schema = this.parseSchemaPrefix();
    const name = this.expectIdentifier();
    if (this.matchWord('RESTART')) {
      let startWith: number | undefined;
      if (this.matchKeyword('START')) {
        this.expectKeyword('WITH');
        const negative = this.check(TokenType.ARITHMETIC_OP) && this.current().value === '-' && (this.advance(), true);
        const value = Number(this.expect(TokenType.NUMBER_LITERAL).value);
        startWith = negative ? -value : value;
      }
      return { type: 'AlterSequenceStatement', position: pos, schema, name, restart: { startWith } };
    }
    return { type: 'AlterSequenceStatement', position: pos, schema, name, ...this.parseSequenceOptions() };
  }

  // ── ALTER INDEX ────────────────────────────────────────────────────

  private parseAlterIndex(pos: SourcePosition): import('../engine/parser/ASTNode').AlterIndexStatement {
    const schema = this.parseSchemaPrefix();
    const name = this.expectIdentifier();
    const optionAt = this.current().position.offset;
    if (this.atStatementEnd()) this.refuseHere(ORACLE_ERRORS.ORA_02242);
    if (this.matchKeyword('REBUILD')) return { type: 'AlterIndexStatement', position: pos, schema, name, action: 'REBUILD', ...this.parseIndexRebuild() };
    if (this.checkKeyword('MODIFY') && /^(?:SUB)?PARTITION$/i.test(this.peekNext()?.value ?? '')) {
      this.advance();
      const subpartition = this.advance().value.toUpperCase() === 'SUBPARTITION';
      const partitionAt = this.current().position.offset;
      const partition = this.expectIdentifier();
      const space = this.parseSegmentSpaceChange();
      if (space !== undefined) return { type: 'AlterIndexStatement', position: pos, schema, name, action: 'SPACE', partition, partitionAt, subpartition, space };
      this.expectWord('UNUSABLE');
      return { type: 'AlterIndexStatement', position: pos, schema, name, action: 'PARTITION_UNUSABLE', partition, partitionAt, subpartition };
    }
    if (this.checkIdentifierOrKeyword('RENAME') && this.peekNext()?.value.toUpperCase() === 'PARTITION') {
      this.advance();
      this.advance();
      const partitionAt = this.current().position.offset;
      const partition = this.expectIdentifier();
      this.expectKeyword('TO');
      return { type: 'AlterIndexStatement', position: pos, schema, name, action: 'RENAME_PARTITION', partition, partitionAt, newName: this.expectIdentifier() };
    }
    if (this.matchWord('RENAME')) {
      this.expectKeyword('TO');
      const newName = this.expectIdentifier();
      return { type: 'AlterIndexStatement', position: pos, schema, name, action: 'RENAME', newName };
    }
    if (this.matchKeyword('MONITORING')) {
      this.matchKeyword('USAGE');  // optional "USAGE" token
      return { type: 'AlterIndexStatement', position: pos, schema, name,
               action: 'MONITORING_USAGE' };
    }
    if (this.matchKeyword('NOMONITORING')) {
      this.matchKeyword('USAGE');
      return { type: 'AlterIndexStatement', position: pos, schema, name,
               action: 'NOMONITORING_USAGE' };
    }
    if (this.matchWord('UNUSABLE')) {
      if (!this.atStatementEnd()) throw oracleFailureAt(optionAt, ORACLE_ERRORS.ORA_14048);
      return { type: 'AlterIndexStatement', position: pos, schema, name, action: 'UNUSABLE' };
    }
    for (const visibility of ['VISIBLE', 'INVISIBLE'] as const) {
      if (!this.matchKeyword(visibility)) continue;
      if (!this.atStatementEnd()) throw oracleFailureAt(optionAt, ORACLE_ERRORS.ORA_14141);
      return { type: 'AlterIndexStatement', position: pos, schema, name, action: visibility };
    }
    if (this.matchKeyword('COALESCE')) {
      if (this.checkKeyword('PARTITION')) { this.advance(); this.refuseHere(ORACLE_ERRORS.ORA_14174); }
      return { type: 'AlterIndexStatement', position: pos, schema, name, action: 'COALESCE' };
    }
    const attributes: import('../engine/parser/ASTNode').PhysicalAttributes = {};
    if (this.parsePhysicalAttribute(attributes)) {
      while (this.parsePhysicalAttribute(attributes)) { /* several attributes in one clause */ }
      if (attributes.pctFree !== undefined || attributes.pctUsed !== undefined || attributes.cache !== undefined) return { type: 'AlterIndexStatement', position: pos, schema, name, action: 'INVALID_OPTION' };
      return { type: 'AlterIndexStatement', position: pos, schema, name, action: 'PHYSICAL', physical: attributes };
    }
    if (this.matchWord('SHRINK')) {
      if (!this.matchWord('SPACE')) this.refuseHere(ORACLE_ERRORS.ORA_10630);
      this.consumeOptions(INDEX_SPACE_WORDS);
      if (!this.atStatementEnd()) this.refuseHere(ORACLE_ERRORS.ORA_10630);
      return { type: 'AlterIndexStatement', position: pos, schema, name, action: 'COALESCE' };
    }
    const space = this.parseSegmentSpaceChange();
    if (space !== undefined) return { type: 'AlterIndexStatement', position: pos, schema, name, action: 'SPACE', space };
    this.consumeRestOfStatement();
    return { type: 'AlterIndexStatement', position: pos, schema, name, action: 'INVALID_OPTION' };
  }

  private parseIndexRebuild(): Pick<import('../engine/parser/ASTNode').AlterIndexStatement, 'partition' | 'partitionAt' | 'subpartition' | 'tablespace' | 'tablespaceAt' | 'compress' | 'reverse' | 'online' | 'physical'> {
    const options: ReturnType<OracleParser['parseIndexRebuild']> = {};
    const physical: import('../engine/parser/ASTNode').PhysicalAttributes = {};
    const subpartition = this.matchWord('SUBPARTITION');
    if (subpartition || this.matchKeyword('PARTITION')) {
      options.subpartition = subpartition;
      if (this.atStatementEnd()) this.refuseHere(ORACLE_ERRORS.ORA_00921);
      options.partitionAt = this.current().position.offset;
      options.partition = this.expectIdentifier();
    }
    while (!this.atStatementEnd()) {
      if (this.parsePhysicalAttribute(physical)) continue;
      const words = this.consumeOptions(INDEX_REBUILD_WORDS);
      if (words.includes('ONLINE')) options.online = true;
      if (words.length > 0) continue;
      if (this.matchKeyword('TABLESPACE')) {
        options.tablespaceAt = this.current().position.offset;
        options.tablespace = this.expectIdentifier();
      } else if (this.matchKeyword('NOCOMPRESS')) options.compress = 'NONE';
      else if (this.matchKeyword('COMPRESS')) options.compress = this.check(TokenType.NUMBER_LITERAL) ? Number(this.advance().value) : 'ALL';
      else if (this.matchKeyword('REVERSE')) options.reverse = true;
      else if (this.matchKeyword('NOREVERSE')) options.reverse = false;
      else if (this.matchWord('PARAMETERS')) this.skipParenthesised();
      else break;
    }
    if (Object.keys(physical).length > 0) options.physical = physical;
    return options;
  }

  // ── CREATE DATABASE LINK ───────────────────────────────────────────

  private parseCreateDbLink(pos: SourcePosition, isPublic: boolean): import('../engine/parser/ASTNode').CreateDbLinkStatement {
    let name = this.expectIdentifier();
    while (this.match(TokenType.DOT)) name += `.${this.expectIdentifier()}`;
    // Consume CONNECT TO user IDENTIFIED BY password USING 'tns_alias'
    let connectUser: string | undefined;
    let connectPassword: string | undefined;
    let usingAlias: string | undefined;
    if (this.matchKeyword('CONNECT')) {
      this.expectKeyword('TO');
      connectUser = this.expectIdentifier();
      this.expectKeyword('IDENTIFIED');
      this.expectKeyword('BY');
      // The password authenticates the link's remote session at query
      // time (SELECT … FROM t@link) — it must be kept, not skipped.
      const rawPwd = this.advance().value;
      connectPassword = rawPwd.startsWith("'") || rawPwd.startsWith('"')
        ? rawPwd.slice(1, -1) : rawPwd;
    }
    if (this.matchKeyword('USING')) {
      const raw = this.expect(TokenType.STRING_LITERAL).value;
      usingAlias = raw.startsWith("'") ? raw.slice(1, -1) : raw;
    }
    return { type: 'CreateDbLinkStatement', position: pos, isPublic, name, connectUser, connectPassword, usingAlias };
  }

  // ── CREATE DIRECTORY ───────────────────────────────────────────────

  private parseCreateDirectory(
    pos: SourcePosition, orReplace: boolean,
  ): import('../engine/parser/ASTNode').CreateDirectoryStatement {
    const name = this.expectObjectName(MISSING_DIRECTORY_NAME);
    this.expectKeyword('AS');
    const raw = this.expect(TokenType.STRING_LITERAL).value;
    const path = raw.startsWith("'") || raw.startsWith('"') ? raw.slice(1, -1) : raw;
    return { type: 'CreateDirectoryStatement', position: pos, orReplace, name, path };
  }

  private parseContextNamespace(): string {
    const token = this.current();
    const name = this.expectIdentifier();
    return token.type === TokenType.QUOTED_IDENTIFIER ? name : name.toUpperCase();
  }

  private parseCreateContext(pos: SourcePosition, orReplace: boolean): CreateContextStatement {
    const namespace = this.parseContextNamespace();
    this.expectKeyword('USING');
    const schema = this.parseSchemaPrefix()?.toUpperCase();
    const packageName = this.expectIdentifier().toUpperCase();
    let contextType: CreateContextStatement['contextType'] = 'ACCESSED LOCALLY';
    if (this.matchKeyword('INITIALIZED')) {
      if (this.matchKeyword('EXTERNALLY')) contextType = 'INITIALIZED EXTERNALLY';
      else { this.expectKeyword('GLOBALLY'); contextType = 'INITIALIZED GLOBALLY'; }
    } else if (this.matchKeyword('ACCESSED')) {
      this.expectKeyword('GLOBALLY');
      contextType = 'ACCESSED GLOBALLY';
    }
    return { type: 'CreateContextStatement', position: pos, orReplace, namespace, schema, packageName, contextType };
  }

  // ── CREATE MATERIALIZED VIEW ───────────────────────────────────────

  private parseCreateMaterializedView(pos: SourcePosition, _orReplace: boolean): import('../engine/parser/ASTNode').CreateMaterializedViewStatement {
    const schema = this.parseSchemaPrefix();
    const name = this.expectObjectName(MISSING_OBJECT_NAME);
    // BUILD IMMEDIATE|DEFERRED and REFRESH COMPLETE|FORCE [ON DEMAND|COMMIT]
    // are recorded for the dictionary; unrecognised storage clauses are
    // still tolerated (script compatibility) and skipped.
    let buildMode: 'IMMEDIATE' | 'DEFERRED' | undefined;
    let refreshMethod: 'COMPLETE' | 'FORCE' | 'FAST' | undefined;
    let refreshMode: 'DEMAND' | 'COMMIT' | undefined;
    let keyedByRowid = false;
    while (!this.check(TokenType.EOF) && !this.checkKeyword('AS')) {
      if (this.matchKeyword('WITH')) {
        if (this.matchWord('ROWID')) keyedByRowid = true;
        continue;
      }
      if (this.matchKeyword('BUILD')) {
        if (this.matchKeyword('IMMEDIATE')) buildMode = 'IMMEDIATE';
        else if (this.matchKeyword('DEFERRED')) buildMode = 'DEFERRED';
        continue;
      }
      if (this.matchKeyword('REFRESH')) {
        if (this.matchKeyword('COMPLETE')) refreshMethod = 'COMPLETE';
        else if (this.matchKeyword('FORCE')) refreshMethod = 'FORCE';
        else if (this.matchKeyword('FAST')) refreshMethod = 'FAST';
        if (this.matchKeyword('ON')) {
          if (this.matchKeyword('DEMAND')) refreshMode = 'DEMAND';
          else if (this.matchKeyword('COMMIT')) refreshMode = 'COMMIT';
        }
        continue;
      }
      this.advance();
    }
    this.expectKeyword('AS');
    const queryStart = this.pos;
    const query = this.parseSelect();
    const queryText = this.tokens.slice(queryStart, this.pos)
      .map(t => t.type === TokenType.STRING_LITERAL ? `'${t.value}'` : t.value)
      .join(' ');
    return {
      type: 'CreateMaterializedViewStatement', position: pos, schema, name,
      query, queryText, buildMode, refreshMethod, refreshMode, keyedByRowid,
    };
  }

  private parseAlterMaterializedView(pos: SourcePosition): import('../engine/parser/ASTNode').AlterMaterializedViewStatement | import('../engine/parser/ASTNode').AlterMviewLogStatement {
    this.expectKeyword('VIEW');
    if (this.matchKeyword('LOG')) return this.parseAlterMviewLog(pos);
    const schema = this.parseSchemaPrefix();
    const name = this.expectIdentifier();
    const base = { type: 'AlterMaterializedViewStatement' as const, position: pos, schema, name };
    if (this.matchWord('COMPILE')) return { ...base, action: 'COMPILE' };
    if (this.matchWord('CONSIDER')) { this.expectWord('FRESH'); return { ...base, action: 'CONSIDER_FRESH' }; }
    if (this.matchWord('RENAME')) { this.expectKeyword('TO'); this.expectIdentifier(); return { ...base, action: 'RENAME' }; }
    const rewrite = this.matchWord('ENABLE') ? true : this.matchWord('DISABLE') ? false : null;
    if (rewrite !== null) {
      this.expectWord('QUERY');
      this.expectWord('REWRITE');
      return { ...base, action: 'QUERY_REWRITE', rewriteEnabled: rewrite };
    }
    if (!this.matchKeyword('REFRESH')) throw this.error('Expected REFRESH, ENABLE, DISABLE, COMPILE, CONSIDER or RENAME after ALTER MATERIALIZED VIEW');
    let refreshMethod: 'COMPLETE' | 'FORCE' | 'FAST' | undefined;
    let refreshMode: 'DEMAND' | 'COMMIT' | undefined;
    if (this.matchKeyword('COMPLETE')) refreshMethod = 'COMPLETE';
    else if (this.matchKeyword('FORCE')) refreshMethod = 'FORCE';
    else if (this.matchKeyword('FAST')) refreshMethod = 'FAST';
    if (this.matchKeyword('ON')) {
      if (this.matchKeyword('DEMAND')) refreshMode = 'DEMAND';
      else if (this.matchKeyword('COMMIT')) refreshMode = 'COMMIT';
      else throw this.error('Expected DEMAND or COMMIT after ON');
    }
    return { ...base, action: 'REFRESH', refreshMethod, refreshMode };
  }

  private parseCreateMviewLog(pos: SourcePosition): import('../engine/parser/ASTNode').CreateMviewLogStatement {
    this.expectKeyword('ON');
    const schema = this.parseSchemaPrefix();
    const table = this.expectIdentifier();
    const physical: import('../engine/parser/ASTNode').PhysicalAttributes = {};
    let tablespace: string | undefined;
    for (;;) {
      if (this.matchKeyword('TABLESPACE')) tablespace = this.expectIdentifier().toUpperCase();
      else if (!this.parsePhysicalAttribute(physical)) break;
    }
    const clausesFrom = this.pos;
    const recording = this.matchKeyword('WITH') ? this.parseMviewLogRecording() : this.emptyMviewLogRecording();
    const includeNewValues = this.parseMviewLogNewValues() ?? false;
    const purge = this.matchWord('PURGE') ? this.parseMviewLogPurge() : undefined;
    if (!this.atStatementEnd()) this.refuseHere(this.pos === clausesFrom ? ORACLE_ERRORS.ORA_12044 : ORACLE_ERRORS.ORA_00933);
    return { type: 'CreateMviewLogStatement', position: pos, schema, table, recording, physical, tablespace, includeNewValues, purge };
  }

  private parseAlterMviewLog(pos: SourcePosition): import('../engine/parser/ASTNode').AlterMviewLogStatement {
    const force = this.matchWord('FORCE');
    this.expectKeyword('ON');
    const schema = this.parseSchemaPrefix();
    const table = this.expectIdentifier();
    const physical: import('../engine/parser/ASTNode').PhysicalAttributes = {};
    while (this.parsePhysicalAttribute(physical)) continue;
    const added = this.matchKeyword('ADD') ? this.parseMviewLogRecording(ORACLE_ERRORS.ORA_00905, false) : undefined;
    const includeNewValues = this.parseMviewLogNewValues();
    const purge = this.matchWord('PURGE') ? this.parseMviewLogPurge() : undefined;
    if (!this.atStatementEnd()) this.refuseHere(added === undefined && purge === undefined ? ORACLE_ERRORS.ORA_12045 : ORACLE_ERRORS.ORA_00933);
    return { type: 'AlterMviewLogStatement', position: pos, schema, table, force, added, physical, includeNewValues, purge };
  }

  private emptyMviewLogRecording(): import('../engine/parser/ASTNode').MviewLogRecording {
    return { rowid: false, primaryKey: false, sequence: false, objectId: false, commitScn: false, filterColumns: [] };
  }

  private parseMviewLogRecording(refusal: string = ORACLE_ERRORS.ORA_00922, keysImplied = true): import('../engine/parser/ASTNode').MviewLogRecording {
    const recording = this.emptyMviewLogRecording();
    do {
      if (!recording.rowid && this.matchWord('ROWID')) recording.rowid = true;
      else if (!recording.primaryKey && this.matchKeyword('PRIMARY')) { this.requireMviewLogWord('KEY'); recording.primaryKey = true; }
      else if (!recording.sequence && this.matchWord('SEQUENCE')) recording.sequence = true;
      else if (!recording.objectId && this.matchWord('OBJECT')) { this.requireMviewLogWord('ID'); recording.objectId = true; }
      else if (!recording.commitScn && this.matchKeyword('COMMIT')) { this.requireMviewLogWord('SCN'); recording.commitScn = true; }
      else if (this.check(TokenType.LPAREN)) recording.primaryKey = keysImplied || recording.primaryKey;
      else this.refuseHere(refusal);
      this.parseMviewLogFilterColumns(recording);
    } while (this.match(TokenType.COMMA));
    return recording;
  }

  private parseMviewLogFilterColumns(recording: import('../engine/parser/ASTNode').MviewLogRecording): void {
    if (!this.match(TokenType.LPAREN)) return;
    if (this.check(TokenType.RPAREN)) this.refuseHere(ORACLE_ERRORS.ORA_00936);
    do {
      const offset = this.current().position.offset;
      const name = this.expectIdentifier().toUpperCase();
      if (recording.filterColumns.some(column => column.name === name)) throw oracleFailureAt(offset, ORACLE_ERRORS.ORA_00957);
      recording.filterColumns.push({ name, offset });
    } while (this.match(TokenType.COMMA));
    this.expect(TokenType.RPAREN);
  }

  private requireMviewLogWord(word: string): void {
    if (!this.matchWord(word)) this.refuseHere(ORACLE_ERRORS.ORA_02000, word);
  }

  private parseMviewLogNewValues(): boolean | undefined {
    const including = this.matchKeyword('INCLUDING');
    if (!including && !this.matchWord('EXCLUDING')) return undefined;
    this.requireMviewLogWord('NEW');
    this.requireMviewLogWord('VALUES');
    return including;
  }

  private parseMviewLogPurge(): import('../engine/parser/ASTNode').MviewLogPurge {
    if (this.matchKeyword('IMMEDIATE')) {
      if (this.matchWord('ASYNCHRONOUS')) return { mode: 'ASYNCHRONOUS' };
      this.matchWord('SYNCHRONOUS');
      return { mode: 'SYNCHRONOUS' };
    }
    const purge: import('../engine/parser/ASTNode').MviewLogPurge = { mode: 'DEFERRED' };
    if (this.matchKeyword('START')) { this.expectKeyword('WITH'); purge.start = this.parseExpression(); }
    if (this.matchKeyword('NEXT')) {
      const from = this.pos;
      purge.next = this.parseExpression();
      purge.nextText = this.writtenText(from, this.pos);
    }
    if (purge.start === undefined && purge.next === undefined) this.refuseHere(ORACLE_ERRORS.ORA_00922);
    return purge;
  }

  // ── Unified audit policies ─────────────────────────────────────

  private emptyPolicyClauses(): import('../engine/parser/ASTNode').AuditPolicyClauses {
    return { privileges: [], standardActions: [], objectActions: [], componentActions: [], roles: [] };
  }

  private atPolicyClauseBoundary(): boolean {
    if (this.check(TokenType.SEMICOLON) || this.check(TokenType.EOF) || this.check(TokenType.COMMA)) return true;
    return ['ON', 'ROLES', 'WHEN', 'CONTAINER', 'ONLY', 'ACTIONS', 'PRIVILEGES', 'COMPONENT', 'ADD', 'DROP', 'CONDITION', 'EVALUATE']
      .includes(this.current().value.toUpperCase());
  }

  private parsePolicyWords(): string {
    let words = this.expectIdentifierOrKeyword().toUpperCase();
    while (!this.atPolicyClauseBoundary() && (this.check(TokenType.KEYWORD) || this.check(TokenType.IDENTIFIER))) {
      words += ' ' + this.advance().value.toUpperCase();
    }
    return words;
  }

  private parsePolicyClause(into: import('../engine/parser/ASTNode').AuditPolicyClauses): boolean {
    if (this.matchKeyword('PRIVILEGES')) {
      do { into.privileges.push(this.parsePolicyWords()); } while (this.match(TokenType.COMMA));
      return true;
    }
    if (this.matchKeyword('ROLES')) {
      do { into.roles.push(this.expectIdentifier().toUpperCase()); } while (this.match(TokenType.COMMA));
      return true;
    }
    if (this.matchKeyword('ACTIONS')) {
      let component: string | null = null;
      const pending: string[] = [];
      do {
        if (this.current().value.toUpperCase() === 'COMPONENT') {
          this.advance();
          this.match(TokenType.COMPARISON_OP);
          component = this.expectIdentifierOrKeyword().toUpperCase();
        }
        const verb = this.parsePolicyWords();
        if (component !== null) { into.componentActions.push({ component, action: verb }); continue; }
        pending.push(verb);
        if (this.matchKeyword('ON')) {
          const schema = this.parseSchemaPrefix();
          const objectName = this.expectIdentifier().toUpperCase();
          pending.pop();
          into.objectActions.push({ action: verb, objectSchema: schema?.toUpperCase(), objectName });
        }
      } while (this.match(TokenType.COMMA));
      into.standardActions.push(...pending);
      return true;
    }
    return false;
  }

  private parsePolicyCondition(): { text: string; evaluation: 'STATEMENT' | 'SESSION' | 'INSTANCE' | null } {
    const raw = this.advance().value;
    const text = raw.length >= 2 && raw.startsWith("'") && raw.endsWith("'") ? raw.slice(1, -1).replace(/''/g, "'") : raw;
    let evaluation: 'STATEMENT' | 'SESSION' | 'INSTANCE' | null = null;
    if (this.matchKeyword('EVALUATE')) {
      this.expectIdentifierOrKeyword();
      evaluation = this.advance().value.toUpperCase() as 'STATEMENT' | 'SESSION' | 'INSTANCE';
    }
    return { text, evaluation };
  }

  private parseCreateAuditPolicy(pos: SourcePosition): import('../engine/parser/ASTNode').CreateAuditPolicyStatement {
    const name = this.expectIdentifier().toUpperCase();
    const clauses = this.emptyPolicyClauses();
    let condition: string | undefined;
    let evaluation: 'STATEMENT' | 'SESSION' | 'INSTANCE' | undefined;
    let onlyToplevel = false;
    let container: 'CURRENT' | 'ALL' | undefined;

    while (!this.check(TokenType.SEMICOLON) && !this.check(TokenType.EOF)) {
      if (this.parsePolicyClause(clauses)) continue;
      if (this.matchKeyword('WHEN')) {
        const parsed = this.parsePolicyCondition();
        condition = parsed.text;
        evaluation = parsed.evaluation ?? undefined;
      } else if (this.matchKeyword('ONLY')) {
        this.expectIdentifierOrKeyword();
        onlyToplevel = true;
      } else if (this.matchKeyword('CONTAINER')) {
        this.match(TokenType.COMPARISON_OP);
        container = this.advance().value.toUpperCase() === 'ALL' ? 'ALL' : 'CURRENT';
      } else break;
    }
    return { type: 'CreateAuditPolicyStatement', position: pos, name, ...clauses, condition, evaluation, onlyToplevel, container };
  }

  private parseAlterAuditPolicy(pos: SourcePosition): import('../engine/parser/ASTNode').AlterAuditPolicyStatement {
    const name = this.expectIdentifier().toUpperCase();
    const result: import('../engine/parser/ASTNode').AlterAuditPolicyStatement = { type: 'AlterAuditPolicyStatement', position: pos, name };
    while (!this.check(TokenType.SEMICOLON) && !this.check(TokenType.EOF)) {
      const verb = this.current().value.toUpperCase();
      if (verb === 'ADD' || verb === 'DROP') {
        this.advance();
        if (this.matchKeyword('ONLY')) {
          this.expectIdentifierOrKeyword();
          result.onlyToplevel = verb === 'ADD';
          continue;
        }
        const clauses = verb === 'ADD' ? (result.add ??= this.emptyPolicyClauses()) : (result.drop ??= this.emptyPolicyClauses());
        let any = false;
        while (this.parsePolicyClause(clauses)) any = true;
        if (!any) this.expectKeyword('PRIVILEGES');
      } else if (this.matchKeyword('CONDITION')) {
        if (this.matchKeyword('DROP')) result.condition = 'DROP';
        else result.condition = this.parsePolicyCondition();
      } else break;
    }
    return result;
  }

  private parseEnableAuditPolicy(pos: SourcePosition, disable: boolean): import('../engine/parser/ASTNode').AuditPolicyStatement {
    const policyName = this.expectIdentifier().toUpperCase();
    let byUsers: string[] | undefined;
    let exceptUsers: string[] | undefined;
    let byGrantedRoles: string[] | undefined;
    if (this.matchKeyword('BY')) {
      if (this.current().value.toUpperCase() === 'USERS') {
        this.advance();
        this.expectKeyword('WITH');
        this.expectIdentifierOrKeyword();
        this.expectIdentifierOrKeyword();
        byGrantedRoles = [];
        do { byGrantedRoles.push(this.expectIdentifier().toUpperCase()); } while (this.match(TokenType.COMMA));
      } else {
        byUsers = [];
        do { byUsers.push(this.expectIdentifier().toUpperCase()); } while (this.match(TokenType.COMMA));
      }
    } else if (this.matchKeyword('EXCEPT')) {
      exceptUsers = [];
      do { exceptUsers.push(this.expectIdentifier().toUpperCase()); } while (this.match(TokenType.COMMA));
    }
    let whenever: 'SUCCESSFUL' | 'NOT SUCCESSFUL' | undefined;
    if (this.matchKeyword('WHENEVER')) {
      whenever = this.matchKeyword('NOT') ? 'NOT SUCCESSFUL' : 'SUCCESSFUL';
      this.expectKeyword('SUCCESSFUL');
    }
    return { type: 'AuditPolicyStatement', position: pos, policyName, byUsers, exceptUsers, byGrantedRoles, whenever, disable: disable || undefined };
  }

  private parseAuditContext(pos: SourcePosition, disable: boolean): import('../engine/parser/ASTNode').AuditContextStatement {
    this.expectIdentifierOrKeyword();
    const namespace = this.expectIdentifier().toUpperCase();
    this.expectIdentifierOrKeyword();
    const attributes: string[] = [];
    do { attributes.push(this.expectIdentifier().toUpperCase()); } while (this.match(TokenType.COMMA));
    let byUser: string | undefined;
    if (this.matchKeyword('BY')) byUser = this.expectIdentifier().toUpperCase();
    return { type: 'AuditContextStatement', position: pos, namespace, attributes, byUser, disable: disable || undefined };
  }

  // ── AUDIT / NOAUDIT ────────────────────────────────────────────

  private parseAuditOptionList(): string[] {
    const options: string[] = [];
    do {
      let opt = this.expectIdentifierOrKeyword();
      while (this.check(TokenType.KEYWORD) || this.check(TokenType.IDENTIFIER)) {
        const next = this.current().value.toUpperCase();
        if (['BY', 'WHENEVER', 'ON', 'IN', 'CONTAINER'].includes(next)) break;
        opt += ' ' + this.advance().value;
      }
      options.push(opt.toUpperCase());
    } while (this.match(TokenType.COMMA));
    return options;
  }

  private parseAuditOnTarget(): { onObject?: { schema?: string; name: string }; onSpecial?: import('../engine/parser/ASTNode').AuditSpecialTarget } {
    if (!this.matchKeyword('ON')) return {};
    const word = this.current().value.toUpperCase();
    if (word === 'DEFAULT') {
      this.advance();
      return { onSpecial: { kind: 'DEFAULT' } };
    }
    const special = this.matchAuditSpecialKind();
    if (special !== null) {
      const schema = this.parseSchemaPrefix();
      const name = this.expectIdentifier();
      return { onSpecial: { kind: special, schema: schema?.toUpperCase(), name: name.toUpperCase() } };
    }
    const schema = this.parseSchemaPrefix();
    const name = this.expectIdentifier();
    return { onObject: { schema: schema?.toUpperCase(), name: name.toUpperCase() } };
  }

  private matchAuditSpecialKind(): import('../engine/parser/ASTNode').AuditSpecialTarget['kind'] | null {
    const word = this.current().value.toUpperCase();
    if (word === 'DIRECTORY') { this.advance(); return 'DIRECTORY'; }
    if (word === 'MINING') {
      this.advance();
      this.expectIdentifierOrKeyword();
      return 'MINING MODEL';
    }
    if (word === 'SQL') {
      this.advance();
      this.expectIdentifierOrKeyword();
      this.expectIdentifierOrKeyword();
      return 'SQL TRANSLATION PROFILE';
    }
    return null;
  }

  private parseAuditUserList(): string[] {
    const users: string[] = [];
    do { users.push(this.expectIdentifier().toUpperCase()); } while (this.match(TokenType.COMMA));
    return users;
  }

  private parseAuditContainer(): 'CURRENT' | 'ALL' | undefined {
    if (!this.matchKeyword('CONTAINER')) return undefined;
    this.match(TokenType.COMPARISON_OP);
    const value = this.advance().value.toUpperCase();
    return value === 'ALL' ? 'ALL' : 'CURRENT';
  }

  private parseAudit(): AuditStatement | import('../engine/parser/ASTNode').AuditPolicyStatement | import('../engine/parser/ASTNode').AuditContextStatement {
    const pos = this.current().position;
    this.expectKeyword('AUDIT');
    if (this.matchKeyword('POLICY')) {
      return this.parseEnableAuditPolicy(pos, false);
    }
    if (this.current().value.toUpperCase() === 'CONTEXT') {
      this.advance();
      return this.parseAuditContext(pos, false);
    }
    const auditOptions = this.parseAuditOptionList();
    const { onObject, onSpecial } = this.parseAuditOnTarget();

    let byUsers: string[] | undefined;
    let byMode: 'ACCESS' | 'SESSION' | undefined;
    for (let i = 0; i < 2 && this.matchKeyword('BY'); i++) {
      const next = this.current().value.toUpperCase();
      if (next === 'ACCESS') { this.advance(); byMode = 'ACCESS'; }
      else if (next === 'SESSION') { this.advance(); byMode = 'SESSION'; }
      else byUsers = this.parseAuditUserList();
    }

    let whenever: 'SUCCESSFUL' | 'NOT SUCCESSFUL' | undefined;
    if (this.matchKeyword('WHENEVER')) {
      whenever = this.matchKeyword('NOT') ? 'NOT SUCCESSFUL' : 'SUCCESSFUL';
      this.expectKeyword('SUCCESSFUL');
    }

    let inSessionCurrent = false;
    if (this.matchKeyword('IN')) {
      this.expectKeyword('SESSION');
      this.expectKeyword('CURRENT');
      inSessionCurrent = true;
    }
    const container = this.parseAuditContainer();

    return {
      type: 'AuditStatement', position: pos,
      auditOption: auditOptions[0], auditOptions, onObject, onSpecial,
      byUser: byUsers?.[0], byUsers, byMode, whenever,
      inSessionCurrent: inSessionCurrent || undefined, container,
    };
  }

  private parseNoaudit(): NoauditStatement | import('../engine/parser/ASTNode').AuditPolicyStatement | import('../engine/parser/ASTNode').AuditContextStatement {
    const pos = this.current().position;
    this.expectKeyword('NOAUDIT');
    if (this.matchKeyword('POLICY')) {
      return this.parseEnableAuditPolicy(pos, true);
    }
    if (this.current().value.toUpperCase() === 'CONTEXT') {
      this.advance();
      return this.parseAuditContext(pos, true);
    }
    const auditOptions = this.parseAuditOptionList();
    const { onObject, onSpecial } = this.parseAuditOnTarget();

    let byUsers: string[] | undefined;
    if (this.matchKeyword('BY')) {
      const next = this.current().value.toUpperCase();
      if (next === 'ACCESS' || next === 'SESSION') this.advance();
      else byUsers = this.parseAuditUserList();
    }
    let whenever: 'SUCCESSFUL' | 'NOT SUCCESSFUL' | undefined;
    if (this.matchKeyword('WHENEVER')) {
      whenever = this.matchKeyword('NOT') ? 'NOT SUCCESSFUL' : 'SUCCESSFUL';
      this.expectKeyword('SUCCESSFUL');
    }
    const container = this.parseAuditContainer();

    return {
      type: 'NoauditStatement', position: pos,
      auditOption: auditOptions[0], auditOptions, onObject, onSpecial,
      byUser: byUsers?.[0], byUsers, whenever, container,
    };
  }
}
