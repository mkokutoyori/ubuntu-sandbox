/**
 * BaseParser — Abstract recursive-descent SQL parser.
 *
 * Consumes tokens produced by a BaseLexer and builds an AST.
 * Handles the universal SQL grammar (SELECT, INSERT, UPDATE, DELETE,
 * basic DDL). Subclasses extend for dialect-specific syntax.
 *
 * Design:
 *   - LL(1) with occasional lookahead for ambiguous constructs.
 *   - Token consumption via expect(), match(), check() helpers.
 *   - Error recovery: throws ParserError with position info.
 */

import { RESERVED_WORDS, SEMI_RESERVED_WORDS, isReservedName, READABLE_RESERVED_WORDS, WORDS_THAT_FOLLOW_A_SELECT_ITEM } from './ReservedWords';
import { Token, TokenType } from '../lexer/Token';
import { ParserError } from './ParserError';

const COMPARISON_OPERATORS = new Set(['=', '<', '>', '<=', '>=', '<>', '!=', '^=']);
import type {
  Statement, Expression, SelectStatement, SetOperator, SelectItem, OrderByItem,
  TableRef, JoinClause, TableReference, Assignment,
  InsertStatement, UpdateStatement, DeleteStatement,
  ColumnDefinition, TableConstraint, ColumnConstraint, TypeSpec,
  LiteralExpr, IntervalLiteralText, IdentifierExpr, StarExpr, BinaryExpr, UnaryExpr,
  FunctionCallExpr, CaseExpr, SubqueryExpr, IsNullExpr,
  BetweenExpr, InExpr, LikeExpr, ParenExpr, WithClause,
  CTEDefinition, CastExpr, CommitStatement, RollbackStatement, SavepointStatement,
  IndexMaintenance,
} from './ASTNode';

const withoutHints = (tokens: Token[]): Token[] => tokens.filter(token => token.type !== TokenType.HINT);

const JOIN_KINDS = ['JOIN', 'INNER', 'LEFT', 'RIGHT', 'FULL', 'CROSS'] as const;

const CLAUSE_CONTINUATIONS: ReadonlyMap<string, readonly string[]> = new Map<string, readonly string[]>([
  ['LIMIT', []], ['FETCH', ['FIRST', 'NEXT']], ['INNER', ['JOIN']], ['CROSS', ['JOIN', 'APPLY']], ['NATURAL', JOIN_KINDS],
  ['LEFT', ['JOIN', 'OUTER']], ['RIGHT', ['JOIN', 'OUTER']], ['FULL', ['JOIN', 'OUTER']],
]);

const JOINED_RELATION_STARTS: ReadonlySet<TokenType> = new Set([TokenType.IDENTIFIER, TokenType.QUOTED_IDENTIFIER, TokenType.KEYWORD, TokenType.LPAREN]);

export const NO_ALTER_USER_OPTION = 'No options specified for ALTER USER';
export const INVALID_RELATIONAL_OPERATOR = 'Invalid relational operator';
export const MISSING_TABLE_NAME = 'Missing table name';
export const MISSING_VIEW_NAME = 'Missing view name';
export const MISSING_INDEX_NAME = 'Missing index name';
export const MISSING_SEQUENCE_NAME = 'Missing sequence name';
export const MISSING_SYNONYM_NAME = 'Missing synonym name';
export const INVALID_DATATYPE = 'Invalid datatype';
export const INVALID_REJECT_LIMIT = 'Invalid reject limit';
export const REJECT_WITHOUT_LIMIT = 'REJECT without LIMIT';
export const MISSING_KEYWORD = 'Missing keyword';
export const MISPLACED_CONSTRAINT = 'Misplaced constraint specification';
export const MISSING_COLUMN_NAME = 'Missing column name';
export const MISSING_TABLESPACE_NAME = 'Missing tablespace name';
export const MISSING_DIRECTORY_NAME = 'Missing directory name';
export const MISSING_TRIGGER_NAME = 'Missing trigger name';
export const MISSING_SELECT_KEYWORD = 'Reserved word in the column list';
export const INVALID_COLUMN_SPECIFICATION = 'Invalid column specification';
export const MISSING_EXPRESSION = 'Unexpected token in expression';
export const MISSING_FROM = "Expected keyword 'FROM'";
export const MISSING_OBJECT_NAME = 'Missing object name';
export const MISSING_GRANT_DIRECTION = 'Grant without a direction';
export const MISSING_SAVEPOINT_NAME = 'Missing savepoint name';
export const MISSING_LIMIT = 'Missing LIMIT keyword';
export const MISSING_PROFILE_VALUE = 'Missing value of profile limit ';
const PRIVILEGE_VERBS: ReadonlySet<string> = new Set([
  'ALL', 'ALTER', 'CREATE', 'DROP', 'SELECT', 'INSERT', 'UPDATE', 'DELETE', 'EXECUTE', 'READ', 'WRITE', 'GRANT', 'ADMINISTER', 'MANAGE', 'UNLIMITED', 'UNDER', 'DEBUG', 'ANALYZE', 'AUDIT', 'BACKUP', 'BECOME',
  'CHANGE', 'COMMENT', 'EXEMPT', 'EXPORT', 'IMPORT', 'FLASHBACK', 'FORCE', 'GLOBAL', 'INHERIT', 'KEEP', 'LOCK', 'LOGMINING', 'MERGE', 'ON', 'PURGE', 'QUERY', 'REDEFINE', 'RESTRICTED', 'RESUMABLE', 'SET', 'TRANSLATE',
  'USE', 'ADVISOR', 'DEQUEUE', 'ENQUEUE', 'ENABLE', 'TEXT',
]);
export const MISSING_PRIVILEGE = 'Missing or invalid privilege';
export const MISSING_EXCEPT = 'EXCEPT is missing';

export const MISSING_ROLE_NAME = 'Missing role name';

export const MISSING_IDENTITY_AS = 'Missing AS keyword';

const NO_SUPPLIED_NAME: ReadonlySet<string> = new Set();
const SUPPLIED_USER_NAMES: ReadonlySet<string> = new Set(['PUBLIC']);
const SUPPLIED_ROLE_NAMES: ReadonlySet<string> = new Set(['CONNECT', 'PUBLIC', 'RESOURCE']);

const ARITHMETIC_OPERATORS: ReadonlySet<string> = new Set(['+', '-', '*', '/', '||']);

function isScalarOnly(expression: Expression): boolean {
  switch (expression.type) {
    case 'ParenExpr': return isScalarOnly(expression.expr);
    case 'Identifier': case 'Literal': case 'BindVariable': return true;
    case 'BinaryExpr': return ARITHMETIC_OPERATORS.has(expression.operator);
    default: return false;
  }
}

export const OPTION_REFUSED_BY_INDEX_ORGANIZATION = 'Option refused by an index-organized table';
export const MISSING_PARALLEL_OPTIONS = 'Missing options in the PARALLEL clause';
export const INVALID_PARALLEL_OPTION = 'Invalid option in the PARALLEL clause';
export const INVALID_PARALLEL_DEGREE = 'Invalid value for DEGREE';
export const INVALID_PARALLEL_INSTANCES = 'Invalid value for INSTANCES';
export const INDEX_ORGANIZED_WITHOUT_KEY = 'Index-organized table without a primary key';
export const INVALID_ANALYZE_COMMAND = 'Invalid ANALYZE command';
const COMPRESSION_WORDS: ReadonlySet<string> = new Set([
  'ROW', 'COLUMN', 'STORE', 'COMPRESS', 'NOCOMPRESS', 'BASIC', 'ADVANCED', 'FOR', 'ALL', 'OLTP', 'DIRECT_LOAD', 'OPERATIONS', 'QUERY', 'ARCHIVE', 'LOW', 'HIGH', 'NO', 'LEVEL', 'LOCKING',
]);
function indexMaintenance(options: string): IndexMaintenance | undefined {
  const written = /\bUPDATE (GLOBAL )?INDEXES\b/.exec(options);
  return written === null ? undefined : written[1] === undefined ? 'all' : 'global';
}

const TABLE_MOVE_OPTIONS: ReadonlySet<string> = new Set(['ROW', 'STORE', 'COMPRESS', 'NOCOMPRESS', 'INCLUDING', 'ROWS', 'UPDATE', 'INDEXES']);
const PARTITION_MAINTENANCE_OPTIONS: ReadonlySet<string> = new Set([
  ...COMPRESSION_WORDS, 'UPDATE', 'INVALIDATE', 'GLOBAL', 'INDEXES', 'ONLINE', 'PARALLEL', 'NOPARALLEL', 'DROP', 'REUSE', 'STORAGE', 'CASCADE', 'TABLESPACE', 'LOGGING', 'NOLOGGING',
  'PCTFREE', 'PCTUSED', 'INITRANS', 'MAXTRANS', 'INCLUDING', 'EXCLUDING', 'ROWS', 'WITH', 'WITHOUT', 'VALIDATION', 'SUBPARTITIONS', 'SEGMENT', 'CREATION', 'IMMEDIATE', 'DEFERRED', 'LOB', 'READ', 'ONLY', 'WRITE', 'INDEXING', 'ON', 'OFF',
]);
const MODIFY_PARTITION_OPTIONS: ReadonlySet<string> = new Set([
  ...PARTITION_MAINTENANCE_OPTIONS, 'UNUSABLE', 'REBUILD', 'LOCAL', 'SHRINK', 'SPACE', 'COMPACT', 'COALESCE', 'SUBPARTITION', 'ADD', 'VALUES', 'ALLOCATE', 'DEALLOCATE', 'EXTENT', 'UNUSED', 'KEEP', 'INMEMORY',
]);
const INMEMORY_OPTIONS: ReadonlySet<string> = new Set([
  'MEMCOMPRESS', 'NO', 'FOR', 'DML', 'QUERY', 'CAPACITY', 'LOW', 'HIGH', 'PRIORITY', 'NONE', 'MEDIUM', 'CRITICAL', 'DISTRIBUTE', 'AUTO', 'BY', 'ROWID', 'RANGE', 'PARTITION', 'SUBPARTITION', 'DUPLICATE', 'ALL',
]);
export const INVALID_TABLE_OPTION = 'Invalid table option';
export const MISSING_TABLE_OPTION_KEYWORD = 'Missing keyword in table option';
export const MEMOPTIMIZED_ROWSTORE = 'Memoptimized Rowstore';

const TABLE_OPTION_WORDS: ReadonlySet<string> = new Set([
  'STORE', 'COLUMN', 'QUERY', 'ARCHIVE', 'ARCHIVAL', 'HIGH', 'LOW', 'HEAP', 'EXTERNAL', 'MAPPING', 'NOMAPPING', 'TABLE',
  'INMEMORY', 'MEMCOMPRESS', 'PRIORITY', 'DISTRIBUTE', 'DUPLICATE', 'FOR', 'BY', 'CAPACITY', 'DML', 'AUTO', 'NONE', 'CRITICAL', 'MEDIUM', 'ALL',
  'RESULT_CACHE', 'MODE', 'DEFAULT', 'FORCE', 'MONITORING', 'NOMONITORING', 'ROWDEPENDENCIES', 'NOROWDEPENDENCIES',
  'FLASHBACK', 'NO', 'READ', 'WRITE', 'ONLY', 'NESTED', 'VARRAY', 'OBJECT', 'OIDINDEX', 'XMLTYPE', 'OPAQUE', 'TYPE', 'AS', 'RETURN',
  'CLUSTER', 'CLUSTERING', 'LINEAR', 'INTERLEAVED', 'ORDER', 'YES', 'WITH', 'WITHOUT', 'MATERIALIZED', 'ZONEMAP', 'ON', 'LOAD', 'DATA', 'MOVEMENT',
  'ILM', 'ADD', 'POLICY', 'TIER', 'TO', 'AFTER', 'DAYS', 'DAY', 'MONTH', 'MONTHS', 'YEAR', 'YEARS', 'OF', 'ACCESS', 'MODIFICATION', 'CREATION', 'SEGMENT', 'GROUP',
  'LOB', 'STORE', 'SECUREFILE', 'BASICFILE', 'PCTTHRESHOLD', 'INCLUDING', 'OVERFLOW', 'LOCKING', 'IMMUTABLE', 'BLOCKCHAIN',
  'REJECT', 'LIMIT', 'UNLIMITED', 'COLLATION', 'USING', 'INDEX', 'ENABLE', 'DISABLE', 'PARTITION', 'LOCAL', 'GLOBAL', 'SUPPLEMENTAL', 'LOG', 'KEY', 'COLUMNS',
]);

function declaresPrimaryKey(columns: readonly ColumnDefinition[], constraints: readonly TableConstraint[]): boolean {
  return constraints.some(constraint => constraint.constraintType === 'PRIMARY_KEY') || columns.some(column => column.constraints.some(constraint => constraint.constraintType === 'PRIMARY_KEY'));
}


const lastOperand = (query: SelectStatement): SelectStatement => (query.setOp === undefined ? query : lastOperand(query.setOp.right));

function withLastOperand(query: SelectStatement, change: (operand: SelectStatement) => SelectStatement): SelectStatement {
  return query.setOp === undefined ? change(query) : { ...query, setOp: { ...query.setOp, right: withLastOperand(query.setOp.right, change) } };
}

const withOperand = (query: SelectStatement, op: SetOperator, right: SelectStatement): SelectStatement =>
  withLastOperand(query, operand => ({ ...operand, setOp: { op, right } }));

function derivedFrom(query: SelectStatement): SelectStatement {
  const { position } = query;
  return {
    type: 'SelectStatement', position, columns: [{ type: 'SelectItem', position, expr: { type: 'Star', position } }],
    from: [{ type: 'SubqueryTableRef', position, query, alias: 'subquery', enclosed: true }],
  };
}

export abstract class BaseParser {
  protected tokens: Token[] = [];
  protected pos: number = 0;

  /**
   * Parse a list of tokens into a single SQL statement.
   */
  parse(tokens: Token[]): Statement {
    this.tokens = withoutHints(tokens);
    this.pos = 0;
    const stmt = this.parseStatement();
    // Consume optional trailing semicolon
    if (this.check(TokenType.SEMICOLON)) {
      if (stmt.type === 'CreateTableStatement' && this.peekNext()?.type !== TokenType.EOF) throw this.error(INVALID_TABLE_OPTION);
      this.advance();
    }
    // Expect EOF
    if (!this.check(TokenType.EOF)) {
      throw this.error(`Unexpected token after statement: ${this.current().value}`);
    }
    return stmt;
  }

  /**
   * Parse multiple statements separated by semicolons.
   */
  parseMultiple(tokens: Token[]): Statement[] {
    this.tokens = withoutHints(tokens);
    this.pos = 0;
    const statements: Statement[] = [];
    while (!this.check(TokenType.EOF)) {
      if (this.check(TokenType.SEMICOLON)) { this.advance(); continue; }
      statements.push(this.parseStatement());
      if (this.check(TokenType.SEMICOLON)) this.advance();
      else if (!this.check(TokenType.EOF)) throw this.error(`Unexpected token after statement: ${this.current().value}`);
    }
    return statements;
  }

  // ── Statement dispatch ────────────────────────────────────────────

  protected parseStatement(): Statement {
    const token = this.current();

    if (token.type === TokenType.KEYWORD) {
      switch (token.value) {
        case 'SELECT': return this.parseSelect();
        case 'WITH': return this.parseSelect(); // WITH ... SELECT
        case 'INSERT': return this.parseInsert();
        case 'UPDATE': return this.parseUpdate();
        case 'DELETE': return this.parseDelete();
        case 'CREATE': return this.parseCreate();
        case 'ALTER': return this.parseAlter();
        case 'DROP': return this.parseDrop();
        case 'TRUNCATE': return this.parseTruncate();
        case 'GRANT': return this.parseGrant();
        case 'REVOKE': return this.parseRevoke();
        case 'COMMIT': return this.parseCommit();
        case 'ROLLBACK': return this.parseRollback();
        case 'SAVEPOINT': return this.parseSavepoint();
        case 'ANALYZE': return this.parseAnalyze();
        case 'FLASHBACK': return this.parseFlashback();
        case 'PURGE': return this.parsePurge();
        case 'SET': return this.parseSetStatement();
        case 'COMMENT': return this.parseComment();
      }
    }

    if (this.queryEnclosedAhead()) return this.parseSelect();

    // Let dialect handle
    const dialectStmt = this.parseDialectStatement();
    if (dialectStmt) return dialectStmt;

    throw this.error(`Unexpected token: ${token.value}`);
  }

  /**
   * Override to parse dialect-specific statements (e.g., STARTUP, SHUTDOWN).
   */
  protected parseDialectStatement(): Statement | null {
    return null;
  }

  // ── SELECT ────────────────────────────────────────────────────────

  protected parseSelect(): SelectStatement {
    const pos = this.current().position;
    let withClause: WithClause | undefined;

    // WITH clause
    if (this.matchKeyword('WITH')) {
      if (this.inFactoredQuery) throw this.misplacedWithClause(pos.offset);
      withClause = this.parseWithClause(pos);
    }

    if (this.queryEnclosedAhead()) {
      const enclosedFrom = this.pos + 1;
      const first = this.parseEnclosedQuery();
      if (withClause !== undefined) this.refuseOwnWithClause(first);
      const query = this.parseSetOperation(first, enclosedFrom);
      return withClause === undefined ? query : { ...query, withClause };
    }

    this.expectKeyword('SELECT');
    const distinct = this.matchKeyword('DISTINCT') || this.matchKeyword('UNIQUE');
    if (!distinct) this.matchKeyword('ALL'); // consume optional ALL

    const columns = this.parseSelectList();
    let from: TableReference[] | undefined;
    let joins: JoinClause[] | undefined;
    let where: Expression | undefined;
    let groupBy: Expression[] | undefined;
    let groupingSets: Expression[][] | undefined;
    let having: Expression | undefined;
    let orderBy: OrderByItem[] | undefined;

    if (this.matchKeyword('FROM')) {
      const result = this.parseFromClause();
      from = result.tables;
      joins = result.joins.length > 0 ? result.joins : undefined;
    } else {
      throw this.error("Expected keyword 'FROM'");
    }

    if (this.matchKeyword('WHERE')) {
      where = this.parseCondition();
    }

    // Oracle CONNECT BY — handled by dialect
    const connectBy = this.parseConnectByClause();

    if (this.matchKeyword('GROUP')) {
      this.expectKeyword('BY');
      const parsed = this.parseGroupByClause();
      groupBy = parsed.expressions;
      groupingSets = parsed.sets;
    }

    if (this.matchKeyword('HAVING')) {
      having = this.parseCondition();
    }

    let orderSiblings = false;
    if (this.matchKeyword('ORDER')) {
      orderSiblings = this.matchKeyword('SIBLINGS');
      this.expectKeyword('BY');
      orderBy = this.parseOrderByList();
    }

    const fetch = this.parseFetchClause();
    const forUpdate = this.parseForUpdateClause();

    const stmt: SelectStatement = {
      type: 'SelectStatement',
      position: pos,
      withClause,
      distinct: distinct || undefined,
      columns,
      from,
      joins,
      where,
      connectBy: connectBy || undefined,
      groupBy,
      groupingSets,
      having,
      orderBy,
      ...(orderSiblings ? { orderSiblings } : {}),
      fetch: fetch || undefined,
      forUpdate: forUpdate || undefined,
    };

    return orderBy === undefined && !fetch ? this.parseSetOperation(stmt) : stmt;
  }

  protected parseWithClause(pos: import('../lexer/Token').SourcePosition): WithClause {
    const recursive = this.matchKeyword('RECURSIVE');
    const ctes: CTEDefinition[] = [];
    do {
      const cteName = this.expectPrincipalName();
      let columns: string[] | undefined;
      if (this.match(TokenType.LPAREN)) {
        columns = [];
        do {
          columns.push(this.expectIdentifier());
        } while (this.match(TokenType.COMMA));
        this.expect(TokenType.RPAREN);
      }
      this.expectKeyword('AS');
      this.expect(TokenType.LPAREN);
      const query = this.parseFactoredQuery();
      this.expect(TokenType.RPAREN);
      const search = this.parseCteSearchClause();
      const cycle = this.parseCteCycleClause();
      ctes.push({ type: 'CTEDefinition', position: pos, name: cteName, columns, query, ...(search ? { search } : {}), ...(cycle ? { cycle } : {}) });
    } while (this.match(TokenType.COMMA));
    return { type: 'WithClause', position: pos, recursive, ctes };
  }

  private inFactoredQuery = false;

  private parseFactoredQuery(): SelectStatement {
    this.inFactoredQuery = true;
    try {
      return this.parseSelect();
    } finally {
      this.inFactoredQuery = false;
    }
  }

  protected misplacedWithClause(_offset: number): Error {
    return this.error('Unsupported use of WITH clause');
  }

  private parseCteSearchClause(): CTEDefinition['search'] {
    if (!this.checkIdentifierOrKeyword('SEARCH')) return undefined;
    this.advance();
    const breadthFirst = this.matchWord('BREADTH');
    if (!breadthFirst) this.expectWord('DEPTH');
    this.expectWord('FIRST');
    this.expectKeyword('BY');
    const keys = this.parseOrderByList();
    this.expectKeyword('SET');
    const setOffset = this.current().position.offset;
    return { breadthFirst, keys, setName: this.expectIdentifier(), setOffset };
  }

  private parseCteCycleClause(): CTEDefinition['cycle'] {
    if (!this.checkIdentifierOrKeyword('CYCLE')) return undefined;
    this.advance();
    const columns: string[] = [];
    const columnOffsets: number[] = [];
    do {
      columnOffsets.push(this.current().position.offset);
      columns.push(this.expectIdentifier());
    } while (this.match(TokenType.COMMA));
    this.expectKeyword('SET');
    const setName = this.expectIdentifier();
    this.expectWord('TO');
    const markValue = this.parseExpression();
    this.expectKeyword('DEFAULT');
    const defaultValue = this.parseExpression();
    return { columns, columnOffsets, setName, markValue, defaultValue };
  }

  protected parseSelectList(): SelectItem[] {
    const items: SelectItem[] = [];
    do {
      items.push(this.parseSelectItem());
    } while (this.match(TokenType.COMMA));
    return items;
  }

  protected parseSelectItem(): SelectItem {
    const pos = this.current().position;

    // table.*
    if (this.check(TokenType.IDENTIFIER) && this.peekNext()?.type === TokenType.DOT && this.peekAt(2)?.type === TokenType.STAR) {
      const table = this.advance().value;
      this.advance(); // .
      this.advance(); // *
      const star: StarExpr = { type: 'Star', position: pos, table };
      return { type: 'SelectItem', position: pos, expr: star };
    }

    // *
    if (this.check(TokenType.STAR)) {
      this.advance();
      const star: StarExpr = { type: 'Star', position: pos };
      return { type: 'SelectItem', position: pos, expr: star };
    }

    const textStart = this.pos;
    const expr = this.parseExpression();
    this.rejectConditionInSelectList(expr, this.tokens[textStart].type === TokenType.LPAREN && this.tokens[this.pos - 1].type === TokenType.RPAREN && this.wrapsWholeItem(textStart));
    const writtenText = this.tokens.slice(textStart, this.pos)
      .map(t => (t.type === TokenType.STRING_LITERAL && !t.value.startsWith("'") ? `'${t.value.replace(/'/g, "''")}'` : t.value))
      .join('').replace(/\s+/g, '').toUpperCase();
    const sourceText = expr.type === 'SequenceExpr' ? expr.operation : writtenText;
    let alias: string | undefined;
    if (this.matchKeyword('AS')) {
      const unquoted = this.check(TokenType.IDENTIFIER);
      this.refuseReservedName(MISSING_FROM);
      alias = this.expectIdentifierOrString();
      if (unquoted) alias = this.foldUnquotedAlias(alias);
    } else if (this.check(TokenType.IDENTIFIER) && !RESERVED_WORDS.has(this.current().value.toUpperCase()) && !this.isStatementBoundary()) {
      alias = this.foldUnquotedAlias(this.advance().value);
    } else if (this.check(TokenType.KEYWORD) && !RESERVED_WORDS.has(this.current().value.toUpperCase()) && !SEMI_RESERVED_WORDS.has(this.current().value.toUpperCase()) && !WORDS_THAT_FOLLOW_A_SELECT_ITEM.has(this.current().value.toUpperCase()) && !this.isStatementBoundary()) {
      alias = this.foldUnquotedAlias(this.advance().value);
    } else if (this.check(TokenType.QUOTED_IDENTIFIER)) {
      alias = this.advance().value.slice(1, -1); // Remove quotes
    }
    return { type: 'SelectItem', position: pos, expr, alias, sourceText };
  }

  private wrapsWholeItem(start: number): boolean {
    let depth = 0;
    for (let i = start; i < this.pos; i++) {
      if (this.tokens[i].type === TokenType.LPAREN) depth++;
      else if (this.tokens[i].type === TokenType.RPAREN) depth--;
      if (depth === 0 && i < this.pos - 1) return false;
    }
    return depth === 0;
  }

  private rejectConditionInSelectList(expr: Expression, parenthesized: boolean): void {
    if (expr.type === 'UnaryExpr' && (expr.operator === 'NOT' || expr.operator === 'EXISTS')) {
      throw new ParserError('Unexpected token in expression', expr.position);
    }
    let target: Expression = expr.type === 'ParenExpr' ? expr.expr : expr;
    while (target.type === 'BinaryExpr' && (target.operator === 'AND' || target.operator === 'OR')) target = target.left;
    const isCondition = (target.type === 'BinaryExpr' && COMPARISON_OPERATORS.has(target.operator))
      || target.type === 'IsNullExpr' || target.type === 'BetweenExpr' || target.type === 'InExpr' || target.type === 'LikeExpr' || target.type === 'QuantifiedExpr';
    if (!isCondition) return;
    if (parenthesized) throw new ParserError('Expected RPAREN', target.position);
    const token = this.tokens.find(t => t.position === target.position) ?? this.current();
    throw new ParserError(`Unexpected token: ${token.value}`, target.position);
  }

  protected foldUnquotedAlias(alias: string): string { return alias; }

  protected parseFromClause(): { tables: TableReference[]; joins: JoinClause[] } {
    const tables: TableReference[] = [];
    const joins: JoinClause[] = [];

    tables.push(this.parseTableReference());

    // Additional tables (comma-join) or explicit joins
    while (true) {
      if (this.match(TokenType.COMMA)) {
        tables.push(this.parseTableReference());
        continue;
      }
      const join = this.tryParseJoin();
      if (join) {
        joins.push(join);
        continue;
      }
      break;
    }

    return { tables, joins };
  }

  protected parseTableReference(): TableReference {
    const pos = this.current().position;

    const lateral = this.checkKeyword('LATERAL') && this.peekNext()?.type === TokenType.LPAREN;
    if (lateral) this.advance();
    if (this.check(TokenType.LPAREN)) {
      this.advance();
      if (!this.check(TokenType.LPAREN) && !this.checkKeyword('SELECT') && !this.checkKeyword('WITH')) throw this.error(MISSING_TABLE_NAME);
      const query = this.parseSelect();
      this.parseViewRestriction();
      this.expect(TokenType.RPAREN);
      const pivot = this.parseOptionalPivot();
      const alias = this.parseOptionalAlias() ?? 'subquery';
      return { type: 'SubqueryTableRef', position: pos, query, alias, pivot: pivot ?? this.parseOptionalPivot(), ...(lateral ? { lateral: true } : {}) };
    }

    const dialectReference = this.parseDialectTableReference(pos);
    if (dialectReference !== null) return dialectReference;
    if (this.collectionQueryAhead()) return this.parseTableFunction(pos);


    if (this.current().value.toUpperCase() === 'JSON_TABLE' && this.peekNext()?.type === TokenType.LPAREN) return this.parseJsonTable(pos);

    if (this.matchKeyword('TABLE')) this.expect(TokenType.LPAREN);

    // schema.table or just table
    let schema: string | undefined;
    let name = this.expectObjectName(MISSING_TABLE_NAME);
    if (this.match(TokenType.DOT)) {
      schema = name;
      name = this.expectObjectName(MISSING_TABLE_NAME);
    }

    // DB link: @link_name
    let dbLink: string | undefined;
    if (this.match(TokenType.AT)) {
      dbLink = this.expectIdentifier();
    }

    const { partition, partitionFor, subpartition } = this.parsePartitionExtension();

    const versions = this.parseOptionalVersions();
    let asOf: import('./ASTNode').TableRef['asOf'];
    if (this.checkKeyword('AS') && this.peekNext()?.value?.toUpperCase() === 'OF') {
      this.advance();
      this.advance();
      const kind = this.matchKeyword('SCN') ? 'SCN' : (this.expectKeyword('TIMESTAMP'), 'TIMESTAMP');
      asOf = { kind: kind as 'SCN' | 'TIMESTAMP', expr: this.parseExpression() };
    }

    const sample = this.parseOptionalSample();
    const pivot = this.parseOptionalPivot();
    const alias = this.parseOptionalAlias();
    return { type: 'TableRef', position: pos, schema, name, alias, dbLink, partition, partitionFor, subpartition, ...(versions === undefined ? {} : { versions }), asOf, sample, pivot: pivot ?? this.parseOptionalPivot() };
  }

  private parseOptionalVersions(): import('./ASTNode').VersionsClause | undefined {
    if (!this.checkIdentifierOrKeyword('VERSIONS') || this.peekNext()?.value.toUpperCase() !== 'BETWEEN') return undefined;
    this.advance();
    this.advance();
    const kind = this.matchWord('SCN') ? 'SCN' : 'TIMESTAMP';
    if (kind === 'TIMESTAMP') this.expectKeyword('TIMESTAMP');
    const low = this.matchWord('MINVALUE') ? null : this.parseAddition();
    this.expectKeyword('AND');
    const high = this.matchWord('MAXVALUE') ? null : this.parseAddition();
    return { kind, low, high };
  }

  /** Match a word that may tokenize as a keyword OR a bare identifier
   *  (used for clause words the lexer does not reserve: ARCHIVE,
   *  PLUGGABLE, RETENTION, COLUMNS, ORDINALITY, …). */
  protected matchWord(word: string): boolean {
    if (this.checkIdentifierOrKeyword(word)) { this.advance(); return true; }
    return false;
  }

