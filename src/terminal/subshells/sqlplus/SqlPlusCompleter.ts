import { GrammarCompleter, scanWords, type GrammarCompletion, type GrammarContext } from '@/terminal/completion';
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
}

const STARTERS = 'SELECT|WITH|INSERT INTO <table>|UPDATE <table> SET|DELETE FROM <table>|MERGE INTO <table>|BEGIN|DECLARE|LOCK TABLE <table>|CALL <statement>'
  .split('|').map((sentence) => sentence);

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

export class SqlPlusCompleter {
  private readonly grammar: GrammarCompleter;

  constructor(private readonly sources: SqlPlusCompletionSources) {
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
      file: (context) => this.sources.paths(context.typing),
      script: (context) => this.sources.paths(context.typing),
    });
  }

  complete(line: string): GrammarCompletion {
    const scanned = scanWords(line, { quotes: ["'", '"'], breakers: ';', separators: '', escape: null });
    const first = (scanned.done[0] ?? '').toUpperCase();
    if (scanned.done.length === 0 && scanned.typing.startsWith('@')) {
      return { candidates: unique(this.sources.paths(scanned.typing.slice(1)).map((path) => `@${path}`)), start: scanned.typingStart };
    }
    if (QUERY_VERBS.has(first) && scanned.done.length > 0) return this.completeQuery(line, scanned.done, scanned.typing, scanned.typingStart);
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

  private referencedRelations(line: string): RelationRef[] {
    const user = this.sources.currentUser();
    const refs: RelationRef[] = [];
    const add = (text: string): void => {
      const words = text.trim().split(/\s+/).filter((word) => word !== '' && !/^(AS|INNER|LEFT|RIGHT|FULL|OUTER|CROSS|NATURAL)$/i.test(word));
      const name = words[0];
      if (name === undefined || name.startsWith('(') || /^(ON|SET|WHERE|VALUES|SELECT)$/i.test(name)) return;
      const alias = words[1] !== undefined && !/^(ON|SET|WHERE|USING|VALUES|SELECT)$/i.test(words[1]) ? words[1] : null;
      const [schema, relation] = name.includes('.') ? name.split('.') : [user, name];
      refs.push({ schema: schema.toUpperCase(), name: relation.toUpperCase().replace(/\(.*$/, ''), alias });
    };
    for (const match of line.matchAll(/\b(?:FROM|UPDATE|INTO)\b([^;]*)/gi)) {
      const body = match[1]
        .split(/\b(?:WHERE|GROUP\s+BY|ORDER\s+BY|HAVING|UNION|INTERSECT|MINUS|SET|VALUES)\b/i)[0]
        .replace(/\bON\b.*?(?=\b(?:JOIN|INNER|LEFT|RIGHT|FULL|CROSS)\b|$)/gis, ' ');
      for (const piece of body.split(/\bJOIN\b|,/i)) add(piece);
    }
    return refs;
  }

  private completeQuery(line: string, done: readonly string[], typing: string, start: number): GrammarCompletion {
    const upper = done.map((word) => word.toUpperCase());
    const previous = upper[upper.length - 1] ?? '';
    const refs = this.referencedRelations(line);
    const offer = (values: readonly string[]): GrammarCompletion => ({ candidates: filterByPrefix(values, typing), start });
    const keywords = (words: readonly string[]): string[] => [...words];

    const lastWordEndsComma = (done[done.length - 1] ?? '').endsWith(',');
    const clause = [...upper].reverse().find((word) => CLAUSE_WORDS.has(word.replace(/,$/, ''))) ?? '';
    const inFrom = clause === 'FROM' || clause === 'USING';
    const wantsRelation = RELATION_WORDS.has(previous) || ((inFrom || upper.includes('JOIN')) && lastWordEndsComma && clause !== 'WHERE');
    const isDeleteTarget = previous === 'DELETE' && typing !== '';

    if (wantsRelation) return offer(this.relationNames(typing, (schema) => this.sources.relations(schema), true));
    if (previous === 'DELETE' && !isDeleteTarget) return offer(keywords(['FROM']));
    if (typing.includes('.')) {
      const dot = typing.lastIndexOf('.');
      const qualifier = typing.slice(0, dot);
      const matched = refs.find((ref) => ref.alias?.toUpperCase() === qualifier.toUpperCase() || ref.name === qualifier.toUpperCase());
      if (matched !== undefined) {
        return offer(this.sources.columns(matched.schema, matched.name).map((column) => `${qualifier}.${column}`));
      }
    }
    const columns = unique(refs.flatMap((ref) => this.sources.columns(ref.schema, ref.name)));
    const aliases = unique(refs.flatMap((ref) => [ref.alias ?? '', ref.name]).filter((name) => name !== '')).map((name) => `${name}.`);
    switch (clause) {
      case 'SELECT': return offer([...columns, ...keywords(SELECT_KEYWORDS), ...aliases]);
      case 'FROM': case 'USING':
        return offer(keywords(AFTER_RELATION_KEYWORDS));
      case 'WHERE': case 'ON': case 'HAVING':
        return offer([...columns, ...aliases, ...keywords(CONDITION_KEYWORDS)]);
      case 'SET': return offer([...columns, ...keywords(['WHERE'])]);
      case 'GROUP': case 'ORDER':
        return offer(previous === 'GROUP' || previous === 'ORDER' ? keywords(ORDER_KEYWORDS.slice(0, 1)) : [...columns, ...keywords(ORDER_KEYWORDS.slice(1)), ...keywords(['HAVING', 'ORDER'])]);
      case 'INTO': return offer(keywords(['VALUES', 'SELECT']));
      case 'UPDATE': return offer(keywords(['SET']));
      case 'VALUES': return offer([]);
      default: return offer([...columns, ...keywords(AFTER_RELATION_KEYWORDS)]);
    }
  }
}

function filterByPrefix(candidates: readonly string[], typing: string): string[] {
  const lower = typing.toLowerCase();
  const seen = new Set<string>();
  const out: string[] = [];
  for (const candidate of candidates) {
    const key = candidate.toLowerCase();
    if (!key.startsWith(lower) || seen.has(key)) continue;
    seen.add(key);
    out.push(candidate);
  }
  return out;
}
