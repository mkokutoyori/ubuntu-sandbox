import { GrammarCompleter, scanWords, type GrammarCompletion, type GrammarContext } from '@/terminal/completion';
import { SqlCompletionEngine } from '@/terminal/completion/sql/engine';
import type { CompletionItem, SqlMetadata } from '@/terminal/completion/sql/types';
import { SQLPLUS_COMMAND_TEMPLATES, SQLPLUS_SQL_TEMPLATES } from './SqlPlusGrammar';

export interface SqlPlusCompletionSources {
  currentUser(): string;
  schemas(): readonly string[];
  relations(schema: string): readonly string[];
  tables(schema: string): readonly string[];
  views(schema: string): readonly string[];
  dictionaryViews(): readonly string[];
  columns(schema: string, name: string): readonly string[];
  users(): readonly string[];
  roles(): readonly string[];
  tablespaces(): readonly string[];
  parameters(): readonly string[];
  directories(): readonly string[];
  profiles(): readonly string[];
  sequences(schema: string): readonly string[];
  datafiles(): readonly number[];
  paths(prefix: string): readonly string[];
  procedures(): readonly string[];
  variables(): readonly string[];
}

const STARTERS = 'SELECT|WITH|INSERT INTO <table>|UPDATE <table> SET|DELETE FROM <table>|MERGE INTO <table>|BEGIN|DECLARE|LOCK TABLE <table>|CALL <statement>'
  .split('|').map((sentence) => sentence);

const isScriptPath = (path: string): boolean => path.endsWith('/') || /\.(sql|pls|plb|rcv)$/i.test(path);

const QUERY_VERBS: ReadonlySet<string> = new Set(['SELECT', 'WITH', 'INSERT', 'UPDATE', 'DELETE', 'MERGE']);

const RELATION_WORDS: ReadonlySet<string> = new Set(['FROM', 'JOIN', 'UPDATE', 'INTO', 'TABLE', 'MERGE', 'USING']);

const CLAUSE_WORDS: ReadonlySet<string> = new Set(['INTO', 'UPDATE', 'SELECT', 'FROM', 'WHERE', 'ON', 'HAVING', 'SET', 'VALUES', 'GROUP', 'ORDER', 'UNION', 'INTERSECT', 'MINUS', 'USING']);

const SELECT_KEYWORDS = ['DISTINCT', 'ALL', 'FROM', 'AS', 'COUNT(', 'SUM(', 'AVG(', 'MIN(', 'MAX(', 'NVL(', 'TO_CHAR(', 'TO_DATE(', 'SYSDATE', 'DECODE(', 'CASE'];
const AFTER_RELATION_KEYWORDS = ['WHERE', 'JOIN', 'INNER', 'LEFT', 'RIGHT', 'FULL', 'CROSS', 'NATURAL', 'ON', 'GROUP', 'ORDER', 'UNION', 'INTERSECT', 'MINUS', 'FETCH'];
const CONDITION_KEYWORDS = ['AND', 'OR', 'NOT', 'IN', 'LIKE', 'BETWEEN', 'IS', 'NULL', 'EXISTS', 'GROUP', 'ORDER', 'UNION', 'SYSDATE'];
const ORDER_KEYWORDS = ['BY', 'ASC', 'DESC', 'NULLS', 'FIRST', 'LAST'];
const PRIVILEGE_WORDS = ['CREATE', 'ALTER', 'DROP', 'SELECT', 'INSERT', 'UPDATE', 'DELETE', 'EXECUTE', 'SESSION', 'TABLE', 'VIEW', 'USER', 'ROLE', 'SEQUENCE', 'ANY', 'SYSTEM', 'DATABASE', 'UNLIMITED', 'TABLESPACE', 'ALL', 'PRIVILEGES'];

const unique = (values: readonly string[]): string[] => [...new Set(values)];

interface RelationRef {
  readonly schema: string;
  readonly name: string;
  readonly alias: string | null;
}

export interface SqlPlusItemCompletion {
  readonly items: readonly CompletionItem[];
  readonly start: number;
  readonly end: number;
}

export class SqlPlusCompleter {
  private readonly grammar: GrammarCompleter;
  private readonly engine: SqlCompletionEngine | null;