  protected expectWord(word: string): void {
    if (!this.matchWord(word)) {
      throw new Error(`Expected '${word}' but found '${this.current().value}'`);
    }
  }

  private parseOptionalSample(): import('./ASTNode').TableRef['sample'] {
    if (!this.checkIdentifierOrKeyword('SAMPLE') || this.peekNext()?.type !== TokenType.LPAREN && !(this.peekNext()?.value.toUpperCase() === 'BLOCK')) return undefined;
    this.advance();
    const block = this.matchWord('BLOCK');
    this.expect(TokenType.LPAREN);
    const percent = Number(this.expect(TokenType.NUMBER_LITERAL).value);
    this.expect(TokenType.RPAREN);
    let seed: number | undefined;
    if (this.matchWord('SEED')) {
      this.expect(TokenType.LPAREN);
      seed = Number(this.expect(TokenType.NUMBER_LITERAL).value);
      this.expect(TokenType.RPAREN);
    }
    return { percent, block, seed };
  }

  protected acceptsNamedArguments(_routine: string): boolean {
    return true;
  }

  private parseCallArguments(args: Expression[]): (string | null)[] | undefined {
    const names: (string | null)[] = [];
    do {
      const named = (this.check(TokenType.IDENTIFIER) || this.check(TokenType.KEYWORD)) && this.peekNext()?.type === TokenType.ASSOC_OP;
      names.push(named ? this.advance().value.toUpperCase() : null);
      if (named) this.advance();
      args.push(this.parseExpression());
    } while (this.match(TokenType.COMMA));
    return names.some(name => name !== null) ? names : undefined;
  }

  private parseRoutineArguments(): { args: Expression[]; argNames?: (string | null)[] } {
    const args: Expression[] = [];
    const argNames = this.check(TokenType.RPAREN) ? undefined : this.parseCallArguments(args);
    this.expect(TokenType.RPAREN);
    return argNames === undefined ? { args } : { args, argNames };
  }

  private parseTableFunction(pos: import('../lexer/Token').SourcePosition): import('./ASTNode').TableFunctionRef {
    this.advance();
    this.expect(TokenType.LPAREN);
    const source: import('./ASTNode').Expression = this.checkKeyword('SELECT')
      ? { type: 'SubqueryExpr', position: this.current().position, query: this.parseSelect() }
      : this.parseExpression();
    this.expect(TokenType.RPAREN);
    const call = source.type === 'FunctionCall' ? source : null;
    const named = source.type === 'Identifier' ? [source.schema, source.table, source.name].filter((part): part is string => part !== undefined) : [];
    const name = call === null ? named : [...(call.schema === undefined ? [] : [call.schema]), ...call.name.split('.')];
    const optional = this.outerJoinMarkAhead();
    if (optional) { this.advance(); this.advance(); this.advance(); }
    return { type: 'TableFunctionRef', position: pos, source, name, args: call?.args ?? [], argNames: call?.argNames, alias: this.parseOptionalAlias(), ...(optional ? { optional } : {}) };
  }

  protected parseDialectTableReference(_pos: import('../lexer/Token').SourcePosition): TableReference | null { return null; }

  private parseJsonTable(pos: import('../lexer/Token').SourcePosition): import('./ASTNode').JsonTableRef {
    this.advance();
    this.expect(TokenType.LPAREN);
    const document = this.parseExpression();
    if (this.matchWord('FORMAT')) this.expectWord('JSON');
    this.expect(TokenType.COMMA);
    const path = this.expectStringLiteralText();
    while (!this.checkIdentifierOrKeyword('COLUMNS') && !this.check(TokenType.EOF)) this.advance();
    this.expectWord('COLUMNS');
    const columns = this.parseJsonTableColumns();
    this.expect(TokenType.RPAREN);
    return { type: 'JsonTableRef', position: pos, document, path, columns, alias: this.parseOptionalAlias() };
  }

  private parseJsonTableColumns(): import('./ASTNode').JsonTableColumn[] {
    this.expect(TokenType.LPAREN);
    const columns: import('./ASTNode').JsonTableColumn[] = [];
    do {
      if (this.checkIdentifierOrKeyword('NESTED')) {
        this.advance();
        this.matchWord('PATH');
        const path = this.expectStringLiteralText();
        this.expectWord('COLUMNS');
        columns.push({ name: '', kind: 'NESTED', path, nested: this.parseJsonTableColumns() });
        continue;
      }
      const name = this.expectIdentifier();
      if (this.matchWord('FOR')) {
        this.expectWord('ORDINALITY');
        columns.push({ name: name.toUpperCase(), kind: 'ORDINALITY' });
        continue;
      }
      const type = this.parseTypeSpec();
      const exists = this.matchWord('EXISTS');
      if (this.matchWord('FORMAT')) this.expectWord('JSON');
      this.expectWord('PATH');
      const path = this.expectStringLiteralText();
      let defaultOnEmpty: string | number | null | undefined;
      while (!this.check(TokenType.COMMA) && !this.check(TokenType.RPAREN) && !this.check(TokenType.EOF)) {
        if (this.matchWord('DEFAULT')) {
          const literal = this.advance();
          defaultOnEmpty = literal.type === TokenType.NUMBER_LITERAL ? Number(literal.value) : literal.value.slice(1, -1).replace(/''/g, "'");
        } else this.advance();
      }
      columns.push({ name: name.toUpperCase(), kind: exists ? 'EXISTS' : 'PATH', type, path, defaultOnEmpty });
    } while (this.match(TokenType.COMMA));
    this.expect(TokenType.RPAREN);
    return columns;
  }

  private pivotAhead(): boolean {
    const word = this.current().value.toUpperCase();
    if (this.current().type === TokenType.STRING_LITERAL) return false;
    const next = this.peekNext();
    if (word === 'PIVOT') return next?.type === TokenType.LPAREN || next?.value.toUpperCase() === 'XML';
    if (word === 'UNPIVOT') return next?.type === TokenType.LPAREN || ['INCLUDE', 'EXCLUDE'].includes(next?.value.toUpperCase() ?? '');
    return false;
  }

  private pivotLabel(): string {
    const quoted = this.check(TokenType.QUOTED_IDENTIFIER) || this.check(TokenType.STRING_LITERAL);
    const label = this.expectIdentifierOrString();
    return quoted ? label : label.toUpperCase();
  }

  protected parseOptionalPivot(): import('./ASTNode').PivotClause | undefined {
    if (!this.pivotAhead()) return undefined;
    const unpivot = this.current().value.toUpperCase() === 'UNPIVOT';
    this.advance();
    const literalOf = (): string | number | null => {
      const expression = this.parseExpression();
      if (expression.type === 'Literal') return expression.value as string | number | null;
      if (expression.type === 'Identifier') return expression.name;
      throw new ParserError('Expected a literal in the pivot list', this.current().position);
    };
    const nameList = (): string[] => {
      if (this.match(TokenType.LPAREN)) {
        const names = this.parseIdentifierList();
        this.expect(TokenType.RPAREN);
        return names;
      }
      return [this.expectIdentifier()];
    };
    if (unpivot) {
      let includeNulls = false;
      if (this.matchKeyword('INCLUDE')) { this.expectIdentifierOrKeyword(); includeNulls = true; } else if (this.matchKeyword('EXCLUDE')) this.expectIdentifierOrKeyword();
      this.expect(TokenType.LPAREN);
      const valueColumns = nameList();
      this.expectKeyword('FOR');
      const keyColumns = nameList();
      this.expectKeyword('IN');
      this.expect(TokenType.LPAREN);
      const entries: { columns: string[]; labels: Array<string | number | null> }[] = [];
      do {
        const columns = nameList();
        let labels: Array<string | number | null> = keyColumns.length === 1 ? [columns.map(column => column.toUpperCase()).join('_')] : columns.map(column => column.toUpperCase());
        if (this.matchKeyword('AS')) {
          labels = [];
          if (this.match(TokenType.LPAREN)) {
            do { labels.push(literalOf()); } while (this.match(TokenType.COMMA));
            this.expect(TokenType.RPAREN);
          } else labels.push(literalOf());
        }
        entries.push({ columns, labels });
      } while (this.match(TokenType.COMMA));
      this.expect(TokenType.RPAREN);
      this.expect(TokenType.RPAREN);
      return { kind: 'UNPIVOT', includeNulls, valueColumns, keyColumns, entries };
    }
    this.expect(TokenType.LPAREN);
    const aggregates: import('./ASTNode').PivotAggregate[] = [];
    do {
      const fn = this.expectIdentifierOrKeyword().toUpperCase();
      this.expect(TokenType.LPAREN);
      let column: string | undefined;
      let star = false;
      if (this.match(TokenType.STAR)) star = true; else column = this.expectIdentifier();
      this.expect(TokenType.RPAREN);
      const alias = this.matchKeyword('AS') ? this.pivotLabel() : (this.check(TokenType.IDENTIFIER) && !this.checkKeyword('FOR') && this.current().value.toUpperCase() !== 'FOR' ? this.advance().value.toUpperCase() : undefined);
      aggregates.push({ fn, column, star, alias });
    } while (this.match(TokenType.COMMA));
    this.expectKeyword('FOR');
    const forColumns = nameList();
    this.expectKeyword('IN');
    this.expect(TokenType.LPAREN);
    const values: import('./ASTNode').PivotValue[][] = [];
    do {
      const group: import('./ASTNode').PivotValue[] = [];
      const parenthesised = this.match(TokenType.LPAREN);
      do { group.push({ literal: literalOf() }); } while (parenthesised && this.match(TokenType.COMMA));
      if (parenthesised) this.expect(TokenType.RPAREN);
      if (this.matchKeyword('AS')) group[0].label = this.pivotLabel();
      else if (this.check(TokenType.IDENTIFIER) && !this.isStatementBoundary()) group[0].label = this.advance().value.toUpperCase();
      values.push(group);
    } while (this.match(TokenType.COMMA));
    this.expect(TokenType.RPAREN);
    this.expect(TokenType.RPAREN);
    return { kind: 'PIVOT', aggregates, forColumns, values };
  }

  protected tryParseJoin(): JoinClause | null {
    const pos = this.current().position;
    let joinType: JoinClause['joinType'] = 'INNER';
    let hasJoinKeyword = false;
    let natural = false;

    if (this.matchKeyword('NATURAL')) {
      natural = true;
      if (this.matchKeyword('LEFT')) joinType = 'LEFT';
      else if (this.matchKeyword('RIGHT')) joinType = 'RIGHT';
      else if (this.matchKeyword('FULL')) joinType = 'FULL';
      else this.matchKeyword('INNER');
      this.matchKeyword('OUTER');
      hasJoinKeyword = true;
    } else if (this.matchKeyword('INNER')) {
      joinType = 'INNER'; hasJoinKeyword = true;
    } else if (this.matchKeyword('LEFT')) {
      joinType = 'LEFT'; this.matchKeyword('OUTER'); hasJoinKeyword = true;
    } else if (this.matchKeyword('RIGHT')) {
      joinType = 'RIGHT'; this.matchKeyword('OUTER'); hasJoinKeyword = true;
    } else if (this.matchKeyword('FULL')) {
      joinType = 'FULL'; this.matchKeyword('OUTER'); hasJoinKeyword = true;
    } else if (this.matchKeyword('CROSS')) {
      joinType = 'CROSS'; hasJoinKeyword = true;
    } else if (this.checkKeyword('OUTER') && this.peekNext()?.value.toUpperCase() === 'APPLY') {
      this.advance(); joinType = 'LEFT'; hasJoinKeyword = true;
    }

    if (hasJoinKeyword && (joinType === 'CROSS' || joinType === 'LEFT') && this.matchKeyword('APPLY')) {
      const table = this.parseTableReference();
      if (table.type !== 'SubqueryTableRef') throw this.error('Expected subquery after APPLY');
      return { type: 'JoinClause', position: pos, joinType, table: { ...table, lateral: true } };
    }

    if (!this.matchKeyword('JOIN')) {
      if (hasJoinKeyword) throw this.error('Expected JOIN');
      return null;
    }

    const table = this.parseTableReference();
    let on: Expression | undefined;
    let using: string[] | undefined;

    if (joinType !== 'CROSS' && this.matchKeyword('ON')) {
      on = this.parseCondition();
    } else if (joinType !== 'CROSS' && this.matchKeyword('USING')) {
      this.expect(TokenType.LPAREN);
      using = [];
      do { using.push(this.expectIdentifier()); } while (this.match(TokenType.COMMA));
      this.expect(TokenType.RPAREN);
    }

    return { type: 'JoinClause', position: pos, joinType, natural: natural || undefined, table, on, using };
  }

  protected parseOrderByList(): OrderByItem[] {
    const items: OrderByItem[] = [];
    do {
      const pos = this.current().position;
      const expr = this.parseExpression();
      let direction: 'ASC' | 'DESC' = 'ASC';
      if (this.matchKeyword('DESC')) direction = 'DESC';
      else this.matchKeyword('ASC');
      let nullsPosition: 'FIRST' | 'LAST' | undefined;
      if (this.matchKeyword('NULLS')) {
        if (this.matchKeyword('FIRST')) nullsPosition = 'FIRST';
        else { this.expectKeyword('LAST'); nullsPosition = 'LAST'; }
      }
      items.push({ type: 'OrderByItem', position: pos, expr, direction, nullsPosition });
    } while (this.match(TokenType.COMMA));
    return items;
  }

  protected parseFetchClause(): SelectStatement['fetch'] | null {
    // OFFSET n ROWS
    let offset: Expression | undefined;
    if (this.matchKeyword('OFFSET')) {
      offset = this.parseExpression();
      if (!this.matchKeyword('ROWS')) this.matchKeyword('ROW');
    }
    // FETCH FIRST/NEXT n ROWS ONLY/WITH TIES
    if (this.matchKeyword('FETCH')) {
      if (!this.matchKeyword('FIRST')) this.matchKeyword('NEXT');
      const count: Expression = this.checkKeyword('ROW') || this.checkKeyword('ROWS') ? { type: 'Literal', value: 1, position: this.current().position } as Expression : this.parseExpression();
      const percent = this.matchKeyword('PERCENT');
      if (!this.matchKeyword('ROWS')) this.matchKeyword('ROW');
      const withTies = this.matchKeyword('WITH') ? (this.expectKeyword('TIES'), true) : (this.matchKeyword('ONLY'), false);
      return { offset, count, percent: percent || undefined, withTies: withTies || undefined };
    }
    if (offset) return { offset };
    return null;
  }

  protected parseForUpdateClause(): SelectStatement['forUpdate'] | null {
    if (!this.matchKeyword('FOR')) return null;
    this.expectKeyword('UPDATE');
    let columns: string[] | undefined;
    if (this.matchKeyword('OF')) {
      columns = [];
      do {
        let column = this.expectIdentifier();
        while (this.match(TokenType.DOT)) column = this.expectIdentifier();
        columns.push(column);
      } while (this.match(TokenType.COMMA));
    }
    let wait: number | 'NOWAIT' | 'SKIP_LOCKED' | undefined;
    if (this.matchKeyword('NOWAIT')) wait = 'NOWAIT';
    else if (this.matchKeyword('SKIP')) { this.expectKeyword('LOCKED'); wait = 'SKIP_LOCKED'; }
    else if (this.matchKeyword('WAIT')) { wait = Number(this.expect(TokenType.NUMBER_LITERAL).value); }
    return { columns, wait };
  }

  protected parseSetOperation(first: SelectStatement, enclosedFrom?: number): SelectStatement {
    let query = first;
    let enclosed = enclosedFrom !== undefined;
    for (let op = this.matchSetOperator(); op !== null; op = this.matchSetOperator()) {
      if (enclosed && query === first) {
        this.refuseOwnWithClause(first, this.previousClosingAt);
        query = this.asOperand(first, enclosedFrom!, false);
      }
      enclosed = this.check(TokenType.LPAREN);
      if (enclosed) {
        const start = this.pos + 1;
        const right = this.parseEnclosedQuery();
        this.refuseOwnWithClause(right);
        query = withOperand(query, op, this.asOperand(right, start, true));
        continue;
      }
      if (this.checkKeyword('WITH')) {
        this.parseWithClause(this.advance().position);
        throw this.misplacedWithClause(this.current().position.offset);
      }
      this.expectKeyword('SELECT');
      this.pos--;
      query = withOperand(query, op, this.parseSelect());
    }
    return enclosed ? this.withClosingClauses(query, enclosedFrom) : query;
  }

  private matchSetOperator(): SetOperator | null {
    if (this.matchKeyword('UNION')) return this.matchKeyword('ALL') ? 'UNION_ALL' : 'UNION';
    if (this.matchKeyword('INTERSECT')) return 'INTERSECT';
    return this.matchKeyword('MINUS') ? 'MINUS' : null;
  }

  protected queryEnclosedAhead(): boolean {
    let at = this.pos;
    while (this.tokens[at]?.type === TokenType.LPAREN) at++;
    return at > this.pos && this.tokens[at]?.type === TokenType.KEYWORD && /^(?:SELECT|WITH)$/i.test(this.tokens[at].value);
  }

  private queryAhead(): boolean {
    if (this.checkKeyword('SELECT') || this.checkKeyword('WITH')) return true;
    if (!this.queryEnclosedAhead()) return false;
    let at = this.pos;
    for (let depth = 0; at < this.tokens.length; at++) {
      if (this.tokens[at].type === TokenType.LPAREN) depth++;
      else if (this.tokens[at].type === TokenType.RPAREN && --depth === 0) break;
    }
    const after = this.tokens[at + 1];
    return after?.type === TokenType.RPAREN || (after?.type === TokenType.KEYWORD && /^(?:UNION|INTERSECT|MINUS|ORDER|FETCH|OFFSET)$/i.test(after.value));
  }

  private parseEnclosedQuery(): SelectStatement {
    this.expect(TokenType.LPAREN);
    const query = this.parseSelect();
    this.previousClosingAt = this.current().position.offset;
    this.expect(TokenType.RPAREN);
    return query;
  }

  private previousClosingAt = 0;

  private refuseOwnWithClause(query: SelectStatement, at = this.previousClosingAt): void {
    if (query.withClause !== undefined) throw this.misplacedWithClause(at);
  }

  private asOperand(query: SelectStatement, from: number, onTheRight: boolean): SelectStatement {
    const last = lastOperand(query);
    if (last.orderBy !== undefined) throw this.misplacedOrderBy(from);
    return last.fetch !== undefined || (onTheRight && query.setOp !== undefined) ? derivedFrom(query) : query;
  }

  private withClosingClauses(query: SelectStatement, from: number | undefined): SelectStatement {
    const orderBy = this.matchKeyword('ORDER') ? (this.expectKeyword('BY'), this.parseOrderByList()) : undefined;
    const fetch = this.parseFetchClause() ?? undefined;
    if (orderBy === undefined && fetch === undefined) return query;
    const last = lastOperand(query);
    if (last.orderBy !== undefined && orderBy !== undefined && from !== undefined) throw this.misplacedOrderBy(from);
    return withLastOperand(last.orderBy !== undefined || last.fetch !== undefined ? derivedFrom(query) : query, operand => ({ ...operand, orderBy, fetch }));
  }

  /** Oracle CONNECT BY — base implementation returns null. Override in OracleParser. */
  protected parseConnectByClause(): import('./ASTNode').ConnectByClause | null {
    return null;
  }

  // ── INSERT ────────────────────────────────────────────────────────

  protected parseInsert(): InsertStatement {
    const pos = this.current().position;
    this.expectKeyword('INSERT');
    if (this.checkIdentifierOrKeyword('ALL') || this.checkIdentifierOrKeyword('FIRST')) return this.parseMultiTableInsert(pos);
    this.expectKeyword('INTO');

    const table = this.parseDmlTarget();
    const columnTargets = !this.queryEnclosedAhead() && this.match(TokenType.LPAREN) ? this.parseColumnTargets() : undefined;
    const columns = columnTargets?.map(target => target.column);

    let values: Expression[][] | undefined;
    let query: SelectStatement | undefined;

    if (this.matchKeyword('VALUES')) {
      values = [];
      do {
        this.expect(TokenType.LPAREN);
        values.push(this.parseExpressionList());
        this.expectEndOfValues();
      } while (this.match(TokenType.COMMA));
    } else if (this.checkKeyword('SELECT') || this.checkKeyword('WITH') || this.queryEnclosedAhead()) {
      query = this.parseSelect();
    } else {
      throw this.error("Expected keyword 'VALUES'");
    }

    const returning = this.parseReturningClause();
    const errorLogging = this.parseErrorLoggingClause();
    return { type: 'InsertStatement', position: pos, table, columns, ...(columnTargets === undefined ? {} : { columnTargets }), values, query, returning: returning || undefined, ...(errorLogging === null ? {} : { errorLogging }) };
  }

  private expectEndOfValues(): void {
    if (!this.match(TokenType.RPAREN)) throw this.error('Expected COMMA in VALUES');
  }

  protected parseMultiTableInsert(pos: import('../lexer/Token').SourcePosition): InsertStatement {
    const mode = this.advance().value.toUpperCase() === 'FIRST' ? 'FIRST' : 'ALL';
    const targets = (): import('./ASTNode').MultiInsertTarget[] => {
      const list: import('./ASTNode').MultiInsertTarget[] = [];
      while (this.matchKeyword('INTO')) {
        const table = this.parseTableRefSimple(false);
        const columnTargets = this.match(TokenType.LPAREN) ? this.parseColumnTargets() : undefined;
        let values: Expression[] | undefined;
        if (this.matchKeyword('VALUES')) {
          this.expect(TokenType.LPAREN);
          values = this.parseExpressionList();
          this.expectEndOfValues();
        }
        list.push({ table, columns: columnTargets?.map(target => target.column), ...(columnTargets === undefined ? {} : { columnTargets }), values, errorLogging: this.parseErrorLoggingClause() ?? undefined });
      }
      return list;
    };
    const clauses: import('./ASTNode').MultiInsert['clauses'] = [];
    let otherwise: import('./ASTNode').MultiInsertTarget[] = [];
    if (this.checkKeyword('WHEN')) {
      while (this.matchKeyword('WHEN')) {
        const when = this.parseExpression();
        this.expectKeyword('THEN');
        clauses.push({ when, targets: targets() });
      }
      if (this.matchKeyword('ELSE')) otherwise = targets();
    } else {
      clauses.push({ targets: targets() });
    }
    const query = this.parseSelect();
    const first = clauses[0]?.targets[0] ?? otherwise[0];
    return { type: 'InsertStatement', position: pos, table: first.table, multi: { mode, clauses, otherwise, query } };
  }

  // ── UPDATE ────────────────────────────────────────────────────────

  protected parseUpdate(): UpdateStatement {
    const pos = this.current().position;
    this.expectKeyword('UPDATE');
    const table = this.parseDmlTarget();
    this.expectKeyword('SET');
    const assignments = this.parseAssignmentList();
    let where: Expression | undefined;
    if (this.matchKeyword('WHERE')) where = this.parseCondition();
    const returning = this.parseReturningClause();
    return { type: 'UpdateStatement', position: pos, table, assignments, where, returning: returning || undefined, errorLogging: this.parseErrorLoggingClause() ?? undefined };
  }

  // ── DELETE ────────────────────────────────────────────────────────

  protected parseDelete(): DeleteStatement {
    const pos = this.current().position;
    this.expectKeyword('DELETE');
    this.matchKeyword('FROM');
    const table = this.parseDmlTarget();
    let where: Expression | undefined;
    if (this.matchKeyword('WHERE')) where = this.parseCondition();
    const returning = this.parseReturningClause();
    return { type: 'DeleteStatement', position: pos, table, where, returning: returning || undefined, errorLogging: this.parseErrorLoggingClause() ?? undefined };
  }

  // ── CREATE ────────────────────────────────────────────────────────

  protected parseCreate(): Statement {
    const pos = this.current().position;
    this.expectKeyword('CREATE');
    const orReplace = this.matchKeyword('OR') ? (this.expectKeyword('REPLACE'), true) : false;
    if (orReplace && this.checkKeyword('TABLE')) throw this.error('Invalid option after OR REPLACE');
    const force = this.parseCreateViewModifiers();

    if (this.matchKeyword('TABLE')) return this.parseCreateTable(pos, orReplace);
    if (this.matchKeyword('GLOBAL')) {
      this.expectKeyword('TEMPORARY');
      this.expectKeyword('TABLE');
      return { ...this.parseCreateTable(pos, orReplace, true), temporary: true };
    }
    if (this.matchKeyword('VIEW')) return this.parseCreateView(pos, orReplace, force);
    if (this.matchKeyword('INDEX')) return this.parseCreateIndex(pos, false, false);
    if (this.matchKeyword('UNIQUE')) { this.expectKeyword('INDEX'); return this.parseCreateIndex(pos, true, false); }
    if (this.matchKeyword('BITMAP')) { this.expectKeyword('INDEX'); return this.parseCreateIndex(pos, false, true); }
    if (this.matchKeyword('SEQUENCE')) return this.parseCreateSequence(pos);
    if (this.matchKeyword('USER')) return this.parseCreateUser(pos);
    if (this.matchKeyword('ROLE')) return this.parseCreateRole(pos);
    if (this.matchKeyword('PROFILE')) return this.parseCreateProfile(pos);

    // Delegate to dialect for TABLESPACE, PROCEDURE, FUNCTION, PACKAGE, TRIGGER, etc.
    const dialectResult = this.parseDialectCreate(pos, orReplace);
    if (dialectResult) return dialectResult;

    throw this.error(`Unsupported CREATE target: ${this.current().value}`);
  }

  private matchModifierWord(word: string): boolean {
    if (!this.checkIdentifierOrKeyword(word)) return false;
    this.advance();
    return true;
  }

  private parseCreateViewModifiers(): boolean {
    let force = false;
    for (;;) {
      if (this.checkIdentifierOrKeyword('NO') && this.peekNext()?.value.toUpperCase() === 'FORCE') {
        this.advance(); this.advance(); force = false;
      } else if (this.matchModifierWord('FORCE')) {
        force = true;
      } else if (this.matchModifierWord('EDITIONABLE') || this.matchModifierWord('NONEDITIONABLE')
          || this.matchModifierWord('EDITIONING')) {
        continue;
      } else {
        return force;
      }
    }
  }

  /** Override for dialect-specific CREATE targets. */
  protected parseDialectCreate(_pos: import('../lexer/Token').SourcePosition, _orReplace: boolean): Statement | null {
    return null;
  }

  protected parseCreateTable(pos: import('../lexer/Token').SourcePosition, _orReplace: boolean, temporary = false): import('./ASTNode').CreateTableStatement {
    let schema: string | undefined;
    let name = this.expectObjectName(MISSING_TABLE_NAME);
    if (this.match(TokenType.DOT)) { schema = name; name = this.expectObjectName(MISSING_TABLE_NAME); }
    this.parseSharingClause();

    const fromQuery = this.createsTableFromQuery();
    const columns: ColumnDefinition[] = [];
    const constraints: TableConstraint[] = [];
    if (!fromQuery || this.check(TokenType.LPAREN)) {
      this.expect(TokenType.LPAREN);
      do {
        // Table-level constraint?
        if (this.atTableConstraint()) {
          constraints.push(this.parseTableConstraint());
        } else {
          columns.push(this.parseColumnDefinition(fromQuery));
        }
      } while (this.match(TokenType.COMMA));
      this.expect(TokenType.RPAREN);
    }

    const properties = this.parseTableProperties(temporary, declaresPrimaryKey(columns, constraints));
    if (!fromQuery) return { type: 'CreateTableStatement', position: pos, schema, name, columns, constraints, ...properties };
    this.expectKeyword('AS');
    return { type: 'CreateTableStatement', position: pos, schema, name, columns, constraints, ...properties, asSelect: this.parseSelect() };
  }

  protected parseExternalOrganization(_temporary: boolean): import('./ASTNode').ExternalTableClause {
    this.advance();
    return {};
  }

  protected parseExternalTableOption(_clause: import('./ASTNode').ExternalTableClause): boolean {
    return false;
  }

  protected parseExternalAlteration(): import('./ASTNode').ExternalTableClause | undefined {
    return undefined;
  }

  protected parseSharingClause(): void {
    return;
  }

  protected createsTableFromQuery(): boolean {
    let depth = 0;
    for (let at = this.pos; at < this.tokens.length; at++) {
      const token = this.tokens[at];
      if (token.type === TokenType.LPAREN) depth++;
      else if (token.type === TokenType.RPAREN) depth--;
      else if (depth === 0 && this.isAsBeforeQuery(at)) return true;
    }
    return false;
  }

  protected isAsBeforeQuery(at: number): boolean {
    if (this.tokens[at]?.type !== TokenType.KEYWORD || this.tokens[at].value.toUpperCase() !== 'AS') return false;
    const next = this.tokens[at + 1];
    return next === undefined || next.type === TokenType.LPAREN || next.type === TokenType.EOF || next.type === TokenType.SEMICOLON || ['SELECT', 'WITH'].includes(next.value.toUpperCase());
  }

  private parseTableProperties(temporary: boolean, hasPrimaryKey: boolean, enclosed = false): import('./ASTNode').TableProperties {
    let tablespace: string | undefined;
    let partitioning: import('./ASTNode').PartitioningClause | undefined;
    let onCommit: 'DELETE_ROWS' | 'PRESERVE_ROWS' | undefined;
    let organizationIndex: boolean | undefined;
    let external: import('./ASTNode').ExternalTableClause | undefined;
    const indexOrganization: import('./ASTNode').IndexOrganizationOptions = {};
    const lobStorage: { columns: string[]; options: import('./ASTNode').LobStorageOptions }[] = [];
    const physical: import('./ASTNode').PhysicalAttributes = {};
    let compress: string | undefined;
    let hybridColumnar: boolean | undefined;
    let rowMovement: boolean | undefined;
    let segmentCreation: 'IMMEDIATE' | 'DEFERRED' | undefined;
    let cluster: import('./ASTNode').ClusterPlacement | undefined;
    const nestedTables: import('./ASTNode').NestedTableStorageClause[] = [];
    const optionsStart = this.pos;
    let safety = 1000;
    while (--safety > 0 && !this.check(TokenType.SEMICOLON) && !this.check(TokenType.EOF) && !this.isAsBeforeQuery(this.pos) && !(enclosed && this.check(TokenType.RPAREN))) {
      if (external !== undefined && this.parseExternalTableOption(external)) continue;
      if (cluster !== undefined) this.refuseOptionOfClusteredTable();
      else {
        cluster = this.parseClusterPlacement(this.pos > optionsStart && rowMovement === undefined && compress === undefined, organizationIndex === true);
        if (cluster !== undefined) continue;
      }
      if (this.nestedTableClauseAhead()) { nestedTables.push(this.parseNestedTableClause()); continue; }
      if (this.matchKeyword('TABLESPACE')) { tablespace = this.expectIdentifier(); continue; }
      if (organizationIndex && this.parseIndexOrganizationOption(indexOrganization)) continue;
      if (this.checkIdentifierOrKeyword('LOB') && this.peekNext()?.type === TokenType.LPAREN) { lobStorage.push(this.parseLobStorageClause()); continue; }
      if (organizationIndex && this.checkIdentifierOrKeyword('PCTUSED')) throw this.error(OPTION_REFUSED_BY_INDEX_ORGANIZATION);
      if (this.parsePhysicalAttribute(physical)) continue;
      if (this.checkIdentifierOrKeyword('SEGMENT') && this.peekNext()?.value.toUpperCase() === 'CREATION') {
        this.advance(); this.advance();
        segmentCreation = this.advance().value.toUpperCase() === 'IMMEDIATE' ? 'IMMEDIATE' : 'DEFERRED';
        continue;
      }
      if (this.matchKeyword('NOCOMPRESS')) { compress = 'NONE'; continue; }
      if (this.checkKeyword('COMPRESS') || (this.checkIdentifierOrKeyword('ROW') && this.peekNext()?.value.toUpperCase() === 'STORE')) {
        const rowStore = this.matchKeyword('ROW');
        if (rowStore) this.advance();
        if (rowStore && !this.checkKeyword('COMPRESS')) continue;
        this.expectKeyword('COMPRESS');
        if (this.checkKeyword('FOR') && /^(?:QUERY|ARCHIVE)$/i.test(this.peekNext()?.value ?? '')) hybridColumnar = true;
        const words: string[] = [];
        while (this.checkIdentifierOrKeyword('BASIC') || this.checkIdentifierOrKeyword('ADVANCED') || this.checkKeyword('FOR') || this.checkIdentifierOrKeyword('OLTP')) words.push(this.advance().value.toUpperCase());
        compress = words.filter(word => word !== 'FOR').join(' ') || 'BASIC';
        continue;
      }
      if ((this.checkKeyword('ENABLE') || this.checkKeyword('DISABLE')) && this.peekNext()?.value.toUpperCase() === 'ROW') {
        rowMovement = this.advance().value.toUpperCase() === 'ENABLE';
        this.advance(); this.expectKeyword('MOVEMENT');
        continue;
      }
      if (this.checkKeyword('ON') && this.peekNext()?.value.toUpperCase() === 'COMMIT') {
        if (!temporary) throw this.error(INVALID_TABLE_OPTION);
        this.advance(); this.advance();
        onCommit = this.matchKeyword('PRESERVE') ? 'PRESERVE_ROWS' : (this.expectKeyword('DELETE'), 'DELETE_ROWS');
        this.matchKeyword('ROWS');
        continue;
      }
      if (this.checkIdentifierOrKeyword('ORGANIZATION')) {
        this.advance();
        if (this.checkKeyword('INDEX') && !hasPrimaryKey) throw this.error(INDEX_ORGANIZED_WITHOUT_KEY);
        if (this.matchKeyword('INDEX')) organizationIndex = true;
        else if (this.checkIdentifierOrKeyword('EXTERNAL')) external = this.parseExternalOrganization(temporary);
        else if (this.checkIdentifierOrKeyword('HEAP')) this.advance();
        else throw this.error(INVALID_TABLE_OPTION);
        continue;
      }
      if (this.matchKeyword('PARTITION')) {
        this.expectKeyword('BY');
        partitioning = this.parsePartitioningClause();
        continue;
      }
      if (this.check(TokenType.LPAREN)) { this.skipParenthesised(); continue; }
      this.requireTableOption();
      this.advance();
    }

    return {
      cluster, tablespace, partitioning, onCommit, organizationIndex, external,
      indexOrganization: organizationIndex ? indexOrganization : undefined, lobStorage: lobStorage.length > 0 ? lobStorage : undefined,
      physical: Object.keys(physical).length > 0 ? physical : undefined, compress, hybridColumnar, rowMovement, segmentCreation,
      ...(nestedTables.length > 0 ? { nestedTables } : {}),
    };
  }

  private nestedTableClauseAhead(): boolean {
    return this.checkIdentifierOrKeyword('NESTED') && this.peekNext()?.value.toUpperCase() === 'TABLE';
  }

  private parseNestedTableClause(): import('./ASTNode').NestedTableStorageClause {
    this.advance(); this.advance();
    const position = this.current().position;
    const item = [this.expectIdentifier().toUpperCase()];
    while (this.match(TokenType.DOT)) item.push(this.expectIdentifier().toUpperCase());
    this.expectWord('STORE');
    this.expectKeyword('AS');
    const storageOffset = this.current().position.offset;
    const storageTable = this.expectIdentifier().toUpperCase();
    const clause: import('./ASTNode').NestedTableStorageClause = { type: 'NestedTableStorageClause', position, item, storageTable, storageOffset, locator: false, constraints: [] };
    if (this.match(TokenType.LPAREN)) this.parseNestedTableProperties(clause);
    if (this.matchKeyword('RETURN')) {
      this.matchKeyword('AS');
      clause.locator = this.advance().value.toUpperCase() === 'LOCATOR';
    }
    return clause;
  }

  private parseNestedTableProperties(clause: import('./ASTNode').NestedTableStorageClause): void {
    if (this.check(TokenType.LPAREN) && this.constraintFollows(this.peekNext()?.value)) {
      this.advance();
      do clause.constraints.push(this.parseTableConstraint()); while (this.match(TokenType.COMMA));
      this.expect(TokenType.RPAREN);
    }
    const properties = this.parseTableProperties(false, declaresPrimaryKey([], clause.constraints), true);
    clause.organizationIndex = properties.organizationIndex;
    clause.tablespace = properties.tablespace?.toUpperCase();
    this.expect(TokenType.RPAREN);
  }

  private constraintFollows(word: string | undefined): boolean {
    return /^(?:CONSTRAINT|PRIMARY|UNIQUE|CHECK)$/i.test(word ?? '');
  }

  private parseAddedNestedTables(): { nestedTables?: import('./ASTNode').NestedTableStorageClause[] } {
    const nestedTables: import('./ASTNode').NestedTableStorageClause[] = [];
    while (this.nestedTableClauseAhead()) nestedTables.push(this.parseNestedTableClause());
    return nestedTables.length === 0 ? {} : { nestedTables };
  }

  private requireTableOption(): void {
    const word = this.current().value.toUpperCase();
    const known = TABLE_OPTION_WORDS.has(word) || (word === 'NO' && this.peekNext()?.value.toUpperCase() === 'INMEMORY');
    const rowClause = word === 'ROW' && /^(?:ARCHIVAL|STORE)$/i.test(this.peekNext()?.value ?? '');
    if (word === 'MEMOPTIMIZE') throw this.error(MEMOPTIMIZED_ROWSTORE);
    if ((word === 'ENABLE' || word === 'DISABLE') && this.peekNext()?.type === TokenType.EOF) { this.advance(); throw this.error(MISSING_TABLE_OPTION_KEYWORD); }
    if (word === 'ROW' && !rowClause) this.advance();
    if (!known && !rowClause) throw this.error(INVALID_TABLE_OPTION);
  }

  protected skipParenthesised(): void {
    if (!this.match(TokenType.LPAREN)) return;
    let depth = 1;
    while (depth > 0 && !this.check(TokenType.EOF)) {
      if (this.match(TokenType.LPAREN)) depth++;
      else if (this.match(TokenType.RPAREN)) depth--;
      else this.advance();
    }
  }

  protected parsePhysicalAttribute(into: import('./ASTNode').PhysicalAttributes): boolean {
    const number = (): number => Number(this.expect(TokenType.NUMBER_LITERAL).value);
    if (this.matchWord('PCTFREE')) into.pctFree = number();
    else if (this.matchWord('PCTUSED')) into.pctUsed = number();
    else if (this.matchWord('INITRANS')) into.initTrans = number();
    else if (this.matchWord('MAXTRANS')) into.maxTrans = number();
    else if (this.matchKeyword('LOGGING')) into.logging = true;
    else if (this.matchKeyword('NOLOGGING')) into.logging = false;
    else if (this.matchWord('CACHE')) into.cache = true;
    else if (this.matchWord('NOCACHE')) into.cache = false;
    else if (this.matchWord('NOPARALLEL')) Object.assign(into, { parallel: 1, parallelInstances: 1 });
    else if (this.matchWord('PARALLEL')) this.parseParallelDegree(into);
    else if (this.matchWord('STORAGE') && this.check(TokenType.LPAREN)) this.parseStorageClause(into);
    else return false;
    return true;
  }

  private parseParallelDegree(into: import('./ASTNode').PhysicalAttributes): void {
    if (!this.match(TokenType.LPAREN)) {
      const counted = this.check(TokenType.NUMBER_LITERAL);
      into.parallel = counted ? Number(this.advance().value) : 0;
      into.parallelInstances = counted ? 1 : 0;
      return;
    }
    const degreeOr = (refusal: string): number => {
      if (this.matchKeyword('DEFAULT')) return 0;
      if (!this.check(TokenType.NUMBER_LITERAL)) throw this.error(refusal);
      return Number(this.advance().value);
    };
    if (this.check(TokenType.RPAREN)) throw this.error(MISSING_PARALLEL_OPTIONS);
    into.parallel = 1;
    into.parallelInstances = 1;
    while (!this.match(TokenType.RPAREN)) {
      if (this.matchWord('DEGREE')) into.parallel = degreeOr(INVALID_PARALLEL_DEGREE);
      else if (this.matchWord('INSTANCES')) into.parallelInstances = degreeOr(INVALID_PARALLEL_INSTANCES);
      else throw this.error(INVALID_PARALLEL_OPTION);
    }
  }

  private parseStorageClause(into: import('./ASTNode').PhysicalAttributes): void {
    this.expect(TokenType.LPAREN);
    const size = (): string => {
      const amount = this.advance().value;
      return /^[KMGT]$/i.test(this.current().value) ? `${amount}${this.advance().value.toUpperCase()}` : amount;
    };
    while (!this.match(TokenType.RPAREN) && !this.check(TokenType.EOF)) {
      if (this.matchWord('INITIAL')) into.initial = size();
      else if (this.matchWord('NEXT')) into.next = size();
      else this.advance();
    }
  }

  private parseIndexOrganizationOption(into: import('./ASTNode').IndexOrganizationOptions): boolean {
    if (this.checkKeyword('COMPRESS') && this.peekNext()?.type === TokenType.NUMBER_LITERAL) {
      this.advance();
      into.compress = Number(this.advance().value);
    } else if (this.matchWord('PCTTHRESHOLD')) into.pctThreshold = Number(this.expect(TokenType.NUMBER_LITERAL).value);
    else if (this.matchKeyword('INCLUDING')) into.including = this.expectIdentifier();
    else if (this.matchWord('OVERFLOW')) into.overflow = true;
    else return false;
    return true;
  }

  private parseLobStorageClause(): { columns: string[]; options: import('./ASTNode').LobStorageOptions } {
    this.advance();
    this.expect(TokenType.LPAREN);
    const columns: string[] = [];
    do { columns.push(this.expectIdentifier()); } while (this.match(TokenType.COMMA));
    this.expect(TokenType.RPAREN);
    const options: import('./ASTNode').LobStorageOptions = {};
    this.matchWord('STORE');
    this.matchKeyword('AS');
    if (this.matchWord('BASICFILE')) options.basic = true;
    else this.matchWord('SECUREFILE');
    if (!this.check(TokenType.LPAREN) && this.peekNext()?.type === TokenType.LPAREN) this.advance();
    if (this.match(TokenType.LPAREN)) {
      while (!this.match(TokenType.RPAREN) && !this.check(TokenType.EOF)) {
        const enabling = this.checkKeyword('ENABLE'), disabling = this.checkKeyword('DISABLE');
        if ((enabling || disabling) && this.peekNext()?.value.toUpperCase() === 'STORAGE') {
          this.advance(); this.advance();
          options.inRow = enabling;
        } else if (this.matchKeyword('TABLESPACE')) options.tablespace = this.expectIdentifier();
        else if (this.matchWord('NOCACHE')) options.cache = false;
        else if (this.matchWord('CACHE')) options.cache = true;
        else if (this.check(TokenType.LPAREN)) this.skipParenthesised();
        else this.advance();
      }
    }
    return { columns, options };
  }

  /**
   * Parse the PARTITION BY clause and its (PARTITION p VALUES …) list.
   * Captures kind + key columns + interval + per-partition specs.
   * Subpartitioning is recognised but the inner spec is swallowed.
   */
  protected parsePartitioningClause(): import('./ASTNode').PartitioningClause {
    type Strategy = 'RANGE' | 'LIST' | 'HASH' | 'REFERENCE' | 'SYSTEM';
    let strategy: Strategy = 'RANGE';
    if (this.matchKeyword('RANGE')) strategy = 'RANGE';
    else if (this.matchKeyword('LIST')) strategy = 'LIST';
    else if (this.matchKeyword('HASH')) strategy = 'HASH';
    else if (this.matchKeyword('REFERENCE')) strategy = 'REFERENCE';
    else if (this.matchKeyword('SYSTEM')) strategy = 'SYSTEM';
    // PARTITION BY <strategy> (col [, col …])
    const columns: string[] = [];
    if (this.match(TokenType.LPAREN)) {
      do { columns.push(this.expectIdentifier()); } while (this.match(TokenType.COMMA));
      this.expect(TokenType.RPAREN);
    }
    let interval: string | undefined;
    if (this.matchKeyword('INTERVAL')) {
      // INTERVAL (expr) — capture as raw token string for fidelity.
      const parts: string[] = [];
      if (this.match(TokenType.LPAREN)) {
        let depth = 1;
        while (depth > 0 && !this.check(TokenType.EOF)) {
          const t = this.advance();
          if (t.type === TokenType.LPAREN) depth++;
          else if (t.type === TokenType.RPAREN) { depth--; if (depth === 0) break; }
          parts.push(t.value);
        }
      }
      interval = parts.join(' ');
    }
    let partitionCount: number | undefined;
    if (this.matchKeyword('PARTITIONS')) {
      if (this.check(TokenType.NUMBER_LITERAL)) partitionCount = Number(this.advance().value);
    }
    const subpartitioning = this.checkIdentifierOrKeyword('SUBPARTITION') && this.peekNext()?.value.toUpperCase() === 'BY' ? this.parseSubpartitioningClause() : undefined;
    const partitions: import('./ASTNode').PartitionSpec[] = [];
    if (this.match(TokenType.LPAREN)) {
      do {
        if (!this.matchKeyword('PARTITION')) break;
        const name = this.expectIdentifier();
        let highValue: string | undefined;
        let boundExprs: Expression[] | undefined;
        if (this.matchKeyword('VALUES')) {
          // VALUES LESS THAN (…) | VALUES (…) | VALUES (DEFAULT)
          this.matchKeyword('LESS'); this.matchKeyword('THAN');
          boundExprs = this.parsePartitionBound();
        }
        let psTablespace: string | undefined;
        if (this.matchKeyword('TABLESPACE')) psTablespace = this.expectIdentifier();
        let subpartitionCount: number | undefined;
        let subpartitionSpecs: import('./ASTNode').SubpartitionSpec[] | undefined;
        if (this.matchKeyword('SUBPARTITIONS')) {
          if (this.check(TokenType.NUMBER_LITERAL)) subpartitionCount = Number(this.advance().value);
        } else if (this.check(TokenType.LPAREN) && this.peekNext()?.value.toUpperCase() === 'SUBPARTITION') {
          subpartitionSpecs = this.parseSubpartitionSpecs();
        }
        while (!this.check(TokenType.COMMA) && !this.check(TokenType.RPAREN) && !this.check(TokenType.EOF)) {
          this.advance();
        }
        partitions.push({ name, highValue, boundExprs, tablespace: psTablespace, subpartitions: subpartitionSpecs, subpartitionCount });
      } while (this.match(TokenType.COMMA));
      this.match(TokenType.RPAREN);
    }
    return { type: 'PartitioningClause', strategy, columns, interval, partitionCount, partitions, subpartitioning };
  }

  protected parseSubpartitioningClause(): import('./ASTNode').SubpartitioningClause {
    this.advance();
    this.expectKeyword('BY');
    let strategy: 'RANGE' | 'LIST' | 'HASH' = 'HASH';
    if (this.matchKeyword('RANGE')) strategy = 'RANGE';
    else if (this.matchKeyword('LIST')) strategy = 'LIST';
    else this.expectKeyword('HASH');
    const columns: string[] = [];
    this.expect(TokenType.LPAREN);
    do { columns.push(this.expectIdentifier()); } while (this.match(TokenType.COMMA));
    this.expect(TokenType.RPAREN);
    let count: number | undefined;
    let template: import('./ASTNode').SubpartitionSpec[] | undefined;
    if (this.matchKeyword('SUBPARTITIONS')) {
      if (this.check(TokenType.NUMBER_LITERAL)) count = Number(this.advance().value);
    } else if (this.checkIdentifierOrKeyword('SUBPARTITION') && this.peekNext()?.value.toUpperCase() === 'TEMPLATE') {
      this.advance(); this.advance();
      template = this.parseSubpartitionSpecs();
    }
    return { strategy, columns, count, template };
  }

  protected parseSubpartitionSpecs(): import('./ASTNode').SubpartitionSpec[] {
    const specs: import('./ASTNode').SubpartitionSpec[] = [];
    this.expect(TokenType.LPAREN);
    do {
      this.expectKeyword('SUBPARTITION');
      const name = this.expectIdentifier();
      let boundExprs: Expression[] | undefined;
      if (this.matchKeyword('VALUES')) {
        this.matchKeyword('LESS'); this.matchKeyword('THAN');
        boundExprs = this.parsePartitionBound();
      }
      const tablespace = this.matchKeyword('TABLESPACE') ? this.expectIdentifier() : undefined;
      specs.push({ name, boundExprs, tablespace });
    } while (this.match(TokenType.COMMA));
    this.expect(TokenType.RPAREN);
    return specs;
  }

  protected parsePartitionExtension(): { partition?: string; partitionFor?: Expression[]; subpartition?: string } {
    const next = this.peekNext();
    if (this.checkIdentifierOrKeyword('SUBPARTITION') && next?.type === TokenType.LPAREN) {
      this.advance();
      this.expect(TokenType.LPAREN);
      const subpartition = this.expectIdentifier();
      this.expect(TokenType.RPAREN);
      return { subpartition };
    }
    if (!this.checkIdentifierOrKeyword('PARTITION') || !next) return {};
    if (next.type === TokenType.LPAREN) {
      this.advance();
      this.expect(TokenType.LPAREN);
      const partition = this.expectIdentifier();
      this.expect(TokenType.RPAREN);
      return { partition };
    }
    if (next.value.toUpperCase() === 'FOR') {
      this.advance(); this.advance();
      return { partitionFor: this.parsePartitionBound() };
    }
    return {};
  }

  protected parsePartitionTarget(): { name?: string; forExprs?: Expression[] } {
    if (this.matchKeyword('FOR')) return { forExprs: this.parsePartitionBound() };
    return { name: this.expectIdentifier() };
  }

  protected parsePartitionBound(): Expression[] {
    const bound: Expression[] = [];
    this.expect(TokenType.LPAREN);
    do {
      if (this.checkIdentifierOrKeyword('MAXVALUE') || this.checkIdentifierOrKeyword('DEFAULT')) {
        const word = this.advance();
        bound.push({ type: 'Identifier', position: word.position, name: word.value.toUpperCase() } as Expression);
      } else {
        bound.push(this.parseExpression());
      }
    } while (this.match(TokenType.COMMA));
    this.expect(TokenType.RPAREN);
    return bound;
  }

  protected parseColumnDefinition(typedByQuery = false): ColumnDefinition {
    const pos = this.current().position;
    const name = this.expectObjectName(MISSING_COLUMN_NAME);
    // ALTER TABLE MODIFY (col NOT NULL) carries no type — only a
    // constraint change. A constraint keyword right after the name means
    // there is no type to parse (otherwise 'NOT' would be read as one).
    const typeless = this.checkKeyword('NOT') || this.checkKeyword('NULL')
      || this.checkKeyword('CONSTRAINT') || this.checkKeyword('UNIQUE')
      || this.checkKeyword('PRIMARY') || this.checkKeyword('CHECK')
      || this.checkKeyword('REFERENCES') || this.checkKeyword('DEFAULT')
      || this.checkIdentifierOrKeyword('INVISIBLE') || this.checkIdentifierOrKeyword('VISIBLE')
      || (this.checkIdentifierOrKeyword('GENERATED') && this.peekAfterGenerated() === 'IDENTITY') || this.checkKeyword('DROP')
      || (this.checkKeyword('AS') && this.peekNext()?.type === TokenType.LPAREN)
      || (typedByQuery && (this.check(TokenType.COMMA) || this.check(TokenType.RPAREN)));
    const dataType: TypeSpec = typeless
      ? { type: 'TypeSpec', position: pos, name: '' }
      : this.parseTypeSpec();
    let defaultValue: Expression | undefined;
    let defaultText: string | undefined;
    let defaultOnNull = false;
    let invisible: boolean | undefined;
    let virtual: { expr: Expression; text: string } | undefined;
    let identity: import('./ASTNode').IdentityClause | undefined;
    let dropIdentity = false;
    let encryption: import('./ASTNode').ColumnEncryptionClause | undefined;
    const constraints: ColumnConstraint[] = [];

    for (;;) {
      if (this.matchKeyword('DEFAULT')) {
        defaultOnNull = this.matchKeyword('ON') ? (this.expectKeyword('NULL'), true) : false;
        const defaultStart = this.pos;
        defaultValue = this.parseExpression();
        defaultText = this.writtenText(defaultStart, this.pos);
      } else if (this.checkIdentifierOrKeyword('ENCRYPT')) {
        this.advance();
        encryption = this.parseColumnEncryption();
      } else if (this.checkIdentifierOrKeyword('INVISIBLE')) {
        this.advance();
        invisible = true;
      } else if (this.checkIdentifierOrKeyword('VISIBLE')) {
        this.advance();
        invisible = false;
      } else if (this.checkIdentifierOrKeyword('GENERATED') && this.peekAfterGenerated() === 'EXPRESSION') {
        this.advance();
        this.matchKeyword('ALWAYS');
        virtual = this.parseVirtualColumnBody();
      } else if (this.checkKeyword('AS') && this.peekNext()?.type === TokenType.LPAREN) {
        virtual = this.parseVirtualColumnBody();
      } else if (this.checkIdentifierOrKeyword('GENERATED')) {
        identity = this.parseIdentityClause();
      } else if (this.checkKeyword('DROP') && this.peekNext()?.value?.toUpperCase() === 'IDENTITY') {
        this.advance();
        this.advance();
        dropIdentity = true;
      } else {
        break;
      }
    }

    // GENERATED [ALWAYS | BY DEFAULT [ON NULL]] AS IDENTITY [(options)]
    //
    // Le champ `identity` existait sur le nœud d'AST depuis toujours, et
    // rien ne le remplissait : `CREATE TABLE t (id NUMBER GENERATED
    // ALWAYS AS IDENTITY …)` échouait sur « Expected RPAREN ». Dans la
    // suite de debug `oracle-end-to-end-dba`, ce seul refus aux étapes
    // 12-14 expliquait les quarante `ORA-00942` qui suivaient (audit 11,
    // §6) : les trois tables de travail n'existaient jamais.
    // Column constraints
    while (true) {
      const constraint = this.parseColumnConstraint();
      if (!constraint) break;
      constraints.push(constraint);
    }

    return { type: 'ColumnDefinition', position: pos, name, dataType, defaultValue, defaultText, defaultOnNull: defaultOnNull || undefined, invisible, virtual, encryption, identity, dropIdentity: dropIdentity || undefined, constraints };
  }

  protected parseEncryptionAlgorithm(): import('./ASTNode').EncryptionAlgorithmName {
    const { offset } = this.current().position;
    return { name: this.expectIdentifierOrString(), offset };
  }

  private parseColumnEncryption(): import('./ASTNode').ColumnEncryptionClause {
    let algorithm: import('./ASTNode').EncryptionAlgorithmName | undefined;
    let salt = true;
    let integrity = 'SHA-1';
    for (;;) {
      if (this.matchWord('USING')) algorithm = this.parseEncryptionAlgorithm();
      else if (this.checkIdentifierOrKeyword('IDENTIFIED')) { this.advance(); this.expectKeyword('BY'); this.expectIdentifierOrString(); }
      else if (this.check(TokenType.STRING_LITERAL)) integrity = this.expectIdentifierOrString().replace(/^'|'$/g, '').toUpperCase();
      else if (this.checkIdentifierOrKeyword('NO') && this.peekNext()?.value.toUpperCase() === 'SALT') { this.advance(); this.advance(); salt = false; }
      else if (!this.matchWord('SALT')) return { algorithm, salt, integrity };
    }
  }

  private peekAfterGenerated(): 'IDENTITY' | 'EXPRESSION' {
    let at = this.pos + 1;
    const words = [] as string[];
    while (words.length < 4 && this.tokens[at] !== undefined) { words.push(this.tokens[at].value.toUpperCase()); at++; }
    const asAt = words.indexOf('AS');
    return asAt >= 0 && words[asAt + 1] === '(' ? 'EXPRESSION' : 'IDENTITY';
  }

  protected writtenText(from: number, to: number): string {
    return this.tokens.slice(from, to).map((token, index, all) => {
      const previous = all[index - 1];
      const gap = previous !== undefined && token.position.offset > previous.position.offset + (previous.raw ?? previous.value).length;
      const text = token.type === TokenType.STRING_LITERAL && !token.value.startsWith("'") ? `'${token.value.replace(/'/g, "''")}'` : token.value;
      return (gap ? ' ' : '') + (token.raw ?? text);
    }).join('');
  }

  private parseVirtualColumnBody(): { expr: Expression; text: string } {
    this.expectKeyword('AS');
    this.expect(TokenType.LPAREN);
    const from = this.pos;
    const expr = this.parseExpression();
    const text = this.tokens.slice(from, this.pos).map(t => (t.type === TokenType.IDENTIFIER ? `"${t.value.toUpperCase()}"` : t.value)).join('');
    this.expect(TokenType.RPAREN);
    this.matchWord('VIRTUAL');
    return { expr, text };
  }

  /**
   * `GENERATED [ALWAYS | BY DEFAULT [ON NULL]] AS IDENTITY [(options)]`.
   *
   * La distinction porte : `ALWAYS` **interdit** de fournir la valeur
   * soi-même (ORA-32795), `BY DEFAULT` la laisse passer et ne génère que
   * si la colonne est absente. Les options entre parenthèses
   * (`START WITH`, `INCREMENT BY`, `CACHE`, `NOCACHE`, `CYCLE`, …) sont
   * celles d'une séquence — elles sont lues ici et confiées à la
   * séquence que l'exécuteur crée derrière.
   */
  protected parseIdentityClause(): import('./ASTNode').IdentityClause | undefined {
    if (!this.matchKeyword('GENERATED')) return undefined;
    let always = true;
    let onNull = false;
    if (this.matchKeyword('BY')) {
      this.expectKeyword('DEFAULT');
      always = false;
      if (this.matchKeyword('ON')) { this.expectKeyword('NULL'); onNull = true; }
    } else {
      this.matchKeyword('ALWAYS');
    }
    if (!this.matchKeyword('AS')) throw this.error(MISSING_IDENTITY_AS);
    this.expectKeyword('IDENTITY');

    const parenthesised = this.match(TokenType.LPAREN);
    const options = this.parseSequenceOptions();
    if (parenthesised) this.expect(TokenType.RPAREN);
    return { always, onNull: onNull || undefined, endsAt: this.current().position.offset, options };
  }

  protected parseTypeSpec(): TypeSpec {
    const start = this.pos;
    const pos = this.current().position;
    let name = this.expectIdentifierOrKeyword();
    if (this.check(TokenType.DOT)) {
      this.advance();
      name = this.expectIdentifierOrKeyword();
    }

    let intervalLeading: number | undefined;
    let intervalFraction: number | undefined;
    // Multi-word types: TIMESTAMP WITH TIME ZONE, INTERVAL YEAR TO MONTH, etc.
    if (name === 'TIMESTAMP' && this.matchKeyword('WITH')) {
      if (this.matchKeyword('LOCAL')) {
        this.expectKeyword('TIME'); this.expectKeyword('ZONE');
        name = 'TIMESTAMP WITH LOCAL TIME ZONE';
      } else {
        this.expectKeyword('TIME'); this.expectKeyword('ZONE');
        name = 'TIMESTAMP WITH TIME ZONE';
      }
    } else if (name === 'INTERVAL') {
      const readPrecision = (): number | undefined => {
        if (!this.match(TokenType.LPAREN)) return undefined;
        const value = Number(this.expect(TokenType.NUMBER_LITERAL).value);
        this.expect(TokenType.RPAREN);
        return value;
      };
      if (this.matchKeyword('YEAR')) {
        intervalLeading = readPrecision();
        this.expectKeyword('TO'); this.expectKeyword('MONTH');
        name = 'INTERVAL YEAR TO MONTH';
      } else if (this.matchKeyword('DAY')) {
        intervalLeading = readPrecision();
        this.expectKeyword('TO'); this.expectKeyword('SECOND');
        intervalFraction = readPrecision();
        name = 'INTERVAL DAY TO SECOND';
      }
    } else if (name === 'DOUBLE') {
      this.expectKeyword('PRECISION');
      name = 'DOUBLE PRECISION';
    } else if (name === 'LONG') {
      if (this.matchKeyword('RAW')) name = 'LONG RAW';
    }

    let precision: number | undefined = intervalLeading;
    let scale: number | undefined = intervalFraction;
    let lengthUnit: 'CHAR' | 'BYTE' | undefined;

    if (this.match(TokenType.LPAREN)) {
      if (!this.match(TokenType.STAR)) precision = Number(this.expect(TokenType.NUMBER_LITERAL).value);
      if (this.matchWord('CHAR')) lengthUnit = 'CHAR';
      else if (this.matchWord('BYTE')) lengthUnit = 'BYTE';
      if (this.match(TokenType.COMMA)) {
        const negative = this.current().type === TokenType.ARITHMETIC_OP && this.current().value === '-';
        if (negative) this.advance();
        scale = Number(this.expect(TokenType.NUMBER_LITERAL).value) * (negative ? -1 : 1);
      }
      this.expect(TokenType.RPAREN);
      if (name === 'TIMESTAMP' && this.matchKeyword('WITH')) {
        const local = this.matchKeyword('LOCAL');
        this.expectKeyword('TIME'); this.expectKeyword('ZONE');
        name = local ? 'TIMESTAMP WITH LOCAL TIME ZONE' : 'TIMESTAMP WITH TIME ZONE';
      }
    }

    const written = this.tokens.slice(start, this.pos).map(token => token.raw ?? token.value).join('');
    return { type: 'TypeSpec', position: pos, name, precision, scale, lengthUnit, written };
  }