  constructor(private readonly sources: SqlPlusCompletionSources, metadata: SqlMetadata | null = null, private readonly pending: () => string = () => '') {
    this.engine = metadata === null ? null : new SqlCompletionEngine(metadata);
    this.grammar = new GrammarCompleter([
      ...SQLPLUS_COMMAND_TEMPLATES,
      ...SQLPLUS_SQL_TEMPLATES,
      ...STARTERS,
    ], {
      table: (context) => this.relationNames(context.typing, (schema) => this.sources.tables(schema), false),
      view: (context) => this.relationNames(context.typing, (schema) => this.sources.views(schema), false),
      object: (context) => this.relationNames(context.typing, (schema) => this.sources.relations(schema), true),
      synonym: (context) => this.relationNames(context.typing, (schema) => this.sources.relations(schema), false),
      index: () => [],
      sequence: (context) => this.relationNames(context.typing, (schema) => this.sources.sequences(schema), false),
      user: () => this.sources.users(),
      role: () => this.sources.roles(),
      grantee: () => [...this.sources.users(), ...this.sources.roles(), 'PUBLIC'],
      privilege: (context) => [...PRIVILEGE_WORDS, ...this.sources.roles()].filter((word) => !context.words.map((typed) => typed.toUpperCase()).includes(word) || word === 'ANY'),
      columns: () => [],
      tablespace: () => this.sources.tablespaces(),
      parameter: () => this.sources.parameters(),
      assignment: () => this.sources.parameters().map((name) => `${name}=`),
      directory: () => this.sources.directories(),
      profile: () => this.sources.profiles(),
      datafile_number: () => this.sources.datafiles().map(String),
      column: (context) => this.tableColumns(context),
      procedure: () => this.sources.procedures(),
      variable: () => this.sources.variables(),
      file: (context) => this.sources.paths(context.typing),
      script: (context) => this.sources.paths(context.typing).filter(isScriptPath),
    });
  }

  completeItems(line: string, cursor: number = line.length, firstWord: boolean = true): SqlPlusItemCompletion | null {
    const buffered = this.pending();
    const first = (line.trimStart().split(/\s+/)[0] ?? '').toUpperCase();
    const columnDefinition = buffered === '' && /^\s*create\s+table\s+\S+\s*\(/i.test(line);
    const typingFirstWord = firstWord && buffered === '' && !/\s/.test(line.trimStart()) && !line.trimStart().startsWith('@');
    if (this.engine === null || (buffered === '' && !typingFirstWord && !columnDefinition && (!QUERY_VERBS.has(first) || !/\s/.test(line.trimStart())))) return null;
    const joined = buffered === '' ? line : `${buffered}\n${line}`;
    const shift = joined.length - line.length;
    const result = this.engine.complete(joined, cursor + shift);
    if (result === null) return null;
    return { items: result.items, start: result.start - shift, end: result.end - shift };
  }

  diagnose(line: string): string | null {
    if (this.engine === null || !/[\s;]$/.test(line) || /^\s*$/.test(line)) return null;
    const buffered = this.pending();
    const first = this.engine.diagnose(buffered === '' ? line : `${buffered}\n${line}`)[0];
    if (first === undefined) return null;
    return first.suggestion === null ? first.message : `${first.message} — did you mean ${first.suggestion}?`;
  }

  complete(line: string): GrammarCompletion {
    const rich = this.completeItems(line, line.length, false);
    if (rich !== null) {
      const typed = line.slice(rich.start).toLowerCase();
      return { candidates: unique(rich.items.filter((item) => item.kind !== 'hint').map((item) => item.text).filter((text) => text.toLowerCase().startsWith(typed))), start: rich.start };
    }
    const scanned = scanWords(line, { quotes: ["'", '"'], breakers: ';', separators: '', escape: null });
    const first = (scanned.done[0] ?? '').toUpperCase();
    if (scanned.done.length === 0 && scanned.typing.startsWith('@')) {
      return { candidates: unique(this.sources.paths(scanned.typing.slice(1)).filter(isScriptPath).map((path) => `@${path}`)), start: scanned.typingStart };
    }
    return this.grammar.complete(line);
  }

  private relationNames(typing: string, namesOf: (schema: string) => readonly string[], withDictionary: boolean): string[] {
    const dot = typing.lastIndexOf('.');
    if (dot >= 0) {
      const qualifier = typing.slice(0, dot);
      const names = [...namesOf(qualifier.toUpperCase()), ...(withDictionary && qualifier.toUpperCase() === 'SYS' ? this.sources.dictionaryViews() : [])];
      return unique(names).map((name) => `${qualifier}.${name}`);
    }
    return unique([
      ...namesOf(this.sources.currentUser()),
      ...(withDictionary ? ['DUAL'] : []),
      ...(typing === '' ? [] : this.sources.dictionaryViews()),
      ...(withDictionary && typing !== '' ? this.sources.schemas().map((schema) => `${schema}.`) : []),
    ]);
  }

  private tableColumns(context: GrammarContext): string[] {
    const index = context.words.findIndex((word) => word.toUpperCase() === 'TABLE');
    const target = index >= 0 ? context.words[index + 1] : undefined;
    if (target === undefined) return [];
    const [schema, name] = target.includes('.') ? target.split('.') : [this.sources.currentUser(), target];
    return [...this.sources.columns(schema.toUpperCase(), name.toUpperCase())];
  }
}