  protected parseColumnConstraint(): ColumnConstraint | null {
    const pos = this.current().position;
    let constraintName: string | undefined;

    if (this.matchKeyword('CONSTRAINT')) {
      constraintName = this.expectIdentifier();
    }

    if (this.matchKeyword('NOT')) {
      this.expectKeyword('NULL');
      return this.applyDeferrable<ColumnConstraint>({ type: 'ColumnConstraint', position: pos, constraintName, constraintType: 'NOT_NULL' });
    }
    if (this.matchKeyword('NULL')) {
      return { type: 'ColumnConstraint', position: pos, constraintType: 'NULL' };
    }
    if (this.matchKeyword('UNIQUE')) {
      return this.applyDeferrable<ColumnConstraint>({ type: 'ColumnConstraint', position: pos, constraintName, constraintType: 'UNIQUE' });
    }
    if (this.matchKeyword('PRIMARY')) {
      this.expectKeyword('KEY');
      return this.applyDeferrable<ColumnConstraint>({ type: 'ColumnConstraint', position: pos, constraintName, constraintType: 'PRIMARY_KEY' });
    }
    if (this.matchKeyword('CHECK')) {
      this.expect(TokenType.LPAREN);
      const checkExpr = this.parseCondition();
      this.expect(TokenType.RPAREN);
      return this.applyDeferrable<ColumnConstraint>({ type: 'ColumnConstraint', position: pos, constraintName, constraintType: 'CHECK', checkExpr });
    }
    if (this.matchKeyword('REFERENCES')) {
      let refTable = this.expectIdentifier();
      if (this.match(TokenType.DOT)) refTable = `${refTable}.${this.expectIdentifier()}`;
      let refColumn: string | undefined;
      if (this.match(TokenType.LPAREN)) {
        refColumn = this.expectIdentifier();
        this.expect(TokenType.RPAREN);
      }
      let onDelete: 'CASCADE' | 'SET_NULL' | undefined;
      if (this.matchKeyword('ON')) {
        this.expectKeyword('DELETE');
        if (this.matchKeyword('CASCADE')) onDelete = 'CASCADE';
        else { this.expectKeyword('SET'); this.expectKeyword('NULL'); onDelete = 'SET_NULL'; }
      }
      return this.applyDeferrable<ColumnConstraint>({ type: 'ColumnConstraint', position: pos, constraintName, constraintType: 'REFERENCES', refTable, refColumn, onDelete });
    }

    if (constraintName) {
      this.pos -= 2;
      throw this.error(MISPLACED_CONSTRAINT);
    }
    return null;
  }

  protected atTableConstraint(): boolean {
    if (!this.checkKeyword('CONSTRAINT')) return this.checkKeyword('PRIMARY') || this.checkKeyword('FOREIGN') || this.checkKeyword('UNIQUE') || this.checkKeyword('CHECK');
    const [kind, next] = this.tokens.slice(this.pos + 2, this.pos + 4).map(token => token.value.toUpperCase());
    if (kind === 'UNIQUE' || kind === 'CHECK' || ((kind === 'PRIMARY' || kind === 'FOREIGN') && next === 'KEY')) return true;
    this.pos += 2;
    if ((!this.check(TokenType.IDENTIFIER) && !this.check(TokenType.QUOTED_IDENTIFIER) && !this.check(TokenType.KEYWORD)) || isReservedName(this.current().value.toUpperCase())) throw this.error(MISSING_COLUMN_NAME);
    if (this.peekNext()?.type === TokenType.LPAREN) {
      this.pos += 1;
      throw this.error(INVALID_DATATYPE);
    }
    return false;
  }

  protected parseTableConstraint(): TableConstraint {
    const pos = this.current().position;
    let constraintName: string | undefined;

    if (this.matchKeyword('CONSTRAINT')) constraintName = this.expectIdentifier();

    if (this.matchKeyword('PRIMARY')) {
      this.expectKeyword('KEY');
      this.expect(TokenType.LPAREN);
      const columns = this.parseIdentifierList();
      this.expect(TokenType.RPAREN);
      return this.applyDeferrable<TableConstraint>({ type: 'TableConstraint', position: pos, constraintName, constraintType: 'PRIMARY_KEY', columns });
    }
    if (this.matchKeyword('UNIQUE')) {
      this.expect(TokenType.LPAREN);
      const columns = this.parseIdentifierList();
      this.expect(TokenType.RPAREN);
      return this.applyDeferrable<TableConstraint>({ type: 'TableConstraint', position: pos, constraintName, constraintType: 'UNIQUE', columns });
    }
    if (this.matchKeyword('FOREIGN')) {
      this.expectKeyword('KEY');
      this.expect(TokenType.LPAREN);
      const columns = this.parseIdentifierList();
      this.expect(TokenType.RPAREN);
      this.expectKeyword('REFERENCES');
      // Accept schema.table for the referenced relation.
      let refTable = this.expectIdentifier();
      if (this.match(TokenType.DOT)) refTable = `${refTable}.${this.expectIdentifier()}`;
      let refColumns: string[] | undefined;
      if (this.match(TokenType.LPAREN)) {
        refColumns = this.parseIdentifierList();
        this.expect(TokenType.RPAREN);
      }
      let onDelete: 'CASCADE' | 'SET_NULL' | undefined;
      if (this.matchKeyword('ON')) {
        this.expectKeyword('DELETE');
        if (this.matchKeyword('CASCADE')) onDelete = 'CASCADE';
        else { this.expectKeyword('SET'); this.expectKeyword('NULL'); onDelete = 'SET_NULL'; }
      }
      return this.applyDeferrable<TableConstraint>({ type: 'TableConstraint', position: pos, constraintName, constraintType: 'FOREIGN_KEY', columns, refTable, refColumns, onDelete });
    }
    if (this.matchKeyword('CHECK')) {
      this.expect(TokenType.LPAREN);
      const checkExpr = this.parseCondition();
      this.expect(TokenType.RPAREN);
      return this.applyDeferrable<TableConstraint>({ type: 'TableConstraint', position: pos, constraintName, constraintType: 'CHECK', columns: [], checkExpr });
    }

    throw this.error('Expected constraint type (PRIMARY KEY, UNIQUE, FOREIGN KEY, CHECK)');
  }

  protected parseConstraintIndexClause(): import('./ASTNode').ConstraintIndexClause {
    const clause: import('./ASTNode').ConstraintIndexClause = {};
    if (this.match(TokenType.LPAREN)) {
      const pos = this.current().position;
      this.expectKeyword('CREATE');
      const unique = this.matchKeyword('UNIQUE');
      this.expectKeyword('INDEX');
      clause.create = this.parseCreateIndex(pos, unique, false);
      this.expect(TokenType.RPAREN);
    } else if (/^(?:LOCAL|TABLESPACE)$/i.test(this.current().value)) {
      while (/^(?:LOCAL|TABLESPACE)$/i.test(this.current().value)) {
        if (this.advance().value.toUpperCase() === 'LOCAL') clause.local = true;
        else clause.tablespace = this.expectIdentifier();
      }
    } else if (this.check(TokenType.IDENTIFIER) || this.check(TokenType.QUOTED_IDENTIFIER)) {
      clause.name = this.expectIdentifier();
    }
    return clause;
  }

  protected parseDeferrableClause(): { deferrable?: boolean; initiallyDeferred?: boolean; enabled?: boolean; validated?: boolean; rely?: boolean; usingIndex?: import('./ASTNode').ConstraintIndexClause } {
    const state: { deferrable?: boolean; initiallyDeferred?: boolean; enabled?: boolean; validated?: boolean; rely?: boolean; usingIndex?: import('./ASTNode').ConstraintIndexClause } = {};
    for (;;) {
      if (this.checkKeyword('USING') && this.peekNext()?.value?.toUpperCase() === 'INDEX') { this.advance(); this.advance(); state.usingIndex = this.parseConstraintIndexClause(); continue; }
      if (this.checkKeyword('DEFERRABLE')) { this.advance(); state.deferrable = true; }
      else if (this.checkKeyword('NOT') && this.peekNext()?.value?.toUpperCase() === 'DEFERRABLE') { this.advance(); this.advance(); state.deferrable = false; }
      else if (this.checkKeyword('INITIALLY')) {
        this.advance();
        if (this.matchKeyword('DEFERRED')) state.initiallyDeferred = true;
        else { this.matchKeyword('IMMEDIATE'); state.initiallyDeferred = false; }
      }
      else if (this.matchKeyword('ENABLE')) state.enabled = true;
      else if (this.matchKeyword('DISABLE')) state.enabled = false;
      else if (this.matchKeyword('VALIDATE')) state.validated = true;
      else if (this.matchKeyword('NOVALIDATE')) state.validated = false;
      else if (state.enabled !== undefined || state.validated !== undefined) break;
      else if (this.matchWord('RELY')) state.rely = true;
      else if (this.matchWord('NORELY')) state.rely = false;
      else break;
    }
    return state;
  }

  protected applyDeferrable<T extends { deferrable?: boolean; initiallyDeferred?: boolean; enabled?: boolean; validated?: boolean; usingIndex?: import('./ASTNode').ConstraintIndexClause }>(c: T): T {
    return Object.assign(c, this.constraintKindAt === null ? this.parseDeferrableClause() : this.parseViewConstraintState(this.constraintKindAt));
  }

  protected parseCreateView(pos: import('../lexer/Token').SourcePosition, orReplace: boolean, force = false): import('./ASTNode').CreateViewStatement {
    let schema: string | undefined;
    let name = this.expectObjectName(MISSING_VIEW_NAME);
    if (this.match(TokenType.DOT)) { schema = name; name = this.expectObjectName(MISSING_VIEW_NAME); }
    let columns: string[] | undefined;
    const constraints: TableConstraint[] = [];
    if (this.match(TokenType.LPAREN)) {
      columns = this.parseViewColumns(constraints);
      this.expect(TokenType.RPAREN);
    }
    this.expectKeyword('AS');
    const query = this.parseSelect();
    const { restriction, constraintName } = this.parseViewRestriction();
    return {
      type: 'CreateViewStatement', position: pos, ...(constraints.length > 0 ? { constraints } : {}), orReplace: orReplace || undefined, force: force || undefined,
      schema, name, columns, query,
      withCheckOption: restriction === 'CHECK OPTION' || undefined, withReadOnly: restriction === 'READ ONLY' || undefined, constraintName,
    };
  }

  private parseViewColumns(constraints: TableConstraint[]): string[] {
    const columns: string[] = [];
    do {
      if (this.checkKeyword('CONSTRAINT') || ((this.checkKeyword('PRIMARY') || this.checkKeyword('FOREIGN')) && this.peekNext()?.value.toUpperCase() === 'KEY')) {
        constraints.push(this.parseViewConstraint());
        continue;
      }
      const column = this.expectObjectName(MISSING_COLUMN_NAME);
      columns.push(column);
      while (this.checkKeyword('CONSTRAINT') || this.checkKeyword('PRIMARY') || this.checkKeyword('UNIQUE') || this.checkKeyword('REFERENCES')) constraints.push(this.parseViewConstraint(column));
    } while (this.match(TokenType.COMMA));
    return columns;
  }

  protected parseViewConstraint(column?: string): TableConstraint {
    const start = this.pos;
    const kindAt = this.checkKeyword('CONSTRAINT') ? start + 2 : start;
    if (/^CHECK$/i.test(this.tokens[kindAt]?.value ?? '')) { this.pos = kindAt; throw this.error(INVALID_TABLE_OPTION); }
    this.constraintKindAt = kindAt;
    try {
      if (column === undefined) return this.parseTableConstraint();
      const written = this.parseColumnConstraint()!;
      return {
        type: 'TableConstraint', position: written.position, constraintName: written.constraintName, columns: [column],
        constraintType: written.constraintType === 'REFERENCES' ? 'FOREIGN_KEY' : written.constraintType as 'PRIMARY_KEY' | 'UNIQUE',
        refTable: written.refTable, refColumns: written.refColumn === undefined ? undefined : [written.refColumn], onDelete: written.onDelete,
        enabled: written.enabled, validated: written.validated, rely: written.rely,
      };
    } finally {
      this.constraintKindAt = null;
    }
  }

  private constraintKindAt: number | null = null;

  private parseViewConstraintState(kindAt: number): { enabled: boolean; validated: boolean; rely?: boolean } {
    const rely = this.matchWord('RELY') ? true : this.matchWord('NORELY') ? false : undefined;
    const disabled = this.matchKeyword('DISABLE') && !this.checkKeyword('VALIDATE');
    if (!disabled) { this.pos = kindAt; throw this.error(INVALID_TABLE_OPTION); }
    this.matchKeyword('NOVALIDATE');
    return { enabled: false, validated: false, rely };
  }

  protected parseViewRestriction(): { restriction?: import('./ASTNode').ViewRestrictionClause; constraintName?: string } {
    if (!this.matchKeyword('WITH')) return {};
    const readOnly = this.matchKeyword('READ');
    if (!readOnly) this.expectKeyword('CHECK');
    this.expectKeyword(readOnly ? 'ONLY' : 'OPTION');
    return { restriction: readOnly ? 'READ ONLY' : 'CHECK OPTION', ...(this.matchKeyword('CONSTRAINT') ? { constraintName: this.expectIdentifier() } : {}) };
  }

  protected parseClusterOfIndex(_unique: boolean, _bitmap: boolean): import('./ASTNode').ClusterTarget | undefined { return undefined; }

  protected parseClusterPlacement(_afterOptions: boolean, _indexOrganized: boolean): import('./ASTNode').ClusterPlacement | undefined { return undefined; }

  protected refuseOptionOfClusteredTable(): void {}

  protected parseCreateIndex(pos: import('../lexer/Token').SourcePosition, unique: boolean, bitmap: boolean): import('./ASTNode').CreateIndexStatement {
    let schema: string | undefined;
    let name = this.expectObjectName(MISSING_INDEX_NAME);
    if (this.match(TokenType.DOT)) { schema = name; name = this.expectObjectName(MISSING_INDEX_NAME); }
    this.expectKeyword('ON');
    const cluster = this.parseClusterOfIndex(unique, bitmap);
    let tableSchema: string | undefined;
    let tableName = cluster?.name ?? this.expectIdentifier();
    if (cluster === undefined && this.match(TokenType.DOT)) { tableSchema = tableName; tableName = this.expectIdentifier(); }
    if (cluster === undefined) this.expect(TokenType.LPAREN);
    const columns: import('./ASTNode').CreateIndexStatement['columns'] = [];
    if (cluster === undefined) do {
      if (this.check(TokenType.RPAREN) || this.check(TokenType.COMMA)) throw this.error(MISSING_EXPRESSION);
      const start = this.pos;
      const expr = this.parseAddition();
      const text = this.tokens.slice(start, this.pos).map(token => token.value).join('');
      const direction = this.matchKeyword('ASC') ? 'ASC' : this.matchKeyword('DESC') ? 'DESC' : undefined;
      let indexed = expr;
      while (indexed.type === 'ParenExpr' || (indexed.type === 'UnaryExpr' && indexed.operator === '+')) indexed = indexed.type === 'ParenExpr' ? indexed.expr : indexed.operand;
      columns.push(indexed.type === 'Identifier' && indexed.table === undefined ? { name: indexed.name, direction, expr: indexed } : { name: text, direction, expression: text, expr });
    } while (this.match(TokenType.COMMA));
    if (cluster === undefined) this.expect(TokenType.RPAREN);
    let tablespace: string | undefined;
    let online: boolean | undefined;
    let local = false;
    let visible: boolean | undefined;
    let reverse: boolean | undefined;
    let compress: number | 'ALL' | undefined;
    const physical: import('./ASTNode').PhysicalAttributes = {};
    for (;;) {
      if (this.checkIdentifierOrKeyword('LOCAL')) {
        this.advance();
        local = true;
        if (this.check(TokenType.LPAREN)) {
          let depth = 0;
          do {
            if (this.check(TokenType.LPAREN)) depth++;
            else if (this.check(TokenType.RPAREN)) depth--;
            this.advance();
          } while (depth > 0 && !this.check(TokenType.EOF));
        }
      }
      else if (this.checkIdentifierOrKeyword('GLOBAL') && this.peekNext()?.value?.toUpperCase() !== 'PARTITION') this.advance();
      else if (this.matchKeyword('TABLESPACE')) tablespace = this.expectIdentifier();
      else if (this.matchKeyword('INVISIBLE')) visible = false;
      else if (this.matchKeyword('VISIBLE')) visible = true;
      else if (this.matchKeyword('REVERSE')) reverse = true;
      else if (this.matchKeyword('NOCOMPRESS')) compress = undefined;
      else if (this.matchKeyword('COMPRESS')) compress = this.check(TokenType.NUMBER_LITERAL) ? Number(this.advance().value) : 'ALL';
      else if (this.parsePhysicalAttribute(physical)) continue;
      else if (this.matchWord('STORAGE')) this.skipParenthesised();
      else if (this.matchWord('ONLINE')) online = true;
      else if (this.matchWord('COMPUTE')) this.expectWord('STATISTICS');
      else break;
    }
    return { type: 'CreateIndexStatement', position: pos, cluster, online, unique: unique || undefined, bitmap: bitmap || undefined, schema, name, table: tableName, tableSchema, columns, tablespace, local: local || undefined, visible, reverse, compress, physical: Object.keys(physical).length > 0 ? physical : undefined };
  }

  protected parseCreateSequence(pos: import('../lexer/Token').SourcePosition): import('./ASTNode').CreateSequenceStatement {
    let schema: string | undefined;
    let name = this.expectObjectName(MISSING_SEQUENCE_NAME);
    if (this.match(TokenType.DOT)) { schema = name; name = this.expectObjectName(MISSING_SEQUENCE_NAME); }
    return { type: 'CreateSequenceStatement', position: pos, schema, name, ...this.parseSequenceOptions() };
  }

  protected parseSequenceOptions(): Omit<import('./ASTNode').AlterSequenceStatement, 'type' | 'position' | 'schema' | 'name'> {
    let startWith: number | undefined, incrementBy: number | undefined;
    let minValue: number | 'NOMINVALUE' | undefined, maxValue: number | 'NOMAXVALUE' | undefined;
    let cache: number | 'NOCACHE' | undefined;
    let cycle: boolean | undefined;
    let order: boolean | undefined;
    let conflictingOrderAt: number | undefined;
    let keep: boolean | undefined;
    const signedNumber = (): number => {
      const negative = this.check(TokenType.ARITHMETIC_OP) && this.current().value === '-' && (this.advance(), true);
      const value = Number(this.expect(TokenType.NUMBER_LITERAL).value);
      return negative ? -value : value;
    };
    while (!this.check(TokenType.SEMICOLON) && !this.check(TokenType.EOF)) {
      if (this.matchKeyword('START')) { this.expectKeyword('WITH'); startWith = signedNumber(); }
      else if (this.matchKeyword('INCREMENT')) { this.expectKeyword('BY'); incrementBy = signedNumber(); }
      else if (this.matchKeyword('MINVALUE')) { minValue = signedNumber(); }
      else if (this.matchModifierWord('NOMINVALUE')) { minValue = 'NOMINVALUE'; }
      else if (this.matchKeyword('MAXVALUE')) { maxValue = signedNumber(); }
      else if (this.matchModifierWord('NOMAXVALUE')) { maxValue = 'NOMAXVALUE'; }
      else if (this.checkIdentifierOrKeyword('ORDER') || this.checkIdentifierOrKeyword('NOORDER')) {
        if (order !== undefined && conflictingOrderAt === undefined) conflictingOrderAt = this.current().position.offset;
        order = this.checkIdentifierOrKeyword('ORDER');
        this.advance();
      }
      else if (this.matchWord('SHARING')) { this.expect(TokenType.COMPARISON_OP, '='); this.expectKeyword('NONE'); }
      else if (this.matchKeyword('CACHE')) { cache = Number(this.expect(TokenType.NUMBER_LITERAL).value); }
      else if (this.matchKeyword('NOCACHE')) { cache = 'NOCACHE'; }
      else if (this.matchWord('KEEP')) { keep = true; }
      else if (this.matchWord('NOKEEP')) { keep = false; }
      else if (this.matchWord('NOSCALE') || this.matchWord('NOSHARD') || this.matchWord('GLOBAL')) continue;
      else if (this.matchKeyword('CYCLE')) { cycle = true; }
      else if (this.matchKeyword('NOCYCLE')) { cycle = false; }
      else break;
    }
    return { startWith, incrementBy, minValue, maxValue, cache, cycle, order, keep, conflictingOrderAt };
  }

  protected parseCreateUser(pos: import('../lexer/Token').SourcePosition): import('./ASTNode').CreateUserStatement {
    const username = this.expectPrincipalName(SUPPLIED_USER_NAMES);
    let password: string | undefined;
    let authenticationKind: 'NONE' | 'PASSWORD' | 'EXTERNAL' | 'GLOBAL' | undefined;
    let externalName: string | undefined;
    let createPasswordByHash: boolean | undefined;
    if (this.matchKeyword('NO')) {
      this.expectKeyword('AUTHENTICATION');
      authenticationKind = 'NONE';
    } else if (this.matchKeyword('IDENTIFIED')) {
      if (this.matchKeyword('BY')) {
        authenticationKind = 'PASSWORD';
        if (this.matchKeyword('VALUES')) createPasswordByHash = true;
        password = this.expectIdentifierOrString();
      } else if (this.matchKeyword('EXTERNALLY')) {
        authenticationKind = 'EXTERNAL';
        // Optional `AS '<kerberos-spn>'`
        if (this.matchKeyword('AS')) {
          externalName = this.expectIdentifierOrString();
        }
      } else if (this.matchKeyword('GLOBALLY')) {
        authenticationKind = 'GLOBAL';
        // Optional `AS '<dn>'`
        if (this.matchKeyword('AS')) {
          externalName = this.expectIdentifierOrString();
        }
      } else {
        throw this.error('Expected BY, EXTERNALLY or GLOBALLY after IDENTIFIED');
      }
    }
    let defaultTablespace: string | undefined;
    let temporaryTablespace: string | undefined;
    let profile: string | undefined;
    let accountLocked: boolean | undefined;
    let passwordExpired: boolean | undefined;
    const quota: { size: string; tablespace: string }[] = [];

    while (!this.check(TokenType.SEMICOLON) && !this.check(TokenType.EOF)) {
      if (this.matchKeyword('DEFAULT')) { this.expectKeyword('TABLESPACE'); defaultTablespace = this.expectIdentifier(); }
      else if (this.matchKeyword('TEMPORARY')) { this.expectKeyword('TABLESPACE'); temporaryTablespace = this.expectIdentifier(); }
      else if (this.matchKeyword('PROFILE')) { profile = this.expectIdentifier(); }
      else if (this.matchKeyword('ACCOUNT')) { this.expectKeyword('LOCK'); accountLocked = true; }
      else if (this.matchKeyword('PASSWORD')) { this.expectKeyword('EXPIRE'); passwordExpired = true; }
      else if (this.matchKeyword('QUOTA')) {
        // QUOTA { n [K|M|G] | UNLIMITED } ON tablespace
        const sizeVal = this.parseQuotaSize();
        this.expectKeyword('ON');
        const tsName = this.expectIdentifier();
        quota.push({ size: sizeVal, tablespace: tsName });
      }
      else break;
    }
    return { type: 'CreateUserStatement', position: pos, username, password, passwordByHash: createPasswordByHash, authenticationKind, externalName, defaultTablespace, temporaryTablespace, profile, accountLocked, passwordExpired, quota: quota.length > 0 ? quota : undefined };
  }

  private parseQuotaSize(): string {
    if (this.matchKeyword('UNLIMITED')) return 'UNLIMITED';
    if (!this.check(TokenType.NUMBER_LITERAL)) throw this.error('Expected quota size (number or UNLIMITED)');
    let size = this.advance().value;
    // Optional size suffix: K, M, G (may be tokenized as identifier)
    if (this.check(TokenType.IDENTIFIER)) {
      const suffix = this.current().value.toUpperCase();
      if (['K', 'M', 'G', 'T'].includes(suffix)) {
        size += this.advance().value.toUpperCase();
      }
    }
    return size;
  }

  protected parseCreateRole(pos: import('../lexer/Token').SourcePosition): import('./ASTNode').CreateRoleStatement {
    const name = this.expectPrincipalName(SUPPLIED_ROLE_NAMES);
    return { type: 'CreateRoleStatement', position: pos, name, ...this.parseRoleAuthentication() };
  }

  protected parseRoleAuthentication(): { authenticationKind?: 'NONE' | 'PASSWORD' | 'EXTERNAL' | 'GLOBAL' | 'APPLICATION'; password?: string; applicationSchema?: string; applicationPackage?: string } {
    if (this.matchKeyword('NOT')) {
      this.expectKeyword('IDENTIFIED');
      return { authenticationKind: 'NONE' };
    }
    if (!this.matchKeyword('IDENTIFIED')) return {};
    if (this.matchKeyword('BY')) return { authenticationKind: 'PASSWORD', password: this.expectIdentifierOrString() };
    if (this.matchKeyword('EXTERNALLY')) return { authenticationKind: 'EXTERNAL' };
    if (this.matchKeyword('GLOBALLY')) return { authenticationKind: 'GLOBAL' };
    if (this.matchKeyword('USING')) {
      let applicationPackage = this.expectIdentifier();
      let applicationSchema: string | undefined;
      if (this.match(TokenType.DOT)) { applicationSchema = applicationPackage; applicationPackage = this.expectIdentifier(); }
      return { authenticationKind: 'APPLICATION', applicationSchema, applicationPackage };
    }
    throw this.error('Expected BY, EXTERNALLY, GLOBALLY or USING after IDENTIFIED');
  }

  protected parseAlterRole(pos: import('../lexer/Token').SourcePosition): import('./ASTNode').AlterRoleStatement {
    const name = this.expectIdentifier();
    const authentication = this.parseRoleAuthentication();
    if (!authentication.authenticationKind) throw this.error('Expected NOT IDENTIFIED or IDENTIFIED after the role name');
    return { type: 'AlterRoleStatement', position: pos, name, ...authentication, authenticationKind: authentication.authenticationKind };
  }

  // ── ALTER ─────────────────────────────────────────────────────────

  protected parseAlter(): Statement {
    const pos = this.current().position;
    this.expectKeyword('ALTER');
    if (this.checkKeyword('TABLE')) return this.parseAlterTable(pos);
    if (this.checkKeyword('USER')) return this.parseAlterUser(pos);
    if (this.matchKeyword('PROFILE')) return this.parseAlterProfile(pos);
    if (this.matchKeyword('ROLE')) return this.parseAlterRole(pos);
    if (this.check(TokenType.IDENTIFIER) && this.current().value.toUpperCase() === 'RESOURCE') return this.parseAlterResourceCost(pos);
    // Delegate to dialect
    const dialectResult = this.parseDialectAlter(pos);
    if (dialectResult) return dialectResult;
    throw this.error(`Unsupported ALTER target: ${this.current().value}`);
  }

  protected parseDialectAlter(_pos: import('../lexer/Token').SourcePosition): Statement | null {
    return null;
  }

  private constraintStateAhead(): boolean {
    for (let i = this.pos + 1; i < this.pos + 3 && i < this.tokens.length; i++) {
      const word = this.tokens[i].value.toUpperCase();
      if (word === 'CONSTRAINT' || word === 'UNIQUE') return true;
      if (word === 'PRIMARY' && this.tokens[i + 1]?.value.toUpperCase() === 'KEY') return true;
    }
    return false;
  }

  protected parseAlterTable(pos: import('../lexer/Token').SourcePosition): import('./ASTNode').AlterTableStatement {
    this.expectKeyword('TABLE');
    let schema: string | undefined;
    let name = this.expectObjectName(MISSING_TABLE_NAME);
    if (this.match(TokenType.DOT)) { schema = name; name = this.expectObjectName(MISSING_TABLE_NAME); }
    const actions: import('./ASTNode').AlterTableAction[] = [];

    const external = this.parseExternalAlteration();
    if (external !== undefined) actions.push({ action: 'EXTERNAL', clause: external });
    else if (this.checkIdentifierOrKeyword('COALESCE')) {
      this.advance();
      this.expectKeyword('PARTITION');
      this.consumeRestNoticingUpdateIndexes();
      actions.push({ action: 'COALESCE_PARTITION' });
    } else if (this.matchKeyword('ADD')) {
      if (this.checkIdentifierOrKeyword('PARTITION')) {
        this.advance();
        const partitionName = this.checkKeyword('VALUES') || this.check(TokenType.SEMICOLON) || this.check(TokenType.EOF) || this.checkKeyword('TABLESPACE') ? undefined : this.expectIdentifier();
        let boundExprs: Expression[] | undefined;
        if (this.matchKeyword('VALUES')) {
          this.matchKeyword('LESS'); this.matchKeyword('THAN');
          boundExprs = this.parsePartitionBound();
        }
        const tablespace = this.matchKeyword('TABLESPACE') ? this.expectIdentifier() : undefined;
        this.consumeRestNoticingUpdateIndexes();
        actions.push({ action: 'ADD_PARTITION', name: partitionName, boundExprs, tablespace });
      } else if (this.checkIdentifierOrKeyword('SUPPLEMENTAL')) {
        actions.push(this.parseAddSupplemental());
      } else if (this.atTableConstraint()) {
        // Bare table-level constraint (no parens).
        const constraint = this.parseTableConstraint();
        actions.push({ action: 'ADD_CONSTRAINT', constraint });
      } else if (this.match(TokenType.LPAREN)) {
        // Parenthesized clause — either a single CONSTRAINT or a
        // comma-separated column list. Disambiguate on the first
        // token inside the parens.
        if (this.atTableConstraint()) {
          const constraint = this.parseTableConstraint();
          this.expect(TokenType.RPAREN);
          actions.push({ action: 'ADD_CONSTRAINT', constraint });
        } else {
          // Column list: ADD (col1 type [...], col2 type [...], …)
          do {
            if (this.atTableConstraint()) actions.push({ action: 'ADD_CONSTRAINT', constraint: this.parseTableConstraint() });
            else actions.push({ action: 'ADD_COLUMN', column: this.parseColumnDefinition() });
          } while (this.match(TokenType.COMMA));
          this.expect(TokenType.RPAREN);
          const last = actions[actions.length - 1];
          if (last?.action === 'ADD_COLUMN') Object.assign(last, this.parseAddedNestedTables());
        }
      } else {
        const column = this.parseColumnDefinition();
        actions.push({ action: 'ADD_COLUMN', column, ...this.parseAddedNestedTables() });
      }
    } else if (this.matchKeyword('MODIFY')) {
      // MODIFY PARTITION / SUBPARTITION / LOB (…) — administrative
      // clauses not modeled, swallowed as a no-op. Otherwise it's a
      // standard MODIFY column, optionally wrapped in parens and with
      // an ENCRYPT/DECRYPT clause instead of a type spec.
      if (this.matchKeyword('CONSTRAINT')) {
        const constraintName = this.expectIdentifier();
        if (this.checkKeyword('DEFERRABLE') || this.checkKeyword('NOT')) throw this.error(`Unexpected token: ${this.current().value}`);
        const state = this.parseDeferrableClause();
        actions.push({ action: 'SET_CONSTRAINT_STATE', constraintName, enabled: state.enabled, validate: state.validated, initiallyDeferred: state.initiallyDeferred, rely: state.rely });
      } else if (this.checkIdentifierOrKeyword('PARTITION')) {
        this.advance();
        const target = this.parsePartitionTarget();
        const space = this.parseSegmentSpaceChange();
        const words = this.consumeOptions(MODIFY_PARTITION_OPTIONS).join(' ');
        const localIndexes = words === 'UNUSABLE LOCAL INDEXES' ? 'UNUSABLE' : words === 'REBUILD UNUSABLE LOCAL INDEXES' ? 'REBUILD' : undefined;
        actions.push({ action: 'MODIFY_PARTITION', name: target.name, forExprs: target.forExprs, localIndexes, space });
      } else if (this.checkIdentifierOrKeyword('SUBPARTITION')
          || this.checkIdentifierOrKeyword('LOB')) {
        this.consumeRestOfStatement();
        actions.push({ action: 'SHRINK_SPACE' });
      } else if (this.match(TokenType.LPAREN)) {
        // `MODIFY (col ENCRYPT [USING 'alg'] [NO SALT] [...])` or a
        // standard `MODIFY (col TYPE [NOT NULL ...])` list. Peek the
        // token after the column name to decide.
        do {
          const { offset } = this.current().position;
          const colName = this.expectObjectName(MISSING_COLUMN_NAME);
          if (this.matchKeyword('ENCRYPT')) {
            actions.push({ action: 'ENCRYPT_COLUMN', columnName: colName, offset, encryption: this.parseColumnEncryption() });
          } else if (this.matchKeyword('DECRYPT')) {
            actions.push({ action: 'DECRYPT_COLUMN', columnName: colName, offset });
          } else {
            // Standard MODIFY (col TYPE …). Rewind so parseColumnDefinition
            // sees the column name again.
            this.pos -= 1;
            actions.push({ action: 'MODIFY_COLUMN', column: this.parseColumnDefinition() });
          }
        } while (this.match(TokenType.COMMA));
        this.expect(TokenType.RPAREN);
      } else {
        actions.push({ action: 'MODIFY_COLUMN', column: this.parseColumnDefinition() });
      }
    } else if (this.checkKeyword('SET') && this.peekNext()?.value.toUpperCase() === 'UNUSED') {
      this.advance(); this.advance();
      this.matchKeyword('COLUMN');
      const columnNames: string[] = [];
      if (this.match(TokenType.LPAREN)) {
        do { columnNames.push(this.expectIdentifier().toUpperCase()); } while (this.match(TokenType.COMMA));
        this.expect(TokenType.RPAREN);
      } else {
        columnNames.push(this.expectIdentifier().toUpperCase());
      }
      if (this.matchKeyword('CASCADE')) this.expectWord('CONSTRAINTS');
      this.matchWord('INVALIDATE');
      this.matchWord('ONLINE');
      actions.push({ action: 'SET_UNUSED', columnNames });
    } else if (this.matchKeyword('DROP')) {
      if (this.checkIdentifierOrKeyword('UNUSED')) {
        this.advance();
        if (this.checkIdentifierOrKeyword('COLUMNS')) this.advance(); else this.expectKeyword('COLUMN');
        if (this.matchWord('CHECKPOINT')) this.expect(TokenType.NUMBER_LITERAL);
        actions.push({ action: 'DROP_UNUSED_COLUMNS' });
      } else if (this.match(TokenType.LPAREN)) {
        do { actions.push({ action: 'DROP_COLUMN', columnName: this.expectObjectName(MISSING_COLUMN_NAME) }); } while (this.match(TokenType.COMMA));
        this.expect(TokenType.RPAREN);
        this.matchWord('INVALIDATE');
      } else if (this.matchKeyword('COLUMN')) {
        const columnName = this.expectObjectName(MISSING_COLUMN_NAME);
        const cascadeConstraints = this.matchKeyword('CASCADE') && this.matchWord('CONSTRAINTS');
        this.matchWord('INVALIDATE');
        actions.push({ action: 'DROP_COLUMN', columnName, cascadeConstraints: cascadeConstraints || undefined });
      } else if (this.matchKeyword('CONSTRAINT')) {
        const constraintName = this.expectIdentifier();
        const cascade = this.matchKeyword('CASCADE');
        actions.push({ action: 'DROP_CONSTRAINT', constraintName, cascade: cascade || undefined, indexAction: this.parseKeepOrDropIndex() });
      } else if (this.matchKeyword('PRIMARY')) {
        this.expectKeyword('KEY');
        const cascade = this.matchKeyword('CASCADE');
        actions.push({ action: 'DROP_KEY', key: 'PRIMARY', cascade: cascade || undefined, indexAction: this.parseKeepOrDropIndex() });
      } else if (this.matchKeyword('UNIQUE')) {
        this.expect(TokenType.LPAREN);
        const columns = this.parseIdentifierList();
        this.expect(TokenType.RPAREN);
        const cascade = this.matchKeyword('CASCADE');
        actions.push({ action: 'DROP_KEY', key: 'UNIQUE', columns, cascade: cascade || undefined, indexAction: this.parseKeepOrDropIndex() });
      } else if (this.matchKeyword('PARTITION')) {
        const target = this.parsePartitionTarget();
        const names = target.name ? [target.name] : [];
        while (this.match(TokenType.COMMA)) names.push(this.expectIdentifier());
        const updateIndexes = this.consumeRestNoticingUpdateIndexes();
        actions.push({ action: 'DROP_PARTITION', names, forExprs: target.forExprs, updateIndexes });
      } else if (this.matchKeyword('SUBPARTITION')) {
        const names = [this.expectIdentifier()];
        while (this.match(TokenType.COMMA)) names.push(this.expectIdentifier());
        this.consumeRestOfStatement();
        actions.push({ action: 'DROP_SUBPARTITION', names });
      } else if (this.checkIdentifierOrKeyword('SUPPLEMENTAL')) {
        // DROP SUPPLEMENTAL LOG GROUP name.
        this.advance(); // SUPPLEMENTAL
        this.matchKeyword('LOG'); this.matchKeyword('GROUP');
        const name = this.expectIdentifier();
        this.consumeRestOfStatement();
        actions.push({ action: 'DROP_SUPPLEMENTAL_LOG_GROUP', logGroupName: name });
      }
    } else if (this.matchKeyword('RENAME')) {
      if (this.checkIdentifierOrKeyword('SUBPARTITION')) {
        this.advance();
        const oldName = this.expectIdentifier();
        this.expectKeyword('TO');
        actions.push({ action: 'RENAME_SUBPARTITION', oldName, newName: this.expectIdentifier() });
      } else if (this.checkIdentifierOrKeyword('PARTITION')) {
        this.advance();
        const target = this.parsePartitionTarget();
        this.expectKeyword('TO');
        actions.push({ action: 'RENAME_PARTITION', oldName: target.name, forExprs: target.forExprs, newName: this.expectIdentifier() });
      } else if (this.matchKeyword('CONSTRAINT')) {
        const oldName = this.expectIdentifier();
        this.expectKeyword('TO');
        actions.push({ action: 'RENAME_CONSTRAINT', oldName, newName: this.expectIdentifier() });
      } else if (this.matchKeyword('COLUMN')) {
        const oldName = this.expectIdentifier();
        this.expectKeyword('TO');
        const newName = this.expectObjectName(MISSING_COLUMN_NAME);
        actions.push({ action: 'RENAME_COLUMN', oldName, newName });
      } else {
        this.expectKeyword('TO');
        const newName = this.expectIdentifier();
        let qualified = false;
        if (this.match(TokenType.DOT)) { this.expectIdentifier(); qualified = true; }
        actions.push({ action: 'RENAME_TABLE', newName, qualified });
      }
    } else if (this.matchKeyword('MOVE')) {
      // MOVE TABLESPACE x | MOVE COMPRESS [FOR QUERY|ARCHIVE LOW|HIGH]
      // MOVE PARTITION … / MOVE LOB (…) — metadata-only no-op.
      if (this.checkIdentifierOrKeyword('PARTITION')) {
        this.advance();
        const target = this.parsePartitionTarget();
        const tablespace = this.matchKeyword('TABLESPACE') ? this.expectIdentifier() : undefined;
        const updateIndexes = this.consumeRestNoticingUpdateIndexes();
        actions.push({ action: 'MOVE_PARTITION', name: target.name, forExprs: target.forExprs, tablespace, updateIndexes });
      } else if (this.checkIdentifierOrKeyword('LOB')
          || this.checkIdentifierOrKeyword('SUBPARTITION')) {
        this.consumeRestOfStatement();
        actions.push({ action: 'SHRINK_SPACE' });
      } else actions.push(...this.parseTableMove());
    } else if (this.matchKeyword('SHRINK')) {
      if (!this.matchKeyword('SPACE')) throw this.strayWord();
      let compact = false, cascade = false;
      while (this.matchKeyword('COMPACT') || this.matchKeyword('CASCADE')) {
        if (this.tokens[this.pos - 1]?.value.toUpperCase() === 'CASCADE') cascade = true;
        else compact = true;
      }
      actions.push({ action: 'SHRINK_SPACE', compact: compact || undefined, cascade: cascade || undefined, table: true });
    } else if ((this.checkKeyword('ENABLE') || this.checkKeyword('DISABLE'))
      && this.constraintStateAhead()) {
      const enabled = this.matchKeyword('ENABLE');
      if (!enabled) this.matchKeyword('DISABLE');
      let validate = enabled;
      if (this.matchKeyword('NOVALIDATE')) validate = false;
      else if (this.matchKeyword('VALIDATE')) validate = true;
      if (this.matchKeyword('PRIMARY')) {
        this.expectKeyword('KEY');
        actions.push({ action: 'SET_CONSTRAINT_STATE', key: { kind: 'PRIMARY_KEY' }, cascade: this.matchKeyword('CASCADE') || undefined, enabled, validate });
      } else if (this.matchKeyword('UNIQUE')) {
        this.expect(TokenType.LPAREN);
        const columns = [this.expectIdentifier().toUpperCase()];
        while (this.match(TokenType.COMMA)) columns.push(this.expectIdentifier().toUpperCase());
        this.expect(TokenType.RPAREN);
        actions.push({ action: 'SET_CONSTRAINT_STATE', key: { kind: 'UNIQUE', columns }, cascade: this.matchKeyword('CASCADE') || undefined, enabled, validate });
      } else {
        this.expectKeyword('CONSTRAINT');
        actions.push({ action: 'SET_CONSTRAINT_STATE', constraintName: this.expectIdentifier(), cascade: this.matchKeyword('CASCADE') || undefined, enabled, validate });
      }
      while (this.matchKeyword('KEEP') || this.matchKeyword('DROP')) this.expectKeyword('INDEX');

    } else if (this.matchKeyword('ENABLE')) {
      if (this.matchKeyword('ALL')) { this.expectKeyword('TRIGGERS'); actions.push({ action: 'ALL_TRIGGERS', enabled: true }); }
      else { this.expectKeyword('ROW'); this.expectKeyword('MOVEMENT'); actions.push({ action: 'ROW_MOVEMENT', enabled: true }); }
    } else if (this.matchKeyword('DISABLE')) {
      if (this.matchKeyword('ALL')) { this.expectKeyword('TRIGGERS'); actions.push({ action: 'ALL_TRIGGERS', enabled: false }); }
      else { this.expectKeyword('ROW'); this.expectKeyword('MOVEMENT'); actions.push({ action: 'ROW_MOVEMENT', enabled: false }); }
    } else if (this.checkIdentifierOrKeyword('READ') && ['ONLY', 'WRITE'].includes(this.peekNext()?.value?.toUpperCase() ?? '')) {
      this.advance();
      actions.push({ action: 'READ_ONLY', readOnly: this.advance().value.toUpperCase() === 'ONLY' });
    } else if (this.matchKeyword('ROW')) {
      // ROW STORE COMPRESS [ADVANCED|BASIC]
      this.matchKeyword('STORE');
      this.matchKeyword('COMPRESS');
      const parts = this.consumeOptions(COMPRESSION_WORDS);
      actions.push({ action: 'MOVE_COMPRESS', compressionLevel: parts.join(' ') || undefined });
    } else if (this.checkKeyword('NOCOMPRESS') || this.checkKeyword('COMPRESS')) {
      const compressing = this.advance().value.toUpperCase() === 'COMPRESS';
      const parts = this.consumeOptions(COMPRESSION_WORDS);
      actions.push({ action: 'MOVE_COMPRESS', compressionLevel: compressing ? parts.join(' ') || 'BASIC' : 'NOCOMPRESS' });
    } else if (this.matchWord('STORAGE')) {
      let initialAt: number | undefined;
      if (this.match(TokenType.LPAREN)) {
        let depth = 1;
        while (depth > 0 && !this.check(TokenType.EOF)) {
          if (this.check(TokenType.LPAREN)) depth++;
          else if (this.check(TokenType.RPAREN)) depth--;
          else if (initialAt === undefined && this.checkIdentifierOrKeyword('INITIAL')) initialAt = this.current().position.offset;
          this.advance();
        }
      }
      actions.push({ action: 'STORAGE', initialAt });
    } else if (this.checkIdentifierOrKeyword('TRUNCATE') && this.peekNext()?.value?.toUpperCase() === 'PARTITION') {
      this.advance(); this.advance();
      const target = this.parsePartitionTarget();
      const names = target.name ? [target.name] : [];
      while (this.match(TokenType.COMMA)) names.push(this.expectIdentifier());
      const updateIndexes = this.consumeRestNoticingUpdateIndexes();
      actions.push({ action: 'TRUNCATE_PARTITION', names, forExprs: target.forExprs, updateIndexes });
    } else if (this.checkIdentifierOrKeyword('TRUNCATE') && this.peekNext()?.value?.toUpperCase() === 'SUBPARTITION') {
      this.advance(); this.advance();
      const names = [this.expectIdentifier()];
      while (this.match(TokenType.COMMA)) names.push(this.expectIdentifier());
      this.consumeRestOfStatement();
      actions.push({ action: 'TRUNCATE_SUBPARTITION', names });
    } else if (this.checkIdentifierOrKeyword('SPLIT') && this.peekNext()?.value?.toUpperCase() === 'PARTITION') {
      this.advance(); this.advance();
      const splitTarget = this.parsePartitionTarget();
      if (!this.matchKeyword('AT')) this.expectKeyword('VALUES');
      const boundExprs = this.parsePartitionBound();
      const into: { name?: string; tablespace?: string }[] = [];
      if (this.matchKeyword('INTO')) {
        this.expect(TokenType.LPAREN);
        do {
          this.expectKeyword('PARTITION');
          const intoName = this.check(TokenType.COMMA) || this.check(TokenType.RPAREN) || this.checkKeyword('TABLESPACE') ? undefined : this.expectIdentifier();
          const tablespace = this.matchKeyword('TABLESPACE') ? this.expectIdentifier() : undefined;
          into.push({ name: intoName, tablespace });
        } while (this.match(TokenType.COMMA));
        this.expect(TokenType.RPAREN);
      }
      const updateIndexes = this.consumeRestNoticingUpdateIndexes();
      actions.push({ action: 'SPLIT_PARTITION', name: splitTarget.name, forExprs: splitTarget.forExprs, boundExprs, into, updateIndexes });
    } else if (this.checkIdentifierOrKeyword('MERGE') && this.peekNext()?.value?.toUpperCase() === 'PARTITIONS') {
      this.advance(); this.advance();
      const names = [this.expectIdentifier()];
      while (this.match(TokenType.COMMA)) names.push(this.expectIdentifier());
      const named = this.matchKeyword('INTO');
      if (named) this.expectKeyword('PARTITION');
      const intoName = !named || this.checkKeyword('TABLESPACE') || this.atStatementEnd() ? undefined : this.expectIdentifier();
      const tablespace = named && this.matchKeyword('TABLESPACE') ? this.expectIdentifier() : undefined;
      const updateIndexes = this.consumeRestNoticingUpdateIndexes();
      actions.push({ action: 'MERGE_PARTITIONS', names, into: { name: intoName, tablespace }, updateIndexes });
    } else if (this.checkIdentifierOrKeyword('EXCHANGE') && /^(?:SUB)?PARTITION$/i.test(this.peekNext()?.value ?? '')) {
      this.advance();
      const subpartition = this.advance().value.toUpperCase() === 'SUBPARTITION';
      const target = this.parsePartitionTarget();
      this.expectKeyword('WITH');
      this.expectKeyword('TABLE');
      let table = this.expectIdentifier();
      let exchangeSchema: string | undefined;
      if (this.match(TokenType.DOT)) { exchangeSchema = table; table = this.expectIdentifier(); }
      let validation = true;
      const text = this.consumeOptions(PARTITION_MAINTENANCE_OPTIONS).join(' ');
      if (/\bWITHOUT VALIDATION\b/.test(text)) validation = false;
      actions.push({ action: 'EXCHANGE_PARTITION', subpartition, name: target.name, forExprs: target.forExprs, schema: exchangeSchema, table, validation, includingIndexes: /\bINCLUDING INDEXES\b/.test(text), updateIndexes: indexMaintenance(text) });
    } else if (
      this.matchKeyword('TRUNCATE') ||
      this.matchKeyword('SPLIT')    || this.matchKeyword('MERGE')
    ) {
      // Partition / sub-partition administrative clauses — metadata-only
      // no-ops since the simulator does not implement partitioning.
      this.consumeRestOfStatement();
      actions.push({ action: 'SHRINK_SPACE' });
    } else if (/^(?:DE)?ALLOCATE$/i.test(this.current().value)) {
      const space = this.parseSegmentSpaceChange()!;
      actions.push({ action: space.space === 'ALLOCATE' ? 'ALLOCATE_EXTENT' : 'DEALLOCATE_UNUSED', ...space });
    } else if (this.checkIdentifierOrKeyword('LOGGING') || this.checkIdentifierOrKeyword('NOLOGGING') || ['PCTFREE', 'PCTUSED', 'INITRANS', 'MAXTRANS', 'CACHE', 'NOCACHE', 'PARALLEL', 'NOPARALLEL'].includes(this.current().value.toUpperCase())) {
      const attributes: import('./ASTNode').PhysicalAttributes = {};
      while (this.parsePhysicalAttribute(attributes)) continue;
      actions.push({ action: 'PHYSICAL', attributes });
    } else if (this.matchKeyword('FORCE')) {
      this.matchKeyword('LOGGING');
      actions.push({ action: 'SHRINK_SPACE' });
    } else if (this.matchKeyword('FLASHBACK')) {
      if (this.checkIdentifierOrKeyword('ARCHIVE')) this.advance();
      let archive: string | undefined;
      if (this.check(TokenType.IDENTIFIER)) archive = this.advance().value;
      actions.push({ action: 'FLASHBACK_ARCHIVE', archive });
    } else if (this.matchWord('REKEY')) {
      actions.push({ action: 'REKEY', algorithm: this.matchWord('USING') ? this.parseEncryptionAlgorithm() : undefined });
    } else if (this.checkIdentifierOrKeyword('INMEMORY')) {
      this.advance();
      this.consumeOptions(INMEMORY_OPTIONS);
      actions.push({ action: 'INMEMORY' });
    } else if (this.matchKeyword('NO')) {
      if (this.matchKeyword('FLASHBACK')) {
        if (this.checkIdentifierOrKeyword('ARCHIVE')) this.advance();
        actions.push({ action: 'NO_FLASHBACK_ARCHIVE' });
      } else if (this.checkIdentifierOrKeyword('INMEMORY')) {
        this.advance();
        actions.push({ action: 'NO_INMEMORY' });
      } else {
        this.matchKeyword('FORCE'); this.matchKeyword('LOGGING');
        actions.push({ action: 'SHRINK_SPACE' });
      }
    }

    return { type: 'AlterTableStatement', position: pos, schema, name, actions };
  }

  protected parseAlterUser(pos: import('../lexer/Token').SourcePosition): import('./ASTNode').AlterUserStatement {
    this.expectKeyword('USER');
    const username = this.expectPrincipalName(SUPPLIED_USER_NAMES);
    if (this.check(TokenType.SEMICOLON) || this.check(TokenType.EOF)) throw this.error(NO_ALTER_USER_OPTION);
    let password: string | undefined;
    let accountLock: boolean | undefined;
    let accountUnlock: boolean | undefined;
    let passwordExpire: boolean | undefined;
    let defaultTablespace: string | undefined;
    let temporaryTablespace: string | undefined;
    let profile: string | undefined;
    let authenticationKind: 'NONE' | 'PASSWORD' | 'EXTERNAL' | 'GLOBAL' | undefined;
    let externalName: string | undefined;
    let proxyOnlyConnect: boolean | undefined;
    let defaultRoleSpec: { mode: 'ALL' | 'NONE' | 'LIST' | 'EXCEPT'; roles: string[] } | undefined;
    let passwordByHash: boolean | undefined;
    let replacePassword: string | undefined;
    let proxy: import('./ASTNode').AlterUserStatement['proxy'];
    const quota: { size: string; tablespace: string }[] = [];

    while (!this.check(TokenType.SEMICOLON) && !this.check(TokenType.EOF)) {
      if (this.matchKeyword('NO')) {
        this.expectKeyword('AUTHENTICATION');
        authenticationKind = 'NONE';
      }
      else if (this.matchKeyword('IDENTIFIED')) {
        if (this.matchKeyword('BY')) {
          authenticationKind = 'PASSWORD';
          if (this.matchKeyword('VALUES')) {
            // IDENTIFIED BY VALUES '<verifier-hash>' — hash login.
            passwordByHash = true;
            password = this.expectIdentifierOrString();
          } else {
            password = this.expectIdentifierOrString();
            // Optional REPLACE <old> suffix (profile may demand it).
            if (this.matchKeyword('REPLACE')) {
              replacePassword = this.expectIdentifierOrString();
            }
          }
        } else if (this.matchKeyword('EXTERNALLY')) {
          authenticationKind = 'EXTERNAL';
          if (this.matchKeyword('AS')) externalName = this.expectIdentifierOrString();
        } else if (this.matchKeyword('GLOBALLY')) {
          authenticationKind = 'GLOBAL';
          if (this.matchKeyword('AS')) externalName = this.expectIdentifierOrString();
        } else {
          throw this.error('Expected BY, EXTERNALLY or GLOBALLY after IDENTIFIED');
        }
      }
      else if (this.matchKeyword('ACCOUNT')) {
        if (this.matchKeyword('LOCK')) accountLock = true;
        else { this.expectKeyword('UNLOCK'); accountUnlock = true; }
      }
      else if (this.matchKeyword('PASSWORD')) { this.expectKeyword('EXPIRE'); passwordExpire = true; }
      else if (this.matchKeyword('DEFAULT')) {
        if (this.matchKeyword('ROLE')) {
          defaultRoleSpec = this.parseDefaultRoleClause();
        } else {
          this.expectKeyword('TABLESPACE');
          defaultTablespace = this.expectIdentifier();
        }
      }
      else if (this.matchKeyword('TEMPORARY')) { this.expectKeyword('TABLESPACE'); temporaryTablespace = this.expectIdentifier(); }
      else if (this.matchKeyword('PROFILE')) { profile = this.expectIdentifier(); }
      else if (this.matchKeyword('QUOTA')) {
        const sizeVal = this.parseQuotaSize();
        this.expectKeyword('ON');
        const tsName = this.expectIdentifier();
        quota.push({ size: sizeVal, tablespace: tsName });
      }
      else if (this.matchKeyword('GRANT')) {
        // GRANT CONNECT THROUGH <proxy> [WITH ROLE <role>]
        this.expectKeyword('CONNECT');
        this.expectKeyword('THROUGH');
        const proxyName = this.expectIdentifier();
        let roleMode: NonNullable<typeof proxy>['roleMode'] = 'ALL';
        const roles: { name: string; offset: number }[] = [];
        let authenticationRequired = false;
        for (;;) {
          if (this.matchKeyword('WITH')) {
            if (this.matchKeyword('NO')) { this.expectKeyword('ROLES'); roleMode = 'NONE'; continue; }
            this.expectKeyword('ROLE');
            roleMode = this.matchKeyword('ALL') ? 'EXCEPT' : 'ONLY';
            if (roleMode === 'EXCEPT' && !this.matchKeyword('EXCEPT') && !this.matchWord('EXCEPT')) throw this.error(MISSING_EXCEPT);
            do {
              if (!this.check(TokenType.IDENTIFIER) && !this.check(TokenType.QUOTED_IDENTIFIER) && !this.check(TokenType.KEYWORD)) throw this.error(MISSING_ROLE_NAME);
              roles.push({ offset: this.current().position.offset, name: this.expectIdentifier() });
            } while (this.match(TokenType.COMMA));
          } else if (this.matchKeyword('AUTHENTICATION')) {
            this.expectKeyword('REQUIRED');
            authenticationRequired = true;
          } else break;
        }
        proxy = { mode: 'GRANT', proxy: proxyName, roleMode, roles, authenticationRequired: authenticationRequired || undefined };
      }
      else if (this.matchKeyword('PROXY')) {
        this.expectKeyword('ONLY');
        this.expectKeyword('CONNECT');
        proxyOnlyConnect = true;
      }
      else if (this.matchKeyword('REVOKE')) {
        // REVOKE CONNECT THROUGH <proxy>
        this.expectKeyword('CONNECT');
        this.expectKeyword('THROUGH');
        proxy = { mode: 'REVOKE', proxy: this.expectIdentifier() };
      }
      else break;
    }
    return { type: 'AlterUserStatement', position: pos, username, password, authenticationKind, externalName, accountLock, accountUnlock, passwordExpire, defaultTablespace, temporaryTablespace, profile, quota: quota.length > 0 ? quota : undefined, defaultRoleSpec, passwordByHash, replacePassword, proxy, proxyOnlyConnect };
  }

  /**
   * Parses the body of an ALTER USER `DEFAULT ROLE …` clause (with `DEFAULT
   * ROLE` already consumed). Accepts `ALL`, `ALL EXCEPT r1, r2`, `NONE`,
   * or an explicit comma-separated role list.
   */
  protected parseDefaultRoleClause(): { mode: 'ALL' | 'NONE' | 'LIST' | 'EXCEPT'; roles: string[] } {
    if (this.matchKeyword('ALL')) {
      if (this.matchKeyword('EXCEPT')) {
        return { mode: 'EXCEPT', roles: this.parseIdentifierList() };
      }
      return { mode: 'ALL', roles: [] };
    }
    if (this.matchKeyword('NONE')) return { mode: 'NONE', roles: [] };
    return { mode: 'LIST', roles: this.parseIdentifierList() };
  }

  // ── DROP ──────────────────────────────────────────────────────────

  protected parseDrop(): Statement {
    const pos = this.current().position;
    this.expectKeyword('DROP');
    if (this.matchKeyword('TABLE')) return this.parseDropTable(pos);
    if (this.matchKeyword('VIEW')) return this.parseDropView(pos);
    if (this.matchKeyword('INDEX')) return this.parseDropIndex(pos);
    if (this.matchKeyword('SEQUENCE')) return this.parseDropSequence(pos);
    if (this.matchKeyword('USER')) return this.parseDropUser(pos);
    if (this.matchKeyword('ROLE')) return this.parseDropRole(pos);
    if (this.matchKeyword('PROFILE')) return this.parseDropProfile(pos);
    const dialect = this.parseDialectDrop(pos);
    if (dialect) return dialect;
    throw this.error(`Unsupported DROP target: ${this.current().value}`);
  }

  protected parseDialectDrop(_pos: import('../lexer/Token').SourcePosition): Statement | null { return null; }

  protected parseDropTable(pos: import('../lexer/Token').SourcePosition): import('./ASTNode').DropTableStatement {
    let schema: string | undefined;
    let name = this.expectObjectName(MISSING_TABLE_NAME);
    if (this.match(TokenType.DOT)) { schema = name; name = this.expectObjectName(MISSING_TABLE_NAME); }
    const cascade = this.matchKeyword('CASCADE') ? (this.matchKeyword('CONSTRAINTS'), true) : false;
    const purge = this.matchKeyword('PURGE');
    return { type: 'DropTableStatement', position: pos, schema, name, cascade: cascade || undefined, purge: purge || undefined };
  }

  protected parseDropView(pos: import('../lexer/Token').SourcePosition): import('./ASTNode').DropViewStatement {
    let schema: string | undefined;
    let name = this.expectObjectName(MISSING_TABLE_NAME);
    if (this.match(TokenType.DOT)) { schema = name; name = this.expectObjectName(MISSING_TABLE_NAME); }
    const cascade = this.matchKeyword('CASCADE') ? (this.expectKeyword('CONSTRAINTS'), true) : undefined;
    return { type: 'DropViewStatement', position: pos, schema, name, cascade };
  }

  protected parseDropIndex(pos: import('../lexer/Token').SourcePosition): import('./ASTNode').DropIndexStatement {
    let schema: string | undefined;
    let name = this.expectObjectName(MISSING_INDEX_NAME);
    if (this.match(TokenType.DOT)) { schema = name; name = this.expectObjectName(MISSING_INDEX_NAME); }
    return { type: 'DropIndexStatement', position: pos, schema, name };
  }

  protected parseDropSequence(pos: import('../lexer/Token').SourcePosition): import('./ASTNode').DropSequenceStatement {
    let schema: string | undefined;
    let name = this.expectObjectName(MISSING_SEQUENCE_NAME);
    if (this.match(TokenType.DOT)) { schema = name; name = this.expectObjectName(MISSING_SEQUENCE_NAME); }
    return { type: 'DropSequenceStatement', position: pos, schema, name };
  }

  protected parseDropUser(pos: import('../lexer/Token').SourcePosition): import('./ASTNode').DropUserStatement {
    const username = this.expectPrincipalName(SUPPLIED_USER_NAMES);
    const cascade = this.matchKeyword('CASCADE');
    return { type: 'DropUserStatement', position: pos, username, cascade: cascade || undefined };
  }

  protected parseDropRole(pos: import('../lexer/Token').SourcePosition): import('./ASTNode').DropRoleStatement {
    const name = this.expectPrincipalName(SUPPLIED_ROLE_NAMES);
    return { type: 'DropRoleStatement', position: pos, name };
  }

  // ── PROFILE management ──────────────────────────────────────────

  protected parseCreateProfile(pos: import('../lexer/Token').SourcePosition): import('./ASTNode').CreateProfileStatement {
    const profileName = this.expectIdentifier();
    if (!this.matchWord('LIMIT')) throw this.error(MISSING_LIMIT);
    const limits = this.parseProfileLimits();
    return { type: 'CreateProfileStatement', position: pos, profileName, limits };
  }

  protected parseAlterProfile(pos: import('../lexer/Token').SourcePosition): import('./ASTNode').AlterProfileStatement {
    const profileName = this.expectIdentifier();
    if (!this.matchWord('LIMIT')) throw this.error(MISSING_LIMIT);
    const limits = this.parseProfileLimits();
    return { type: 'AlterProfileStatement', position: pos, profileName, limits };
  }

  protected parseAlterResourceCost(pos: import('../lexer/Token').SourcePosition): import('./ASTNode').AlterResourceCostStatement {
    this.advance();
    const cost = this.current().value.toUpperCase();
    if (cost !== 'COST') throw this.error('Expected COST after ALTER RESOURCE');
    this.advance();
    return { type: 'AlterResourceCostStatement', position: pos, costs: this.parseProfileLimits() };
  }

  protected parseDropProfile(pos: import('../lexer/Token').SourcePosition): import('./ASTNode').DropProfileStatement {
    const profileName = this.expectIdentifier();
    const cascade = this.matchKeyword('CASCADE');
    return { type: 'DropProfileStatement', position: pos, profileName, cascade: cascade || undefined };
  }

  protected requireProfileResource(_name: string): void {}

  private parseProfileLimits(): Map<string, string> {
    const limits = new Map<string, string>();
    while (!this.check(TokenType.EOF) && !this.check(TokenType.SEMICOLON)) {
      if (!this.check(TokenType.IDENTIFIER) && !this.check(TokenType.KEYWORD)) break;
      this.requireProfileResource(this.current().value.toUpperCase());
      const resName = this.expectIdentifierOrKeyword();
      if (this.atStatementEnd()) throw this.error(`${MISSING_PROFILE_VALUE}${resName.toUpperCase()}`);
      // Value can be a number, keyword (UNLIMITED, DEFAULT, NULL), or identifier (function name)
      // Special case: fractional days like 1/24 or 1/1440
      let value: string;
      const negative = this.check(TokenType.ARITHMETIC_OP) && this.current().value === '-' && this.peekNext()?.type === TokenType.NUMBER_LITERAL;
      if (negative) this.advance();
      if (this.check(TokenType.NUMBER_LITERAL)) {
        value = `${negative ? '-' : ''}${this.advance().value}`;
        // Check for optional division suffix: 1/24, 1/1440, etc.
        if (this.check(TokenType.SLASH)) {
          this.advance(); // consume /
          if (this.check(TokenType.NUMBER_LITERAL)) {
            const den = this.advance().value;
            value = `${value}/${den}`;
          }
        }
      } else if (this.checkKeyword('UNLIMITED') || this.checkKeyword('DEFAULT') || this.checkKeyword('NULL')) {
        value = this.advance().value.toUpperCase();
      } else {
        value = this.expectIdentifierOrKeyword();
      }
      limits.set(resName.toUpperCase(), value.toUpperCase());
    }
    return limits;
  }

  // ── COMMENT ON …  ─────────────────────────────────────────────────

  /**
   * `COMMENT ON {TABLE | COLUMN | MATERIALIZED VIEW} <name> IS '<text>';`
   * Real Oracle also accepts INDEXTYPE, OPERATOR, EDITION, MINING MODEL —
   * those are tolerated as TABLE/COLUMN equivalents (no first-class storage).
   */
  protected parseComment(): import('./ASTNode').CommentStatement {
    const pos = this.current().position;
    this.expectKeyword('COMMENT');
    this.expectKeyword('ON');
    let target: import('./ASTNode').CommentStatement['target'] = 'TABLE';
    if (this.matchKeyword('TABLE')) target = 'TABLE';
    else if (this.matchKeyword('COLUMN')) target = 'COLUMN';
    else if (this.matchKeyword('MATERIALIZED')) { this.expectKeyword('VIEW'); target = 'MATERIALIZED_VIEW'; }
    else if (this.matchKeyword('OPERATOR')) target = 'OPERATOR';
    else if (this.matchKeyword('INDEXTYPE')) target = 'INDEXTYPE';
    else if (this.matchKeyword('MINING')) { this.expectKeyword('MODEL'); target = 'MINING_MODEL'; }
    else this.expectKeyword('TABLE'); // raise standard mismatch error.

    const namePart = (): string => target === 'TABLE' ? this.expectObjectName(MISSING_TABLE_NAME) : this.expectIdentifier();
    const nameOffset = this.current().position.offset;
    const parts = [namePart()];
    while (this.match(TokenType.DOT)) parts.push(namePart());
    let columnName: string | undefined;
    if (target === 'COLUMN' && parts.length > 1) columnName = parts.pop();
    const tableName = parts.pop()!;
    const schema = parts.pop();

    this.expectKeyword('IS');
    const text = this.expectIdentifierOrString();
    return {
      type: 'CommentStatement', position: pos, target, nameOffset,
      schema: schema?.toUpperCase(), tableName: tableName.toUpperCase(),
      columnName: columnName?.toUpperCase(), text,
    };
  }

  // ── TRUNCATE ──────────────────────────────────────────────────────

  protected parseAnalyze(): import('./ASTNode').AnalyzeStatement {
    const pos = this.current().position;
    this.expectKeyword('ANALYZE');
    let target: 'TABLE' | 'INDEX' | 'CLUSTER' = 'TABLE';
    if (this.matchKeyword('TABLE')) target = 'TABLE';
    else if (this.matchKeyword('INDEX')) target = 'INDEX';
    else if (this.matchKeyword('CLUSTER')) target = 'CLUSTER';
    let schema: string | undefined;
    let nameOffset = this.current().position.offset;
    let name = this.expectIdentifier();
    if (this.match(TokenType.DOT)) { schema = name; nameOffset = this.current().position.offset; name = this.expectIdentifier(); }
    let action: import('./ASTNode').AnalyzeStatement['action'] | undefined;
    let chainedRowsTable: string | undefined;
    if (this.matchKeyword('COMPUTE')) { this.matchKeyword('STATISTICS'); action = 'COMPUTE_STATISTICS'; }
    else if (this.matchKeyword('ESTIMATE')) { this.matchKeyword('STATISTICS'); action = 'ESTIMATE_STATISTICS'; }
    else if (this.matchKeyword('VALIDATE')) { this.matchKeyword('STRUCTURE'); action = 'VALIDATE_STRUCTURE'; }
    else if (this.matchKeyword('DELETE')) { this.matchKeyword('STATISTICS'); action = 'DELETE_STATISTICS'; }
    else if (this.matchKeyword('LIST')) {
      this.expectKeyword('CHAINED');
      this.expectKeyword('ROWS');
      action = 'LIST_CHAINED_ROWS';
      if (this.matchKeyword('INTO')) chainedRowsTable = this.expectIdentifier();
    }
    if (action === undefined) throw this.error(INVALID_ANALYZE_COMMAND);
    let readsIndexes = false;
    if (action === 'DELETE_STATISTICS') this.matchWord('SYSTEM');
    else if (action === 'VALIDATE_STRUCTURE') this.parseStructureValidationOptions();
    else if (action !== 'LIST_CHAINED_ROWS') readsIndexes = this.parseStatisticsOptions();
    return { type: 'AnalyzeStatement', position: pos, target, schema, name, nameOffset, action, chainedRowsTable, ...(readsIndexes ? { readsIndexes } : {}) };
  }

  private parseStructureValidationOptions(): void {
    if (this.matchKeyword('CASCADE') && !this.matchWord('FAST')) this.matchWord('COMPLETE');
    if (!this.matchKeyword('ONLINE')) this.matchKeyword('OFFLINE');
    if (this.matchKeyword('INTO')) this.expectIdentifier();
  }

  private parseStatisticsOptions(): boolean {
    let readsIndexes = !this.checkKeyword('FOR');
    while (this.matchKeyword('FOR')) {
      if (this.matchKeyword('TABLE')) continue;
      if (this.matchKeyword('COLUMNS')) {
        do this.expectObjectName(MISSING_COLUMN_NAME); while (this.match(TokenType.COMMA));
      } else if (this.matchKeyword('ALL')) {
        if (!this.matchKeyword('LOCAL')) this.matchWord('INDEXED');
        if (this.matchWord('INDEXES')) readsIndexes = true;
        else if (!this.matchWord('COLUMNS')) throw this.strayWord();
      } else throw this.strayWord();
      if (this.matchWord('SIZE')) this.expect(TokenType.NUMBER_LITERAL);
    }
    if (!this.matchWord('SAMPLE')) return readsIndexes;
    this.expect(TokenType.NUMBER_LITERAL);
    if (!this.matchWord('PERCENT') && !this.matchKeyword('ROWS')) throw this.strayWord();
    return readsIndexes;
  }

  private parseTableMove(): import('./ASTNode').AlterTableAction[] {
    let tablespace = '';
    let online = false;
    let compressionLevel: string | undefined;
    const attributes: import('./ASTNode').PhysicalAttributes = {};
    for (;;) {
      if (this.matchKeyword('ONLINE')) online = true;
      else if (this.matchKeyword('TABLESPACE')) tablespace = this.expectIdentifier();
      else if (this.matchKeyword('NOCOMPRESS')) compressionLevel = 'NOCOMPRESS';
      else if (this.matchKeyword('COMPRESS')) compressionLevel = this.consumeOptions(COMPRESSION_WORDS).filter(word => word !== 'FOR').join(' ') || 'BASIC';
      else if (this.checkKeyword('ROW') || this.checkIdentifierOrKeyword('INCLUDING') || this.checkIdentifierOrKeyword('UPDATE')) this.consumeOptions(TABLE_MOVE_OPTIONS);
      else if (!this.parsePhysicalAttribute(attributes)) break;
    }
    delete attributes.parallel;
    delete attributes.parallelInstances;
    const actions: import('./ASTNode').AlterTableAction[] = [{ action: 'MOVE_TABLESPACE', tablespace, online }];
    if (compressionLevel !== undefined) actions.push({ action: 'MOVE_COMPRESS', compressionLevel });
    if (Object.keys(attributes).length > 0) actions.push({ action: 'PHYSICAL', attributes });
    return actions;
  }

  /** Parse the tail of `ALTER TABLE … ADD SUPPLEMENTAL LOG …`. */
  protected parseAddSupplemental(): import('./ASTNode').AlterTableAction {
    // SUPPLEMENTAL LOG {DATA (mode) COLUMNS | GROUP name (col,…) [ALWAYS]}
    this.advance(); // SUPPLEMENTAL
    this.matchKeyword('LOG');
    if (this.matchKeyword('DATA')) {
      this.match(TokenType.LPAREN);
      let mode: 'PRIMARY_KEY' | 'UNIQUE' | 'FOREIGN_KEY' | 'ALL' = 'ALL';
      if (this.matchKeyword('PRIMARY')) { this.expectKeyword('KEY'); mode = 'PRIMARY_KEY'; }
      else if (this.matchKeyword('UNIQUE')) mode = 'UNIQUE';
      else if (this.matchKeyword('FOREIGN')) { this.expectKeyword('KEY'); mode = 'FOREIGN_KEY'; }
      else if (this.matchKeyword('ALL')) mode = 'ALL';
      this.match(TokenType.RPAREN);
      this.matchKeyword('COLUMNS');
      this.consumeRestOfStatement();
      return { action: 'ADD_SUPPLEMENTAL_LOG_DATA', mode };
    }
    this.expectKeyword('GROUP');
    const logGroupName = this.expectIdentifier();
    const columns: string[] = [];
    if (this.match(TokenType.LPAREN)) {
      do { columns.push(this.expectIdentifier()); } while (this.match(TokenType.COMMA));
      this.expect(TokenType.RPAREN);
    }
    const always = this.matchKeyword('ALWAYS');
    this.consumeRestOfStatement();
    return { action: 'ADD_SUPPLEMENTAL_LOG_GROUP', logGroupName, columns, always };
  }

  protected parseSetStatement(): import('./ASTNode').SetTransactionStatement
    | import('./ASTNode').SetConstraintsStatement | import('./ASTNode').SetRoleStatement {
    const pos = this.current().position;
    this.expectKeyword('SET');
    // SET TRANSACTION [READ ONLY|READ WRITE] [ISOLATION LEVEL …] [NAME 'x']
    // SET ROLE r [, r2…] | SET ROLE NONE | SET ROLE ALL [EXCEPT …]
    // SET CONSTRAINT[S] {ALL | name [,…]} {DEFERRED | IMMEDIATE}
    if (this.matchKeyword('TRANSACTION')) {
      let readOnly: boolean | undefined;
      let rollbackSegment: string | undefined;
      let isolationLevel: 'READ_COMMITTED' | 'SERIALIZABLE' | undefined;
      if (this.matchKeyword('READ')) {
        if (this.matchKeyword('ONLY')) readOnly = true;
        else { this.matchKeyword('WRITE'); readOnly = false; }
      } else if (this.matchWord('USE')) {
        this.expectWord('ROLLBACK');
        this.expectWord('SEGMENT');
        rollbackSegment = this.expectIdentifierOrKeyword();
      } else if (this.matchKeyword('ISOLATION')) {
        this.matchKeyword('LEVEL');
        if (this.matchKeyword('SERIALIZABLE')) isolationLevel = 'SERIALIZABLE';
        else { this.matchKeyword('READ'); this.matchKeyword('COMMITTED'); isolationLevel = 'READ_COMMITTED'; }
      }
      let name: string | undefined;
      if (this.matchWord('NAME')) name = this.expectStringLiteralText();
      if (!this.check(TokenType.SEMICOLON) && !this.check(TokenType.EOF)) throw this.error(`Unexpected token after statement: ${this.current().value}`);
      return { type: 'SetTransactionStatement', position: pos, readOnly, isolationLevel, name, rollbackSegment };
    }
    if (this.matchKeyword('CONSTRAINTS') || this.matchKeyword('CONSTRAINT')) {
      let all = false;
      const names: string[] = [];
      const nameOffsets: number[] = [];
      if (this.matchKeyword('ALL')) {
        all = true;
      } else {
        do { nameOffsets.push(this.current().position.offset); names.push(this.expectIdentifier().toUpperCase()); } while (this.match(TokenType.COMMA));
      }
      let mode: 'DEFERRED' | 'IMMEDIATE' = 'IMMEDIATE';
      if (this.matchKeyword('DEFERRED')) mode = 'DEFERRED';
      else this.matchKeyword('IMMEDIATE');
      return { type: 'SetConstraintsStatement', position: pos, all, names: all ? undefined : names, nameOffsets: all ? undefined : nameOffsets, mode };
    }
    if (this.matchKeyword('ROLE')) return this.parseSetRoleBody(pos);
    throw this.error(`Unsupported SET target: ${this.current().value}`);
  }

  /**
   * Body of `SET ROLE`, after the `ROLE` keyword.
   *
   * `NONE` disables everything, `ALL [EXCEPT r, …]` enables every granted
   * role but the named ones, and a bare list enables exactly those —
   * each optionally carrying the password of a role created
   * `IDENTIFIED BY`.
   */
  protected enabledRoleName(): string { return this.expectIdentifier().toUpperCase(); }

  protected expectRolePassword(): void { this.expectKeyword('BY'); }

  protected parseSetRoleBody(pos: import('../lexer/Token').SourcePosition): import('./ASTNode').SetRoleStatement {
    if (this.matchKeyword('NONE')) {
      return { type: 'SetRoleStatement', position: pos, mode: 'NONE', roles: [] };
    }
    const roles: { name: string; password?: string }[] = [];
    const all = this.matchKeyword('ALL');
    if (all && !this.matchKeyword('EXCEPT')) {
      return { type: 'SetRoleStatement', position: pos, mode: 'ALL', roles: [] };
    }
    do {
      const name = this.enabledRoleName();
      let password: string | undefined;
      if (this.matchKeyword('IDENTIFIED')) {
        this.expectRolePassword();
        password = this.expectIdentifierOrString();
      }
      roles.push({ name, password });
    } while (this.match(TokenType.COMMA));
    return { type: 'SetRoleStatement', position: pos, mode: all ? 'ALL' : 'LIST', roles };
  }

  protected parseFlashback(): import('./ASTNode').FlashbackStatement {
    const pos = this.current().position;
    this.expectKeyword('FLASHBACK');
    let target: 'DATABASE' | 'TABLE' = 'DATABASE';
    let schema: string | undefined;
    let name: string | undefined;
    const standby = this.matchKeyword('STANDBY');
    if (this.matchKeyword('TABLE')) {
      target = 'TABLE';
      name = this.expectIdentifier();
      if (this.match(TokenType.DOT)) { schema = name; name = this.expectIdentifier(); }
    } else {
      this.matchKeyword('DATABASE');
      if (this.check(TokenType.IDENTIFIER) && this.current().value.toUpperCase() !== 'TO') this.advance();
    }
    let toKind: 'SCN' | 'TIMESTAMP' | 'BEFORE_DROP' | 'RESETLOGS' | 'RESTORE_POINT' | 'RAW' = 'RAW';
    let toExpr: import('./ASTNode').Expression | undefined;
    let restorePoint: string | undefined;
    let renameTo: string | undefined;
    let before = false;
    if (this.matchKeyword('TO')) {
      before = this.matchKeyword('BEFORE');
      if (before && this.matchKeyword('DROP')) {
        toKind = 'BEFORE_DROP';
        before = false;
        if (this.checkIdentifierOrKeyword('RENAME')) {
          this.advance();
          this.expectKeyword('TO');
          renameTo = this.expectIdentifier();
        }
      } else if (this.checkIdentifierOrKeyword('RESTORE') && this.peekNext()?.value.toUpperCase() === 'POINT') {
        this.advance(); this.advance();
        toKind = 'RESTORE_POINT';
        restorePoint = this.expectIdentifier().toUpperCase();
      } else if (before && this.matchKeyword('RESETLOGS')) {
        toKind = 'RESETLOGS';
      } else if (this.matchKeyword('SCN')) {
        toKind = 'SCN';
        toExpr = this.parseExpression();
      } else if (this.matchKeyword('TIMESTAMP')) {
        toKind = 'TIMESTAMP';
        toExpr = this.parseExpression();
      }
    }
    const parts: string[] = [];
    if (toKind === 'RAW') while (!this.atStatementEnd()) parts.push(this.advance().value);
    else if (this.matchKeyword('ENABLE') || this.matchKeyword('DISABLE')) this.expectWord('TRIGGERS');
    const toText = toKind === 'RAW'
      ? `TO ${parts.join(' ')}`.trim()
      : `TO ${toKind.replace('_', ' ')}${toExpr ? ' …' : ''}`;
    return { type: 'FlashbackStatement', position: pos, target, schema, name, to: toText, toKind, toExpr, before, standby, restorePoint, renameTo };
  }

  protected parsePurge(): import('./ASTNode').PurgeStatement {
    const pos = this.current().position;
    this.expectKeyword('PURGE');
    if (this.matchKeyword('RECYCLEBIN')) return { type: 'PurgeStatement', position: pos, target: 'RECYCLEBIN' };
    if (this.matchKeyword('DBA_RECYCLEBIN')
        || (this.current().type === TokenType.IDENTIFIER && this.current().value.toUpperCase() === 'DBA_RECYCLEBIN'
            && (this.advance(), true))) {
      return { type: 'PurgeStatement', position: pos, target: 'DBA_RECYCLEBIN' };
    }
    if (this.matchKeyword('TABLE')) {
      let name = this.expectIdentifier();
      let schema: string | undefined;
      if (this.match(TokenType.DOT)) { schema = name; name = this.expectIdentifier(); }
      return { type: 'PurgeStatement', position: pos, target: 'TABLE', schema, name };
    }
    if (this.matchKeyword('INDEX')) {
      let name = this.expectIdentifier();
      let schema: string | undefined;
      if (this.match(TokenType.DOT)) { schema = name; name = this.expectIdentifier(); }
      return { type: 'PurgeStatement', position: pos, target: 'INDEX', schema, name };
    }
    if (this.matchKeyword('TABLESPACE')) {
      const name = this.expectIdentifier();
      const schema = this.matchWord('USER') ? this.expectIdentifier() : undefined;
      return { type: 'PurgeStatement', position: pos, target: 'TABLESPACE', schema, name };
    }
    if (this.matchKeyword('USER_RECYCLEBIN')) {
      return { type: 'PurgeStatement', position: pos, target: 'USER' };
    }
    // Unknown variant — treat as USER recyclebin purge.
    this.consumeRestOfStatement();
    return { type: 'PurgeStatement', position: pos, target: 'USER' };
  }

  protected parseTruncateCluster(_pos: import('../lexer/Token').SourcePosition): Statement | null { return null; }

  protected unknownTruncateOption(): Error {
    return this.error('Unexpected token: ' + this.current().value);
  }

  protected parseTruncate(): Statement {
    const pos = this.current().position;
    this.expectKeyword('TRUNCATE');
    const clusterStatement = this.parseTruncateCluster(pos);
    if (clusterStatement !== null) return clusterStatement;
    this.expectKeyword('TABLE');
    let schema: string | undefined;
    const nameOffset = this.current().position.offset;
    let name = this.expectObjectName(MISSING_TABLE_NAME);
    if (this.match(TokenType.DOT)) { schema = name; name = this.expectObjectName(MISSING_TABLE_NAME); }
    let cascade = false;
    let storage: import('./ASTNode').TruncatedStorage | undefined;
    while (!this.isStatementBoundary()) {
      if (this.matchWord('PRESERVE') || this.matchWord('PURGE')) { this.expectKeyword('MATERIALIZED'); this.expectKeyword('VIEW'); this.expectKeyword('LOG'); }
      else if (storage === undefined && (this.checkIdentifierOrKeyword('DROP') || this.checkIdentifierOrKeyword('REUSE'))) {
        const reused = this.advance().value.toUpperCase() === 'REUSE';
        storage = reused ? 'REUSE' : this.matchWord('ALL') ? 'DROP ALL' : 'DROP';
        if (!this.matchWord('STORAGE')) throw this.unknownTruncateOption();
      }
      else if (this.matchWord('CASCADE')) cascade = true;
      else break;
    }
    return { type: 'TruncateTableStatement', position: pos, schema, name, nameOffset, ...(cascade ? { cascade } : {}), ...(storage !== undefined ? { storage } : {}) };
  }

  // ── GRANT / REVOKE ────────────────────────────────────────────────

  protected parseGrant(): import('./ASTNode').GrantStatement {
    const pos = this.current().position;
    this.expectKeyword('GRANT');
    const listStart = this.pos;
    const { privileges, privilegeColumns, starts } = this.parsePrivilegeListWithColumns();
    let objectName: string | undefined;
    let objectSchema: string | undefined;
    let objectType: string | undefined;
    if (this.matchKeyword('ON')) {
      this.requireObjectPrivileges(privileges, listStart);
      if (this.matchKeyword('DIRECTORY')) {
        objectType = 'DIRECTORY';
        objectName = this.expectIdentifier();
      } else {
        objectName = this.expectObjectName(MISSING_TABLE_NAME);
        if (this.match(TokenType.DOT)) { objectSchema = objectName; objectName = this.expectObjectName(MISSING_TABLE_NAME); }
      }
    }
    if (objectName === undefined) this.requireGrantedNames(starts, 'TO');
    this.expectKeyword('TO');
    const codeGrantee = this.parseCodeGrantee();
    const grantees = codeGrantee ? [codeGrantee.name] : this.parseIdentifierList();
    let withGrantOption = false;
    let withAdminOption = false;
    const passwords = objectName === undefined ? this.parseGranteePasswords(grantees.length) : undefined;
    if (this.matchKeyword('WITH')) {
      if (this.matchKeyword('GRANT')) {
        this.expectKeyword('OPTION');
        withGrantOption = true;
      } else if (this.matchKeyword('ADMIN')) {
        this.expectKeyword('OPTION');
        withAdminOption = true;
      } else if (this.matchKeyword('DELEGATE')) {
        // WITH DELEGATE OPTION — Database Vault flavour, tolerated as
        // ADMIN OPTION equivalent.
        this.expectKeyword('OPTION');
        withAdminOption = true;
      }
    }
    this.skipContainerClause();
    return { type: 'GrantStatement', position: pos, privileges, privilegeColumns, objectType, objectSchema, objectName, grantees, grantee: grantees[0], withGrantOption: withGrantOption || undefined, withAdminOption: withAdminOption || undefined, codeGrantee, ...(passwords === undefined ? {} : { passwords }) };
  }

  protected parseGranteePasswords(granteeCount: number): string[] | undefined {
    if (!this.matchKeyword('IDENTIFIED')) return undefined;
    this.expectKeyword('BY');
    const passwords = [this.expectIdentifierOrString()];
    while (passwords.length < granteeCount && this.match(TokenType.COMMA)) passwords.push(this.expectIdentifierOrString());
    return passwords;
  }

  protected parseRevoke(): import('./ASTNode').RevokeStatement {
    const pos = this.current().position;
    this.expectKeyword('REVOKE');
    // Optional `ADMIN OPTION FOR` / `GRANT OPTION FOR` prefix — strips
    // the WITH-ADMIN/WITH-GRANT flag from the existing grant rather
    // than removing the grant itself.
    let strippingOption: 'ADMIN' | 'GRANT' | undefined;
    if (this.matchKeyword('ADMIN')) {
      this.expectKeyword('OPTION');
      this.expectKeyword('FOR');
      strippingOption = 'ADMIN';
    } else if (this.matchKeyword('GRANT')) {
      this.expectKeyword('OPTION');
      this.expectKeyword('FOR');
      strippingOption = 'GRANT';
    }
    const listStart = this.pos;
    const { privileges, privilegeColumns, starts } = this.parsePrivilegeListWithColumns();
    let objectName: string | undefined;
    let objectSchema: string | undefined;
    let objectType: string | undefined;
    if (this.matchKeyword('ON')) {
      this.requireObjectPrivileges(privileges, listStart);
      if (this.matchKeyword('DIRECTORY')) {
        objectType = 'DIRECTORY';
        objectName = this.expectIdentifier();
      } else {
        objectName = this.expectIdentifier();
        if (this.match(TokenType.DOT)) { objectSchema = objectName; objectName = this.expectIdentifier(); }
      }
    }
    if (objectName === undefined) this.requireGrantedNames(starts, 'FROM');
    this.expectKeyword('FROM');
    const codeGrantee = this.parseCodeGrantee();
    const grantees = codeGrantee ? [codeGrantee.name] : this.parseIdentifierList();
    this.skipContainerClause();
    return { type: 'RevokeStatement', position: pos, privileges, privilegeColumns, objectType, objectSchema, objectName, grantees, grantee: grantees[0], strippingOption, codeGrantee };
  }

  private requireObjectPrivileges(privileges: readonly string[], listStart: number): void {
    const refused = privileges.findIndex(privilege => / ANY |^(?:CREATE|DROP|ALTER) \S/i.test(privilege));
    if (refused < 0) return;
    let depth = 0;
    let index = 0;
    this.pos = listStart;
    while (index < refused) {
      const token = this.advance();
      if (token.type === TokenType.LPAREN) depth++;
      else if (token.type === TokenType.RPAREN) depth--;
      else if (token.type === TokenType.COMMA && depth === 0) index++;
    }
    throw this.error(MISSING_PRIVILEGE);
  }

  protected skipContainerClause(): void {
    if (!this.matchKeyword('CONTAINER')) return;
    this.match(TokenType.COMPARISON_OP);
    this.advance();
  }

  protected parseCodeGrantee(): { kind: 'PACKAGE' | 'FUNCTION' | 'PROCEDURE'; schema?: string; name: string } | undefined {
    const word = this.current().value.toUpperCase();
    if (word !== 'PACKAGE' && word !== 'FUNCTION' && word !== 'PROCEDURE') return undefined;
    this.advance();
    let name = this.expectIdentifier();
    let schema: string | undefined;
    if (this.match(TokenType.DOT)) { schema = name; name = this.expectIdentifier(); }
    return { kind: word, schema, name };
  }

  /**
   * Like {@link parsePrivilegeList} but also captures `priv(col1, col2)`
   * column lists for column-level GRANT/REVOKE.
   */
  protected missingPrivilege(): Error { return this.error(MISSING_PRIVILEGE); }

  protected isSystemPrivilegeName(_name: string): boolean { return false; }

  private requireGrantedNames(starts: readonly number[], direction: 'TO' | 'FROM'): void {
    const directed = this.checkKeyword(direction);
    for (const [index, start] of starts.entries()) {
      const words: string[] = [];
      for (let at = start; at < this.pos && this.tokens[at].type !== TokenType.COMMA; at++) words.push(this.tokens[at].value.toUpperCase());
      const known = words.map((_word, last) => this.isSystemPrivilegeName(words.slice(0, last + 1).join(' '))).lastIndexOf(true);
      if (known >= 0 && !directed && index === starts.length - 1) {
        this.pos = Math.min(this.pos, start + known + 1);
        throw this.error(MISSING_GRANT_DIRECTION);
      }
      if (known >= 0 || (directed && (words.length === 1 || !this.isRoleLike(words[0])))) continue;
      if (directed || index === starts.length - 1) {
        this.pos = start;
        throw this.missingPrivilege();
      }
    }
  }

  private isRoleLike(word: string): boolean { return !PRIVILEGE_VERBS.has(word); }

  protected parsePrivilegeListWithColumns(): { privileges: string[]; privilegeColumns?: Record<string, string[]>; starts: number[] } {
    const privileges: string[] = [];
    const starts: number[] = [];
    const cols: Record<string, string[]> = {};
    do {
      starts.push(this.pos);
      let priv = this.expectIdentifierOrKeyword();
      while (this.check(TokenType.KEYWORD) || this.check(TokenType.IDENTIFIER)) {
        const next = this.current().value.toUpperCase();
        if (['ON', 'TO', 'FROM', 'WITH'].includes(next)) break;
        priv += ' ' + this.advance().value;
      }
      if (this.check(TokenType.LPAREN) && !['INSERT', 'UPDATE', 'REFERENCES'].includes(priv.toUpperCase())) throw this.error("Expected keyword 'ON'");
      if (this.match(TokenType.LPAREN)) {
        const list: string[] = [this.expectIdentifier()];
        while (this.match(TokenType.COMMA)) list.push(this.expectIdentifier());
        this.expect(TokenType.RPAREN);
        cols[priv.toUpperCase()] = list;
      }
      privileges.push(priv);
    } while (this.match(TokenType.COMMA));
    return { privileges, starts, privilegeColumns: Object.keys(cols).length > 0 ? cols : undefined };
  }

  protected parsePrivilegeList(): string[] {
    const privs: string[] = [];
    do {
      let priv = this.expectIdentifierOrKeyword();
      // Multi-word privileges: CREATE SESSION, SELECT ANY TABLE, etc.
      while (this.check(TokenType.KEYWORD) || this.check(TokenType.IDENTIFIER)) {
        const next = this.current().value.toUpperCase();
        if (['ON', 'TO', 'FROM', 'WITH'].includes(next)) break;
        priv += ' ' + this.advance().value;
      }
      privs.push(priv);
    } while (this.match(TokenType.COMMA));
    return privs;
  }

  // ── COMMIT / ROLLBACK / SAVEPOINT ─────────────────────────────────

  protected parseCommit(): CommitStatement {
    const pos = this.current().position;
    this.expectKeyword('COMMIT');
    this.matchKeyword('WORK');
    if (this.matchKeyword('FORCE')) {
      const force = this.expectStringLiteralText();
      if (this.match(TokenType.COMMA)) this.advance();
      return { type: 'CommitStatement', position: pos, force };
    }
    if (this.matchKeyword('COMMENT')) this.expectStringLiteralText();
    if (this.checkIdentifierOrKeyword('WRITE')) {
      this.advance();
      const words: string[] = [];
      while (this.checkIdentifierOrKeyword('IMMEDIATE') || this.checkIdentifierOrKeyword('BATCH') || this.checkIdentifierOrKeyword('WAIT') || this.checkIdentifierOrKeyword('NOWAIT')) words.push(this.advance().value.toUpperCase());
    }
    return { type: 'CommitStatement', position: pos };
  }

  protected parseRollback(): RollbackStatement {
    const pos = this.current().position;
    this.expectKeyword('ROLLBACK');
    this.matchKeyword('WORK');
    let savepoint: string | undefined;
    if (this.matchKeyword('FORCE')) return { type: 'RollbackStatement', position: pos, force: this.expectStringLiteralText() };
    if (this.matchKeyword('TO')) {
      this.matchKeyword('SAVEPOINT');
      savepoint = this.expectIdentifier();
    }
    return { type: 'RollbackStatement', position: pos, savepoint };
  }

  protected parseSavepoint(): SavepointStatement {
    const pos = this.current().position;
    this.expectKeyword('SAVEPOINT');
    if (this.atStatementEnd()) throw this.error(MISSING_SAVEPOINT_NAME);
    if (this.check(TokenType.NUMBER_LITERAL)) throw this.strayWord();
    const name = this.expectIdentifier();
    return { type: 'SavepointStatement', position: pos, name };
  }

  protected errorLoggingAhead(): boolean {
    return this.checkIdentifierOrKeyword('LOG') && this.peekNext()?.value.toUpperCase() === 'ERRORS';
  }

  protected parseErrorLoggingClause(): import('./ASTNode').ErrorLoggingClause | null {
    if (!this.checkIdentifierOrKeyword('LOG')) return null;
    this.advance();
    this.expectWord('ERRORS');
    let table: { schema?: string; name: string; offset: number } | undefined;
    let tag: Expression | undefined;
    if (this.matchKeyword('INTO')) {
      const offset = this.current().position.offset;
      const first = this.expectObjectName(MISSING_TABLE_NAME);
      if (this.match(TokenType.DOT)) table = { schema: first, name: this.expectIdentifier(), offset };
      else table = { name: first, offset };
    }
    if (this.match(TokenType.LPAREN)) {
      tag = this.parseExpression();
      this.expect(TokenType.RPAREN);
    }
    let rejectLimit: number | 'UNLIMITED' = 0;
    let rejectLimitOffset = this.current().position.offset;
    if (this.matchWord('REJECT')) {
      if (!this.matchWord('LIMIT')) throw this.error(REJECT_WITHOUT_LIMIT);
      rejectLimitOffset = this.current().position.offset;
      if (this.matchWord('UNLIMITED')) rejectLimit = 'UNLIMITED';
      else {
        const negative = this.current().type === TokenType.ARITHMETIC_OP && this.current().value === '-';
        if (negative) this.advance();
        if (!this.check(TokenType.NUMBER_LITERAL)) throw this.error(INVALID_REJECT_LIMIT);
        const value = Number(this.advance().value);
        rejectLimit = negative ? -value : value;
      }
    }
    return { table, tag, rejectLimit, rejectLimitOffset };
  }

  // ── RETURNING clause ──────────────────────────────────────────────

  protected parseReturningClause(): import('./ASTNode').ReturningClause | null {
    if (!this.matchKeyword('RETURNING') && !this.matchKeyword('RETURN')) return null;
    const pos = this.tokens[this.pos - 1].position;
    const columns = this.parseExpressionList();
    this.expectKeyword('INTO');
    const into: string[] = [];
    do { into.push(this.expect(TokenType.BIND_VARIABLE).value); } while (this.match(TokenType.COMMA));
    return { type: 'ReturningClause', position: pos, columns, into };
  }

  // ── Expression Parser (Pratt / Precedence Climbing) ───────────────

  private conditionExpected = false;

  protected parseCondition(): Expression {
    this.conditionExpected = true;
    try { return this.parseOr(); } finally { this.conditionExpected = false; }
  }

  protected parseExpression(): Expression {
    const outer = this.conditionExpected;
    this.conditionExpected = false;
    try { return this.parseOr(); } finally { this.conditionExpected = outer; }
  }

  protected parseOr(): Expression {
    let left = this.parseAnd();
    while (this.matchKeyword('OR')) {
      const pos = this.tokens[this.pos - 1].position;
      const right = this.parseAnd();
      left = { type: 'BinaryExpr', position: pos, operator: 'OR', left, right };
    }
    return left;
  }

  protected parseAnd(): Expression {
    let left = this.parseNot();
    while (this.matchKeyword('AND')) {
      const pos = this.tokens[this.pos - 1].position;
      const right = this.parseNot();
      left = { type: 'BinaryExpr', position: pos, operator: 'AND', left, right };
    }
    return left;
  }

  protected expectsCondition(): boolean { return this.conditionExpected; }

  protected parseNot(): Expression {
    if (this.matchKeyword('NOT')) {
      const pos = this.tokens[this.pos - 1].position;
      return { type: 'UnaryExpr', position: pos, operator: 'NOT', operand: this.parseNot() };
    }
    if (!this.conditionExpected) return this.parseComparison();
    this.conditionExpected = false;
    const parenthesised = this.check(TokenType.LPAREN);
    const condition = this.parseComparison();
    this.conditionExpected = true;
    if (isScalarOnly(condition)) {
      if (parenthesised && condition.type === 'ParenExpr') this.pos--;
      throw this.error(INVALID_RELATIONAL_OPERATOR);
    }
    return condition;
  }

  protected parseComparison(): Expression {
    // EXISTS must be checked before parsing left operand
    if (this.checkKeyword('EXISTS')) {
      const pos = this.current().position;
      this.advance(); // consume EXISTS
      this.expect(TokenType.LPAREN);
      const query = this.parseSelect();
      this.expect(TokenType.RPAREN);
      return { type: 'UnaryExpr', position: pos, operator: 'EXISTS', operand: { type: 'SubqueryExpr', position: pos, query } };
    }

    let left = this.parseOperand();
    const pos = this.current().position;

    // IS [NOT] NULL
    if (this.matchKeyword('IS')) {
      const negated = this.matchKeyword('NOT');
      if (this.matchWord('NAN')) return { type: 'IsFloatingClassExpr', position: pos, expr: left, negated, floatingClass: 'NAN' };
      if (this.matchWord('INFINITE')) return { type: 'IsFloatingClassExpr', position: pos, expr: left, negated, floatingClass: 'INFINITE' };
      if (this.matchWord('JSON')) {
        while (['STRICT', 'LAX', 'WITH', 'WITHOUT', 'UNIQUE', 'KEYS', 'SCALARS', 'ARRAY', 'OBJECT', 'VALUE'].includes(this.current().value.toUpperCase()) && !this.check(TokenType.EOF)) this.advance();
        return { type: 'FunctionCall', position: pos, name: negated ? 'IS_NOT_JSON' : 'IS_JSON', args: [left] };
      }
      if (this.checkIdentifierOrKeyword('A') && this.peekNext()?.value.toUpperCase() !== 'SET') throw this.error(MISSING_KEYWORD);
      const collectionTest = this.matchWord('EMPTY') ? 'IS EMPTY' : this.checkIdentifierOrKeyword('A') && this.peekNext()?.value.toUpperCase() === 'SET' ? 'IS A SET' : undefined;
      if (collectionTest !== undefined) {
        if (collectionTest === 'IS A SET') { this.advance(); this.advance(); }
        const test: Expression = { type: 'UnaryExpr', position: pos, operator: collectionTest, operand: left };
        return negated ? { type: 'UnaryExpr', position: pos, operator: 'NOT', operand: test } : test;
      }
      this.expectKeyword('NULL');
      return { type: 'IsNullExpr', position: pos, expr: left, negated };
    }

    const membership = this.collectionCondition(left);
    if (membership !== null) return membership;

    // [NOT] BETWEEN / IN / LIKE — only consume NOT when one of these
    // actually follows, so a trailing column constraint (… DEFAULT 0
    // NOT NULL) is left for the constraint parser instead of erroring.
    const afterNot = this.checkKeyword('NOT') ? this.peekNext()?.value?.toUpperCase() : undefined;
    const notBetween = afterNot === 'BETWEEN' || afterNot === 'IN' || afterNot === 'LIKE';
    if (notBetween) this.advance();
    if (this.matchKeyword('BETWEEN')) {
      const low = this.parseAddition();
      this.expectKeyword('AND');
      const high = this.parseAddition();
      return { type: 'BetweenExpr', position: pos, expr: left, low, high, negated: notBetween };
    }

    // [NOT] IN
    if (this.matchKeyword('IN')) {
      this.expect(TokenType.LPAREN);
      if (this.queryAhead()) {
        const query = this.parseSelect();
        this.expect(TokenType.RPAREN);
        return { type: 'InExpr', position: pos, expr: left, values: query, negated: notBetween };
      }
      const values = this.parseExpressionList();
      this.expect(TokenType.RPAREN);
      return { type: 'InExpr', position: pos, expr: left, values, negated: notBetween };
    }

    // [NOT] LIKE
    if (this.matchKeyword('LIKE')) {
      const pattern = this.parseAddition();
      let escape: Expression | undefined;
      if (this.matchKeyword('ESCAPE')) escape = this.parseAddition();
      return { type: 'LikeExpr', position: pos, expr: left, pattern, escape, negated: notBetween };
    }

    if (notBetween) {
      // We consumed NOT but no BETWEEN/IN/LIKE followed — this is an error
      throw this.error('Expected BETWEEN, IN, or LIKE after NOT');
    }

    // Comparison operators
    if (this.check(TokenType.COMPARISON_OP)) {
      const op = this.advance().value;
      const quantifier = ['ANY', 'SOME', 'ALL'].includes(this.current().value.toUpperCase()) && this.peekNext()?.type === TokenType.LPAREN
        ? (this.advance().value.toUpperCase() === 'ALL' ? 'ALL' : 'ANY') : undefined;
      if (quantifier !== undefined) {
        this.expect(TokenType.LPAREN);
        const values = this.queryAhead() ? this.parseSelect() : this.parseExpressionList();
        this.expect(TokenType.RPAREN);
        return { type: 'QuantifiedExpr', position: pos, expr: left, operator: op, quantifier, values };
      }
      const right = this.parseOperand();
      left = { type: 'BinaryExpr', position: pos, operator: op, left, right };
    }

    return left;
  }

  private collectionCondition(left: Expression): Expression | null {
    const negated = this.checkKeyword('NOT');
    const word = (negated ? this.peekNext() : this.current())?.value.toUpperCase();
    if (word !== 'MEMBER' && word !== 'SUBMULTISET') return null;
    const following = this.peekAt(negated ? 2 : 1);
    if (following === undefined || (following.value.toUpperCase() !== 'OF' && following.type !== TokenType.IDENTIFIER)) return null;
    if (negated) this.advance();
    const position = this.advance().position;
    this.matchWord('OF');
    const condition: Expression = { type: 'BinaryExpr', position, operator: `${word} OF`, left, right: this.parseOperand() };
    return negated ? { type: 'UnaryExpr', position, operator: 'NOT', operand: condition } : condition;
  }

  private parseOperand(): Expression {
    let left = this.parseAddition();
    while (this.checkIdentifierOrKeyword('MULTISET') && /^(?:UNION|INTERSECT|EXCEPT)$/i.test(this.peekNext()?.value ?? '')) {
      const position = this.advance().position;
      const operation = this.advance().value.toUpperCase();
      const distinct = this.matchKeyword('DISTINCT') || (this.matchKeyword('ALL') && false);
      left = { type: 'BinaryExpr', position, operator: `MULTISET ${operation} ${distinct ? 'DISTINCT' : 'ALL'}`, left, right: this.parseAddition() };
    }
    return left;
  }

  private parseKeepOrDropIndex(): 'KEEP' | 'DROP' | undefined {
    const word = this.checkIdentifierOrKeyword('KEEP') ? 'KEEP' : this.checkIdentifierOrKeyword('DROP') && this.peekNext()?.value?.toUpperCase() === 'INDEX' ? 'DROP' : undefined;
    if (word === undefined) return undefined;
    this.advance();
    this.expectKeyword('INDEX');
    return word;
  }

  protected parseAddition(): Expression {
    let left = this.parseMultiplication();
    const isAdditive = (): boolean => this.check(TokenType.CONCAT_OP)
      || (this.check(TokenType.ARITHMETIC_OP) && (this.current().value === '+' || this.current().value === '-'));
    while (isAdditive()) {
      const operator = this.current().position;
      const pos = this.check(TokenType.CONCAT_OP) ? { offset: operator.offset + 1, line: operator.line, column: operator.column + 1 } : operator;
      const op = this.check(TokenType.CONCAT_OP) ? '||' : this.current().value;
      this.advance();
      const right = this.parseMultiplication();
      left = { type: 'BinaryExpr', position: pos, operator: op, left, right };
    }
    return left;
  }

  protected parseMultiplication(): Expression {
    let left = this.parseUnary();
    while (this.check(TokenType.STAR) || (this.check(TokenType.SLASH))) {
      const pos = this.current().position;
      const op = this.advance().value;
      if (this.check(TokenType.STAR)) throw this.error(`Unexpected token in expression: ${this.current().value} (${this.current().type})`);
      const right = this.parseUnary();
      left = { type: 'BinaryExpr', position: pos, operator: op, left, right };
    }
    return left;
  }

  protected parseUnary(): Expression {
    if (this.check(TokenType.ARITHMETIC_OP) && (this.current().value === '-' || this.current().value === '+')) {
      const pos = this.current().position;
      const op = this.advance().value;
      const operand = this.parseUnary();
      return { type: 'UnaryExpr', position: pos, operator: op, operand };
    }
    return this.withAttributes(this.parsePrimary());
  }

  private withAttributes(operand: Expression): Expression {
    let result = operand;
    while (result.type === 'FunctionCall' || result.type === 'AttributeExpr' || (result.type === 'Identifier' && result.schema !== undefined && result.outerJoin !== true)) {
      if (!this.check(TokenType.DOT) || this.peekAt(2)?.type === TokenType.LPAREN) break;
      this.advance();
      result = { type: 'AttributeExpr', position: operand.position, expr: result, attribute: this.wordOf(this.advance()).toUpperCase() };
    }
    return result;
  }

  protected intervalLiteral(position: import('../lexer/Token').SourcePosition, written: IntervalLiteralText): LiteralExpr {
    return { type: 'Literal', position, dataType: 'interval', value: `${written.text} ${written.fields.join(' TO ')}` };
  }

  protected parsePrimary(): Expression {
    const token = this.current();
    const pos = token.position;

    // Number literal
    if (token.type === TokenType.NUMBER_LITERAL) {
      this.advance();
      const value = Number(token.value);
      return { type: 'Literal', position: pos, dataType: 'number', value, ...(String(value) === token.value ? {} : { written: token.value }) };
    }

    if (token.type === TokenType.BINARY_FLOATING_LITERAL) {
      this.advance();
      const binaryFloating = token.value.endsWith('F') ? 'BINARY_FLOAT' : 'BINARY_DOUBLE';
      const value = Number(token.value.slice(0, -1));
      return { type: 'Literal', position: pos, dataType: 'number', value: binaryFloating === 'BINARY_FLOAT' ? Math.fround(value) : value, binaryFloating };
    }

    // String literal
    if (token.type === TokenType.STRING_LITERAL) {
      this.advance();
      let val = token.value;
      // Oracle q-quote syntax: q'[text]', q'{text}', q'<text>', q'(text)', q'!text!'
      const qMatch = val.match(/^[qQ]'([[{<(])([\s\S]*?)([\]}>)])'$/);
      if (qMatch) {
        val = qMatch[2];
      } else if (/^[qQ]'(.)[\s\S]*\1'$/.test(val)) {
        // q-quote with custom single-char delimiter: q'!text!'
        val = val.slice(3, -2);
      } else if (val.startsWith("N'") && val.endsWith("'")) {
        val = val.slice(2, -1).replace(/''/g, "'");
      } else if (val.startsWith("'") && val.endsWith("'")) {
        val = val.slice(1, -1).replace(/''/g, "'");
      }
      // Oracle treats empty string as NULL
      if (val === '') {
        return { type: 'Literal', position: pos, dataType: 'null', value: null, emptyString: true };
      }
      return { type: 'Literal', position: pos, dataType: 'string', value: val };
    }

    // NULL
    if (this.matchKeyword('NULL')) {
      return { type: 'Literal', position: pos, dataType: 'null', value: null };
    }

    // DATE 'literal' — Oracle date literal (ANSI SQL)
    if (this.checkKeyword('DATE') && this.peekNext()?.type === TokenType.STRING_LITERAL) {
      this.advance(); // consume DATE
      const strToken = this.advance();
      let val = strToken.value;
      if (val.startsWith("'") && val.endsWith("'")) val = val.slice(1, -1);
      return { type: 'Literal', position: pos, dataType: 'date', value: val };
    }

    // TIMESTAMP 'literal' — ANSI timestamp literal
    if (this.checkKeyword('TIMESTAMP') && this.peekNext()?.type === TokenType.STRING_LITERAL) {
      this.advance(); // consume TIMESTAMP
      const strToken = this.advance();
      let val = strToken.value;
      if (val.startsWith("'") && val.endsWith("'")) val = val.slice(1, -1);
      return { type: 'Literal', position: pos, dataType: 'timestamp', value: val };
    }

    // INTERVAL '<value>' { YEAR | MONTH | DAY | HOUR | MINUTE | SECOND }
    // [TO …] — ANSI/Oracle interval literal. The value is captured as a
    // composite string keeping the unit so the executor can apply it.
    if (this.checkKeyword('INTERVAL') && this.peekNext()?.type === TokenType.STRING_LITERAL) {
      this.advance(); // consume INTERVAL
      const strToken = this.advance();
      let val = strToken.value;
      if (val.startsWith("'") && val.endsWith("'")) val = val.slice(1, -1);
      const fields: string[] = [];
      const precisions: Array<{ field: string; value: number; offset: number }> = [];
      while (this.check(TokenType.KEYWORD) || this.check(TokenType.IDENTIFIER)) {
        const next = this.current().value.toUpperCase();
        if (!['YEAR', 'MONTH', 'DAY', 'HOUR', 'MINUTE', 'SECOND', 'TO'].includes(next)) break;
        this.advance();
        if (next === 'TO') continue;
        fields.push(next);
        if (!this.match(TokenType.LPAREN)) continue;
        while (!this.check(TokenType.RPAREN) && !this.check(TokenType.EOF)) {
          const token = this.advance();
          if (token.type === TokenType.NUMBER_LITERAL) precisions.push({ field: next, value: Number(token.value), offset: token.position.offset });
        }
        this.match(TokenType.RPAREN);
      }
      return this.intervalLiteral(pos, { text: val, textOffset: strToken.position.offset, fields, precisions });
    }

    // CASE expression
    if (this.matchKeyword('CASE')) {
      return this.parseCaseExpression(pos);
    }

    if (this.checkIdentifierOrKeyword('VALIDATE_CONVERSION') && this.peekNext()?.type === TokenType.LPAREN) {
      this.advance();
      this.expect(TokenType.LPAREN);
      const expr = this.parseExpression();
      this.expectKeyword('AS');
      const targetType = this.parseTypeSpec();
      const validate: NonNullable<CastExpr['validate']> = {};
      if (this.match(TokenType.COMMA)) {
        validate.format = this.parseExpression();
        if (this.match(TokenType.COMMA)) validate.nlsParams = this.parseExpression();
      }
      this.expect(TokenType.RPAREN);
      return { type: 'CastExpr', position: pos, expr, targetType, validate };
    }

    // CAST(expr AS type)
    if (this.checkKeyword('CAST') && this.peekNext()?.type === TokenType.LPAREN) {
      this.advance();
      this.expect(TokenType.LPAREN);
      const multiset = this.checkIdentifierOrKeyword('MULTISET') && this.peekNext()?.type === TokenType.LPAREN;
      if (multiset) this.advance();
      const expr = this.parseExpression();
      this.expectKeyword('AS');
      const targetType = this.parseTypeSpec();
      let conversionDefault: Expression | undefined;
      if (this.checkIdentifierOrKeyword('DEFAULT')) {
        this.advance();
        conversionDefault = this.parseExpression();
        this.expectKeyword('ON');
        this.expectKeyword('CONVERSION');
        this.expectKeyword('ERROR');
      }
      this.expect(TokenType.RPAREN);
      return { type: 'CastExpr', position: pos, expr, targetType, ...(multiset ? { multiset: true as const } : {}), ...(conversionDefault ? { conversionDefault } : {}) };
    }

    // EXTRACT(field FROM expr) — special SQL syntax
    if (this.checkKeyword('EXTRACT') && this.peekNext()?.type === TokenType.LPAREN) {
      this.advance(); // EXTRACT
      this.expect(TokenType.LPAREN);
      // field is one of: YEAR, MONTH, DAY, HOUR, MINUTE, SECOND, TIMEZONE_HOUR, TIMEZONE_MINUTE, TIMEZONE_REGION, TIMEZONE_ABBR
      const fieldToken = this.advance();
      const field = fieldToken.value.toUpperCase();
      this.expectKeyword('FROM');
      const sourceExpr = this.parseExpression();
      this.expect(TokenType.RPAREN);
      // Represent as FunctionCall with two args: field literal + source expression
      const fieldLiteral: LiteralExpr = { type: 'Literal', position: fieldToken.position, value: field, dataType: 'string' };
      return { type: 'FunctionCall', position: pos, name: 'EXTRACT', args: [fieldLiteral, sourceExpr] };
    }

    // TRIM([LEADING|TRAILING|BOTH] [chars FROM] expr) — special SQL syntax
    if (this.checkKeyword('TRIM') && this.peekNext()?.type === TokenType.LPAREN) {
      this.advance(); // TRIM
      this.expect(TokenType.LPAREN);
      let trimSpec: string = 'BOTH';
      let trimChars: Expression | undefined;

      // Check for LEADING/TRAILING/BOTH (may be identifiers or keywords depending on lexer)
      const trimToken = this.current();
      const trimTokenVal = trimToken.value.toUpperCase();
      if ((trimToken.type === TokenType.KEYWORD || trimToken.type === TokenType.IDENTIFIER) && (trimTokenVal === 'LEADING' || trimTokenVal === 'TRAILING' || trimTokenVal === 'BOTH')) {
        this.advance();
        trimSpec = trimTokenVal;
        // Optional trim character(s) followed by FROM
        if (!this.checkKeyword('FROM')) {
          trimChars = this.parseExpression();
        }
        this.expectKeyword('FROM');
        const sourceExpr = this.parseExpression();
        this.expect(TokenType.RPAREN);
        const specLiteral: LiteralExpr = { type: 'Literal', position: pos, value: trimSpec, dataType: 'string' };
        const args: Expression[] = trimChars ? [sourceExpr, trimChars, specLiteral] : [sourceExpr, { type: 'Literal', position: pos, value: ' ', dataType: 'string' } as LiteralExpr, specLiteral];
        return { type: 'FunctionCall', position: pos, name: 'TRIM', args };
      }

      // Regular TRIM(expr) or TRIM(chars FROM expr)
      const firstExpr = this.parseExpression();
      if (this.matchKeyword('FROM')) {
        const sourceExpr = this.parseExpression();
        this.expect(TokenType.RPAREN);
        const specLiteral: LiteralExpr = { type: 'Literal', position: pos, value: 'BOTH', dataType: 'string' };
        return { type: 'FunctionCall', position: pos, name: 'TRIM', args: [sourceExpr, firstExpr, specLiteral] };
      }
      this.expect(TokenType.RPAREN);
      return { type: 'FunctionCall', position: pos, name: 'TRIM', args: [firstExpr] };
    }

    // Parenthesized expression or subquery
    if (this.check(TokenType.LPAREN)) {
      this.advance();
      if (this.queryAhead()) {
        const query = this.parseSelect();
        this.expect(TokenType.RPAREN);
        return { type: 'SubqueryExpr', position: pos, query };
      }
      const expr = this.parseExpression();
      if (this.check(TokenType.COMMA)) {
        const items = [expr];
        while (this.match(TokenType.COMMA)) items.push(this.parseExpression());
        this.expect(TokenType.RPAREN);
        return { type: 'TupleExpr', position: pos, items };
      }
      this.expect(TokenType.RPAREN);
      return { type: 'ParenExpr', position: pos, expr };
    }

    // Bind variable
    if (token.type === TokenType.BIND_VARIABLE) {
      this.advance();
      return { type: 'BindVariable', position: pos, name: token.value.slice(1) };
    }

    // Identifier, function call, or sequence.NEXTVAL/CURRVAL
    const reservedClauseWords = ['THEN', 'AND', 'OR', 'IS', 'LIKE', 'BETWEEN', 'BY', 'AS', 'INTO', 'ELSE', 'FROM', 'WHERE', 'GROUP', 'HAVING', 'ORDER', 'UNION', 'INTERSECT', 'MINUS', 'FOR', 'UPDATE'];
    if (token.type === TokenType.KEYWORD && reservedClauseWords.includes(token.value.toUpperCase())) {
      throw this.error(`Unexpected token in expression: ${token.value} (${token.type})`);
    }
    if ((token.type === TokenType.IDENTIFIER || token.type === TokenType.KEYWORD) && !READABLE_RESERVED_WORDS.has(token.value.toUpperCase()) && this.peekNext()?.type !== TokenType.LPAREN) {
      this.refuseReservedName(MISSING_EXPRESSION);
    }
    if (token.type === TokenType.IDENTIFIER || token.type === TokenType.KEYWORD || token.type === TokenType.QUOTED_IDENTIFIER) {
      return this.parseIdentifierOrFunctionCall();
    }

    // Star (in expression context, e.g., COUNT(*))
    const previousType = this.tokens[this.pos - 1]?.type;
    const followsAnOperator = previousType === TokenType.ARITHMETIC_OP || previousType === TokenType.STAR;
    if (token.type === TokenType.STAR && !followsAnOperator) {
      this.advance();
      return { type: 'Star', position: pos };
    }

    throw this.error(`Unexpected token in expression: ${token.value} (${token.type})`);
  }

  private nullsTreatmentAhead(): boolean {
    return (this.checkIdentifierOrKeyword('IGNORE') || this.checkIdentifierOrKeyword('RESPECT')) && this.peekNext()?.value?.toUpperCase() === 'NULLS';
  }

  private parseNullsTreatment(): boolean {
    const ignore = this.advance().value.toUpperCase() === 'IGNORE';
    this.advance();
    return ignore;
  }

  private asJsonOperand(operand: Expression): Expression {
    if (operand.type !== 'FunctionCall' || !/^JSON_(OBJECT|ARRAY|OBJECTAGG|ARRAYAGG|QUERY|MERGEPATCH)$/i.test(operand.name)) return operand;
    return { type: 'FunctionCall', position: operand.position, name: 'JSON_RAW', args: [operand] };
  }

  private wordOf(token: Token): string {
    return token.type === TokenType.QUOTED_IDENTIFIER ? token.value.slice(1, -1) : token.value;
  }

  protected parseIdentifierOrFunctionCall(): Expression {
    const pos = this.current().position;
    const cleanName = this.wordOf(this.advance());

    if (cleanName.toUpperCase() === 'CONNECT_BY_ROOT' && !this.check(TokenType.DOT) && !this.isStatementBoundary()) {
      const operand = this.check(TokenType.LPAREN) ? (this.advance(), this.parseExpression()) : this.parseIdentifierOrFunctionCall();
      if (this.tokens[this.pos - 1] !== undefined && this.check(TokenType.RPAREN) && operand) this.advance();
      return { type: 'FunctionCall', position: pos, name: 'CONNECT_BY_ROOT', args: [operand] };
    }

    if (this.outerJoinMarkAhead()) {
      this.advance(); this.advance(); this.advance();
      return { type: 'Identifier', position: pos, name: cleanName, outerJoin: true };
    }

    // Function call: name(...)
    if (this.check(TokenType.LPAREN) && !this.isStatementBoundary()) {
      this.advance(); // (
      const distinct = this.matchKeyword('DISTINCT') || this.matchKeyword('UNIQUE');
      if (!distinct) this.matchKeyword('ALL');
      let args: Expression[] = [];
      let argNames: (string | null)[] | undefined;
      let listaggOverflow: { truncate: boolean; indicator: string; withCount: boolean } | undefined;
      let conversionDefault: Expression | undefined;
      let inlineOrder: OrderByItem[] | undefined;
      let ignoreNulls: boolean | undefined;
      let fromLast: boolean | undefined;
      if (!this.check(TokenType.RPAREN)) {
        // Special case: COUNT(*)
        if (this.check(TokenType.STAR) && this.peekNext()?.type === TokenType.RPAREN) {
          args.push({ type: 'Star', position: this.current().position });
          this.advance();
        } else if (this.check(TokenType.STAR) && this.peekNext()?.type === TokenType.COMMA) {
          this.advance();
          this.expect(TokenType.RPAREN);
        } else if (cleanName.toUpperCase() === 'JSON_OBJECT' || cleanName.toUpperCase() === 'JSON_OBJECTAGG') {
          do {
            this.matchKeyword('KEY');
            args.push(this.parseExpression());
            if (!this.matchKeyword('VALUE')) this.expect(TokenType.COLON);
            const operand = this.parseExpression();
            const raw = this.matchWord('FORMAT');
            if (raw) this.expectWord('JSON');
            args.push(raw ? { type: 'FunctionCall', position: operand.position, name: 'JSON_RAW', args: [operand] } : this.asJsonOperand(operand));
          } while (this.match(TokenType.COMMA));
        } else {
          argNames = this.acceptsNamedArguments(cleanName) ? this.parseCallArguments(args) : void args.push(...this.parseExpressionList());
          if (/^JSON_(ARRAY|ARRAYAGG)$/i.test(cleanName)) args = args.map(argument => this.asJsonOperand(argument));
        }
        if (/^(FIRST_VALUE|LAST_VALUE|NTH_VALUE|LAG|LEAD)$/i.test(cleanName) && this.nullsTreatmentAhead()) ignoreNulls = this.parseNullsTreatment();
        if (/^TO_(NUMBER|DATE|TIMESTAMP|TIMESTAMP_TZ|BINARY_FLOAT|BINARY_DOUBLE|DSINTERVAL|YMINTERVAL)$/i.test(cleanName) && this.checkIdentifierOrKeyword('DEFAULT')) {
          this.advance();
          conversionDefault = this.parseExpression();
          this.expectKeyword('ON');
          this.expectKeyword('CONVERSION');
          this.expectKeyword('ERROR');
          if (this.match(TokenType.COMMA)) args.push(...this.parseExpressionList());
        }
        if (cleanName.toUpperCase() === 'LISTAGG' && this.checkIdentifierOrKeyword('ON') && this.peekNext()?.value?.toUpperCase() === 'OVERFLOW') {
          this.advance(); this.advance();
          if (this.matchKeyword('ERROR')) listaggOverflow = { truncate: false, indicator: '...', withCount: true };
          else {
            this.expectKeyword('TRUNCATE');
            let indicator = '...';
            if (this.check(TokenType.STRING_LITERAL)) indicator = this.advance().value.replace(/^'|'$/g, '').replace(/''/g, "'");
            let withCount = true;
            if (this.matchKeyword('WITHOUT')) { this.expectKeyword('COUNT'); withCount = false; }
            else if (this.matchKeyword('WITH')) this.expectKeyword('COUNT');
            listaggOverflow = { truncate: true, indicator, withCount };
          }
        }
        if (/^(?:JSON_ARRAYAGG|COLLECT)$/i.test(cleanName) && this.checkKeyword('ORDER')) {
          this.advance();
          this.expectKeyword('BY');
          inlineOrder = this.parseOrderByList();
        }
        if (/^JSON_(OBJECT|ARRAY|VALUE|QUERY|ARRAYAGG|OBJECTAGG|SERIALIZE)$/i.test(cleanName)) {
          let depth = 0;
          const clause: Array<{ text: string; quoted: boolean }> = [];
          while (!this.check(TokenType.EOF) && !(depth === 0 && this.check(TokenType.RPAREN))) {
            if (this.check(TokenType.LPAREN)) depth++;
            if (this.check(TokenType.RPAREN)) depth--;
            const token = this.advance();
            const quoted = token.type === TokenType.STRING_LITERAL;
            clause.push({ text: quoted ? token.value.replace(/^'|'$/g, '').replace(/''/g, "'") : token.value, quoted });
          }
          if (clause.length > 0) args.push({ type: 'Literal', position: pos, dataType: 'string', value: `\u0001${JSON.stringify(clause)}` });
        }
      }
      this.expect(TokenType.RPAREN);

      let withinGroup: OrderByItem[] | undefined = inlineOrder;
      if (this.checkIdentifierOrKeyword('WITHIN') && this.peekNext()?.value?.toUpperCase() === 'GROUP') {
        this.advance(); this.advance();
        this.expect(TokenType.LPAREN);
        this.expectKeyword('ORDER');
        this.expectKeyword('BY');
        withinGroup = this.parseOrderByList();
        this.expect(TokenType.RPAREN);
      }

      let keep: { rank: 'FIRST' | 'LAST'; orderBy: OrderByItem[] } | undefined;
      if (this.checkIdentifierOrKeyword('KEEP') && this.peekNext()?.type === TokenType.LPAREN) {
        this.advance();
        this.expect(TokenType.LPAREN);
        this.expectKeyword('DENSE_RANK');
        const rank = this.advance().value.toUpperCase();
        if (rank !== 'FIRST' && rank !== 'LAST') throw this.error('Expected FIRST or LAST');
        this.expectKeyword('ORDER');
        this.expectKeyword('BY');
        keep = { rank, orderBy: this.parseOrderByList() };
        this.expect(TokenType.RPAREN);
      }

      if (cleanName.toUpperCase() === 'NTH_VALUE' && this.matchKeyword('FROM')) {
        if (!/^(?:FIRST|LAST)$/i.test(this.current().value)) throw this.error(MISSING_KEYWORD);
        fromLast = this.advance().value.toUpperCase() === 'LAST';
      }
      if (/^(FIRST_VALUE|LAST_VALUE|NTH_VALUE|LAG|LEAD)$/i.test(cleanName) && this.nullsTreatmentAhead()) ignoreNulls = this.parseNullsTreatment();

      // Analytic window: OVER (...)
      let over: import('./ASTNode').WindowSpec | undefined;
      if (this.checkKeyword('OVER') && this.peekNext()?.type === TokenType.LPAREN && cleanName.toUpperCase() !== 'ANY_VALUE') {
        this.advance();
        over = this.parseWindowSpec();
        if (cleanName.toUpperCase() === 'LISTAGG' && withinGroup !== undefined) {
          over = { ...over, orderBy: withinGroup, frame: { type: 'ROWS', start: { type: 'UNBOUNDED_PRECEDING' }, end: { type: 'UNBOUNDED_FOLLOWING' } } };
          withinGroup = undefined;
        }
      }

      return { type: 'FunctionCall', position: pos, name: cleanName.toUpperCase(), args, ...(argNames ? { argNames } : {}), distinct: distinct || undefined, over, ...(withinGroup ? { withinGroup } : {}), ...(keep ? { keep } : {}), ...(ignoreNulls ? { ignoreNulls } : {}), ...(fromLast ? { fromLast } : {}), ...(conversionDefault ? { conversionDefault } : {}), ...(listaggOverflow ? { listaggOverflow } : {}) };
    }

    // Dotted reference: schema.table.column or table.column or seq.NEXTVAL
    if (this.check(TokenType.DOT)) {
      this.advance();
      const part = this.wordOf(this.advance());
      const nextVal = part.toUpperCase();

      // sequence.NEXTVAL / sequence.CURRVAL
      if (nextVal === 'NEXTVAL' || nextVal === 'CURRVAL') {
        return { type: 'SequenceExpr', position: pos, sequenceName: cleanName, operation: nextVal as 'NEXTVAL' | 'CURRVAL' };
      }

      // schema.table.column or table.column
      if (this.check(TokenType.DOT)) {
        this.advance();
        const col = this.wordOf(this.advance());
        if (this.check(TokenType.LPAREN)) {
          this.advance();
          return { type: 'FunctionCall', position: pos, schema: `${cleanName}.${part}`, name: col.toUpperCase(), ...this.parseRoutineArguments() };
        }
        return { type: 'Identifier', position: pos, schema: cleanName, table: part, name: col };
      }

      if (this.outerJoinMarkAhead()) {
        this.advance(); this.advance(); this.advance();
        return { type: 'Identifier', position: pos, table: cleanName, name: part, outerJoin: true };
      }

      // table.column — check for function call: schema.function(...)
      if (this.check(TokenType.LPAREN)) {
        this.advance();
        return { type: 'FunctionCall', position: pos, schema: cleanName, name: part.toUpperCase(), ...this.parseRoutineArguments() };
      }

      return { type: 'Identifier', position: pos, table: cleanName, name: part };
    }

    return { type: 'Identifier', position: pos, name: cleanName };
  }

  protected outerJoinMarkAhead(): boolean {
    return this.check(TokenType.LPAREN) && this.peekNext()?.type === TokenType.ARITHMETIC_OP && this.peekNext()?.value === '+' && this.peekAt(2)?.type === TokenType.RPAREN;
  }

  protected parseCaseExpression(pos: import('../lexer/Token').SourcePosition): CaseExpr {
    let operand: Expression | undefined;
    // Simple CASE: CASE expr WHEN ...
    if (!this.checkKeyword('WHEN')) {
      operand = this.parseExpression();
    }
    const whenClauses: { when: Expression; then: Expression }[] = [];
    while (this.matchKeyword('WHEN')) {
      const when = operand === undefined ? this.parseCondition() : this.parseExpression();
      this.expectKeyword('THEN');
      const then = this.parseExpression();
      whenClauses.push({ when, then });
    }
    let elseClause: Expression | undefined;
    if (this.matchKeyword('ELSE')) {
      elseClause = this.parseExpression();
    }
    this.expectKeyword('END');
    return { type: 'CaseExpr', position: pos, operand, whenClauses, elseClause };
  }

  protected parseWindowSpec(): import('./ASTNode').WindowSpec {
    this.expect(TokenType.LPAREN);
    let partitionBy: Expression[] | undefined;
    let orderBy: OrderByItem[] | undefined;
    if (this.matchKeyword('PARTITION')) {
      this.expectKeyword('BY');
      partitionBy = this.parseExpressionList();
    }
    if (this.matchKeyword('ORDER')) {
      this.expectKeyword('BY');
      orderBy = this.parseOrderByList();
    }
    // Window frame (ROWS/RANGE BETWEEN ... AND ...)
    let frame: import('./ASTNode').WindowFrame | undefined;
    if (this.checkKeyword('ROWS') || this.checkKeyword('RANGE')) {
      const frameType = this.current().value!.toUpperCase() as 'ROWS' | 'RANGE';
      this.advance();
      if (this.matchKeyword('BETWEEN')) {
        const start = this.parseFrameBound();
        this.expectKeyword('AND');
        const end = this.parseFrameBound();
        frame = { type: frameType, start, end };
      } else {
        // Single bound: e.g. ROWS UNBOUNDED PRECEDING or ROWS 3 PRECEDING
        const start = this.parseFrameBound();
        frame = { type: frameType, start };
      }
    }
    this.expect(TokenType.RPAREN);
    return { partitionBy, orderBy, frame };
  }

  private parseFrameBound(): import('./ASTNode').FrameBound {
    if (this.matchKeyword('UNBOUNDED')) {
      if (this.matchKeyword('PRECEDING')) return { type: 'UNBOUNDED_PRECEDING' };
      this.expectKeyword('FOLLOWING');
      return { type: 'UNBOUNDED_FOLLOWING' };
    }
    if (this.matchKeyword('CURRENT')) {
      this.expectKeyword('ROW');
      return { type: 'CURRENT_ROW' };
    }
    // Numeric offset: e.g. 3 PRECEDING or 3 FOLLOWING
    const value = this.parseExpression();
    if (this.matchKeyword('PRECEDING')) return { type: 'PRECEDING', value };
    this.expectKeyword('FOLLOWING');
    return { type: 'FOLLOWING', value };
  }

  // ── Helpers ───────────────────────────────────────────────────────

  protected parseGroupByClause(): { expressions: Expression[]; sets?: Expression[][] } {
    if (this.checkKeyword('ALL')) throw this.error(`Unexpected token in expression: ${this.current().value} (${this.current().type})`);
    const expressions: Expression[] = [];
    let sets: Expression[][] = [[]];
    let composite = false;
    const remember = (expr: Expression): void => {
      const key = JSON.stringify(expr, (k, v) => (k === 'position' ? undefined : v));
      if (!expressions.some(e => JSON.stringify(e, (k, v) => (k === 'position' ? undefined : v)) === key)) expressions.push(expr);
    };
    const parenthesised = (): Expression[] => {
      this.expect(TokenType.LPAREN);
      const list = this.check(TokenType.RPAREN) ? [] : this.parseExpressionList();
      this.expect(TokenType.RPAREN);
      list.forEach(remember);
      return list;
    };
    const cross = (parts: Expression[][]): void => {
      sets = sets.flatMap(existing => parts.map(part => [...existing, ...part]));
    };
    do {
      if (this.checkIdentifierOrKeyword('ROLLUP') && this.peekNext()?.type === TokenType.LPAREN) {
        this.advance();
        const list = parenthesised();
        cross(list.map((_, i) => list.slice(0, list.length - i)).concat([[]]));
        composite = true;
      } else if (this.checkIdentifierOrKeyword('CUBE') && this.peekNext()?.type === TokenType.LPAREN) {
        this.advance();
        const list = parenthesised();
        const subsets: Expression[][] = [];
        for (let mask = (1 << list.length) - 1; mask >= 0; mask--) subsets.push(list.filter((_, i) => (mask >> i) & 1));
        cross(subsets);
        composite = true;
      } else if (this.checkIdentifierOrKeyword('GROUPING') && this.peekNext()?.value?.toUpperCase() === 'SETS') {
        this.advance(); this.advance();
        this.expect(TokenType.LPAREN);
        const listed: Expression[][] = [];
        do {
          if (this.check(TokenType.LPAREN)) listed.push(parenthesised());
          else { const single = this.parseExpression(); remember(single); listed.push([single]); }
        } while (this.match(TokenType.COMMA));
        this.expect(TokenType.RPAREN);
        cross(listed);
        composite = true;
      } else if (this.check(TokenType.LPAREN) && this.peekNext()?.type === TokenType.RPAREN) {
        parenthesised();
      } else {
        const expr = this.parseExpression();
        remember(expr);
        cross([[expr]]);
      }
    } while (this.match(TokenType.COMMA));
    return { expressions, sets: composite ? sets : undefined };
  }

  protected parseExpressionList(): Expression[] {
    const exprs: Expression[] = [];
    do { exprs.push(this.parseExpression()); } while (this.match(TokenType.COMMA));
    return exprs;
  }

  protected parseIdentifierList(): string[] {
    const ids: string[] = [];
    do { ids.push(this.expectIdentifier()); } while (this.match(TokenType.COMMA));
    return ids;
  }

  protected parseAssignmentTarget(refusal = INVALID_COLUMN_SPECIFICATION): { position: import('../lexer/Token').SourcePosition; column: string; qualifier?: string } {
    const position = this.current().position;
    const parts = [this.expectObjectName(refusal)];
    while (this.match(TokenType.DOT)) parts.push(this.expectObjectName(refusal));
    const column = parts.pop() as string;
    return { position, column, qualifier: parts.length > 0 ? parts.join('.') : undefined };
  }

  protected parseColumnTargets(): import('./ASTNode').ColumnTarget[] {
    const targets: import('./ASTNode').ColumnTarget[] = [];
    do {
      const target = this.parseAssignmentTarget(MISSING_SELECT_KEYWORD);
      targets.push({ ...target, columnOffset: this.peekAt(-1)!.position.offset });
    } while (this.match(TokenType.COMMA));
    this.expect(TokenType.RPAREN);
    return targets;
  }

  protected parseAssignmentList(): Assignment[] {
    const assignments: Assignment[] = [];
    do {
      const pos = this.current().position;
      if (this.check(TokenType.LPAREN)) {
        this.advance();
        const targets = [this.parseAssignmentTarget()];
        while (this.match(TokenType.COMMA)) targets.push(this.parseAssignmentTarget());
        this.expect(TokenType.RPAREN);
        this.expect(TokenType.COMPARISON_OP, '=');
        this.expect(TokenType.LPAREN);
        const query = this.parseSelect();
        this.expect(TokenType.RPAREN);
        targets.forEach((target, selectColumn) => assignments.push({ type: 'Assignment', ...target, value: { type: 'SubqueryExpr', position: pos, query, selectColumn } }));
        continue;
      }
      const target = this.parseAssignmentTarget();
      this.expect(TokenType.COMPARISON_OP, '=');
      const value = this.parseExpression();
      assignments.push({ type: 'Assignment', ...target, value });
    } while (this.match(TokenType.COMMA));
    return assignments;
  }

  private collectionQueryAhead(): boolean {
    return (this.checkKeyword('TABLE') || this.checkIdentifierOrKeyword('THE')) && this.peekNext()?.type === TokenType.LPAREN;
  }

  protected parseDmlTarget(): TableRef {
    if (this.collectionQueryAhead()) {
      const position = this.advance().position;
      this.expect(TokenType.LPAREN);
      const collection = this.parseSelect();
      this.expect(TokenType.RPAREN);
      return { type: 'TableRef', position, name: 'TABLE', alias: this.parseOptionalAlias(), collection };
    }
    if (!(this.check(TokenType.LPAREN) && /^(SELECT|WITH)$/i.test(this.peekNext()?.value ?? ''))) return this.parseTableRefSimple();
    const pos = this.current().position;
    this.advance();
    const inlineQuery = this.parseSelect();
    const { restriction } = this.parseViewRestriction();
    this.expect(TokenType.RPAREN);
    const alias = this.parseOptionalAlias();
    return { type: 'TableRef', position: pos, name: 'INLINE$VIEW', alias, inlineQuery, restriction };
  }

  protected parseTableRefSimple(acceptsAlias = true): TableRef {
    const pos = this.current().position;
    let schema: string | undefined;
    let name = this.expectObjectName(MISSING_TABLE_NAME);
    if (this.match(TokenType.DOT)) { schema = name; name = this.expectObjectName(MISSING_TABLE_NAME); }
    let dbLink: string | undefined;
    if (this.match(TokenType.AT)) dbLink = this.expectIdentifier();
    const { partition, partitionFor, subpartition } = this.parsePartitionExtension();
    const alias = acceptsAlias ? this.parseOptionalAlias() : undefined;
    return { type: 'TableRef', position: pos, schema, name, alias, dbLink, partition, partitionFor, subpartition };
  }

  protected parseOptionalAlias(): string | undefined {
    if (this.pivotAhead() || this.errorLoggingAhead()) return undefined;
    if (this.matchKeyword('AS')) return this.expectIdentifierOrString();
    if (this.check(TokenType.QUOTED_IDENTIFIER)) return this.expectIdentifier();
    if (this.check(TokenType.IDENTIFIER) && !this.isStatementBoundary()) {
      return this.advance().value;
    }
    return this.clauseWordUsedAsAlias();
  }

  protected clauseWordUsedAsAlias(): string | undefined {
    if (!this.check(TokenType.KEYWORD)) return undefined;
    const next = this.peekNext();
    const continuations = CLAUSE_CONTINUATIONS.get(this.current().value);
    const opensClause = this.checkKeyword('JOIN') ? next !== undefined && JOINED_RELATION_STARTS.has(next.type) : continuations?.includes(next?.value.toUpperCase() ?? '') ?? true;
    return opensClause ? undefined : this.advance().value;
  }

  /** Check if the current token starts a new clause (WHERE, ORDER, etc.). */
  protected isStatementBoundary(): boolean {
    if (!this.check(TokenType.KEYWORD)) return false;
    const kw = this.current().value;
    return ['FROM', 'WHERE', 'GROUP', 'HAVING', 'ORDER', 'UNION', 'INTERSECT', 'MINUS',
      'JOIN', 'INNER', 'LEFT', 'RIGHT', 'FULL', 'CROSS', 'NATURAL', 'ON', 'SET',
      'VALUES', 'INTO', 'RETURNING', 'FOR', 'FETCH', 'OFFSET', 'CONNECT', 'START',
      'WHEN', 'THEN', 'ELSE', 'END', 'AND', 'OR', 'NOT',
      'COMMIT', 'ROLLBACK', 'SAVEPOINT', 'GRANT', 'REVOKE',
    ].includes(kw);
  }

  // ── Token consumption helpers ─────────────────────────────────────

  protected current(): Token {
    return this.tokens[this.pos] ?? { type: TokenType.EOF, value: '', position: { offset: 0, line: 0, column: 0 } };
  }

  protected peekNext(): Token | undefined {
    return this.tokens[this.pos + 1];
  }

  protected peekAt(offset: number): Token | undefined {
    return this.tokens[this.pos + offset];
  }

  protected advance(): Token {
    const t = this.current();
    this.pos++;
    return t;
  }

  protected check(type: TokenType): boolean {
    return this.current().type === type;
  }

  protected checkKeyword(keyword: string): boolean {
    return this.current().type === TokenType.KEYWORD && this.current().value === keyword;
  }

  /**
   * Same as `checkKeyword` but also matches IDENTIFIER tokens whose
   * uppercased value equals the target — useful for words like LOB or
   * PARTITION that aren't always reserved.
   */
  protected checkIdentifierOrKeyword(keyword: string): boolean {
    const cur = this.current();
    if (cur.type === TokenType.KEYWORD && cur.value === keyword) return true;
    if (cur.type === TokenType.IDENTIFIER && cur.value.toUpperCase() === keyword) return true;
    return false;
  }

  protected match(type: TokenType): boolean {
    if (this.check(type)) { this.advance(); return true; }
    return false;
  }

  /** Same as `match`, but also requires the current token's value to match. */
  protected matchOperator(type: TokenType, value: string): boolean {
    if (this.check(type) && this.current().value === value) { this.advance(); return true; }
    return false;
  }

  /**
   * Consume every remaining token up to (but not including) the next
   * SEMICOLON / EOF. Handy when a DDL clause is recognised but the
   * simulator has no use for its details (partitioning, LOB storage…).
   */
  protected consumeRestNoticingUpdateIndexes(): IndexMaintenance | undefined {
    return indexMaintenance(this.consumeOptions(PARTITION_MAINTENANCE_OPTIONS).join(' '));
  }

  protected parseSegmentSpaceChange(): import('./ASTNode').SegmentSpaceChange | undefined {
    if (this.matchWord('ALLOCATE')) {
      this.requireSpaceWord('EXTENT');
      return { space: 'ALLOCATE', ...(this.check(TokenType.LPAREN) ? this.parseExtentRequest() : {}) };
    }
    if (!this.matchWord('DEALLOCATE')) return undefined;
    this.requireSpaceWord('UNUSED');
    return { space: 'DEALLOCATE', ...(this.matchWord('KEEP') ? { bytes: this.parseExtentBytes() } : {}) };
  }

  protected requireSpaceWord(word: string): void {
    this.expectWord(word);
  }

  protected parseExtentRequest(): { bytes?: number; file?: string } {
    this.skipParenthesised();
    return {};
  }

  protected parseExtentBytes(): number {
    return Number(this.advance().value);
  }

  protected consumeOptions(vocabulary: ReadonlySet<string>): string[] {
    const words: string[] = [];
    while (!this.atStatementEnd()) {
      if (words.length > 0 && this.check(TokenType.LPAREN)) { this.skipParenthesised(); continue; }
      const word = this.current().value.toUpperCase();
      if (!vocabulary.has(word) && !(words.length > 0 && this.check(TokenType.NUMBER_LITERAL))) break;
      words.push(word);
      this.advance();
      if (word === 'TABLESPACE') words.push(this.expectIdentifier().toUpperCase());
    }
    return words;
  }

  protected atStatementEnd(): boolean { return this.check(TokenType.SEMICOLON) || this.check(TokenType.EOF); }

  protected strayWord(): ParserError {
    return this.error(`Unexpected token after statement: ${this.current().value}`);
  }

  protected consumeRestOfStatement(): void {
    while (!this.check(TokenType.SEMICOLON) && !this.check(TokenType.EOF)) {
      this.advance();
    }
  }

  protected matchKeyword(keyword: string): boolean {
    if (this.checkKeyword(keyword)) { this.advance(); return true; }
    // Also match identifiers that are non-reserved keywords
    if (this.current().type === TokenType.IDENTIFIER && this.current().value.toUpperCase() === keyword) {
      this.advance(); return true;
    }
    return false;
  }

  protected expect(type: TokenType, value?: string): Token {
    if (value) {
      if (this.current().type !== type || this.current().value !== value) {
        throw this.error(`Expected '${value}'`, type.toString(), this.current().value);
      }
    } else if (this.current().type !== type) {
      throw this.error(`Expected ${type}`, type.toString(), `${this.current().type}:${this.current().value}`);
    }
    return this.advance();
  }

  protected expectKeyword(keyword: string): Token {
    if (!this.matchKeyword(keyword)) {
      throw this.error(`Expected keyword '${keyword}'`, keyword, this.current().value);
    }
    return this.tokens[this.pos - 1];
  }

  protected expectPrincipalName(suppliedNames: ReadonlySet<string> = NO_SUPPLIED_NAME): string {
    const word = this.current().value.toUpperCase();
    if (!this.check(TokenType.QUOTED_IDENTIFIER) && isReservedName(word) && !suppliedNames.has(word)) throw this.error('Expected identifier');
    return this.expectIdentifier();
  }

  protected expectIdentifier(): string {
    const t = this.current();
    if (t.type === TokenType.IDENTIFIER) { this.advance(); return t.value; }
    if (t.type === TokenType.QUOTED_IDENTIFIER) { this.advance(); return t.value.slice(1, -1); }
    // Allow non-reserved keywords as identifiers
    if (t.type === TokenType.KEYWORD) { this.advance(); return t.value; }
    throw this.error('Expected identifier', 'IDENTIFIER', `${t.type}:${t.value}`);
  }

  protected parseColumnNames(): string[] {
    const names: string[] = [];
    do names.push(this.expectObjectName(MISSING_COLUMN_NAME)); while (this.match(TokenType.COMMA));
    return names;
  }

  protected expectObjectName(refusal: string): string {
    this.refuseReservedName(refusal);
    return this.expectIdentifier();
  }

  private refuseReservedName(refusal: string): void {
    const token = this.current();
    const named = token.type === TokenType.IDENTIFIER || token.type === TokenType.KEYWORD;
    if (named && isReservedName(token.value.toUpperCase())) throw this.error(refusal);
  }

  protected expectIdentifierOrKeyword(): string {
    const t = this.current();
    if (t.type === TokenType.IDENTIFIER || t.type === TokenType.KEYWORD || t.type === TokenType.QUOTED_IDENTIFIER) {
      this.advance();
      return t.type === TokenType.QUOTED_IDENTIFIER ? t.value.slice(1, -1) : t.value.toUpperCase();
    }
    throw this.error('Expected identifier or keyword', 'IDENTIFIER', `${t.type}:${t.value}`);
  }

  protected expectStringLiteralText(): string {
    const token = this.expect(TokenType.STRING_LITERAL);
    return token.value.slice(1, -1).replace(/''/g, "'");
  }

  protected expectIdentifierOrString(): string {
    const t = this.current();
    if (t.type === TokenType.STRING_LITERAL) {
      this.advance();
      return t.value.slice(1, -1).replace(/''/g, "'");
    }
    return this.expectIdentifier();
  }

  private misplacedOrderBy(from: number): ParserError {
    let depth = 0;
    for (let at = from; at < this.tokens.length; at++) {
      const token = this.tokens[at];
      if (token.type === TokenType.LPAREN) depth++;
      else if (token.type === TokenType.RPAREN) depth--;
      else if (depth === 0 && token.type === TokenType.KEYWORD && String(token.value).toUpperCase() === 'ORDER') return new ParserError('Expected RPAREN', token.position, 'RPAREN', 'ORDER');
    }
    return this.error('Expected RPAREN');
  }

  protected error(message: string, expected?: string, found?: string): ParserError {
    return new ParserError(message, this.current().position, expected, found);
  }
}
