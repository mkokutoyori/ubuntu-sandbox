import { TokenType } from '../../engine/lexer/Token';
import type { Expression, FunctionCallExpr, IdentifierExpr, SelectStatement, TableReference, TypeSpec, XmlPassedValue, XmlTableColumn } from '../../engine/parser/ASTNode';
import { BaseParser, INVALID_RELATIONAL_OPERATOR } from '../../engine/parser/BaseParser';
import { ORACLE_ERRORS } from '../OracleConfig';
import { oracleFailureAt } from '../OracleFailure';
import { writtenName } from '../naming/QuotedNames';
import { XML_METHODS, xmlMethod } from './XmlFunctions';
import { unknownReference } from './XPathReferences';
import { XPathReader, XPathSyntaxFault, type XPathExpression } from './XPathSyntax';

type SourcePosition = Expression['position'];

const PLAIN_CALLS: ReadonlySet<string> = new Set(['EXISTSNODE', 'EXTRACTVALUE', 'XMLCOMMENT', 'XMLCDATA', 'XMLCONCAT', 'XMLISVALID', 'UPDATEXML', 'DELETEXML', 'INSERTCHILDXML', 'APPENDCHILDXML', 'SYS_XMLAGG']);


export function lastTableOffset(statement: SelectStatement): number | undefined {
  const last = statement.joins?.length ? statement.joins[statement.joins.length - 1].table : statement.from?.[statement.from.length - 1];
  if (last === undefined) return undefined;
  return last.position.offset + (last.type === 'TableRef' && last.schema !== undefined ? last.schema.length + 1 : 0);
}

const NODES_OF_SEQUENCE = XPathReader.read('.');

function selectsRepeatedColumn(statement: SelectStatement): boolean {
  const tables = [...(statement.from ?? []), ...(statement.joins ?? []).map(join => join.table)];
  const names = tables.flatMap(table => (table.type === 'XmlTableRef' ? (table.columns ?? []).map(column => column.name) : []));
  const repeated = new Set(names.filter((name, index) => names.indexOf(name) !== index));
  return repeated.size > 0 && statement.columns.some(({ expr }) => expr.type === 'Star' || (expr.type === 'Identifier' && repeated.has(expr.name.toUpperCase())));
}

export abstract class XmlCallParser extends BaseParser {
  private staticFault: { template: string; values: string[] } | null = null;

  protected override parseSelect(): SelectStatement {
    const outer = this.staticFault;
    this.staticFault = null;
    const statement = super.parseSelect();
    const fault = this.staticFault as { template: string; values: string[] } | null;
    if (fault !== null) throw oracleFailureAt(lastTableOffset(statement), fault.template, ...fault.values);
    if (selectsRepeatedColumn(statement)) throw oracleFailureAt(statement.columns[0].expr.position.offset, ORACLE_ERRORS.ORA_00918);
    this.staticFault = outer;
    return statement;
  }

  private testing = false;

  protected override parseNot(): Expression {
    const outer = this.testing;
    this.testing = this.expectsCondition();
    try { return super.parseNot(); } finally { this.testing = outer; }
  }

  protected override parsePrimary(): Expression {
    let value = this.xmlCall() ?? super.parsePrimary();
    while ((value.type === 'FunctionCall' || value.type === 'Identifier') && this.check(TokenType.DOT) && this.methodAhead(1)) {
      this.advance();
      const name = this.advance().value.toUpperCase();
      value = this.methodCall(value.position, name, value);
    }
    return value;
  }

  protected override parseIdentifierOrFunctionCall(): Expression {
    const owned = this.peekAt(1)?.type === TokenType.DOT && this.peekAt(3)?.type === TokenType.DOT && this.methodAhead(4);
    if (!owned) return super.parseIdentifierOrFunctionCall();
    const { position } = this.current();
    const table = this.expectIdentifier();
    this.expect(TokenType.DOT);
    const name = this.expectIdentifier();
    this.expect(TokenType.DOT);
    return this.methodCall(position, this.advance().value.toUpperCase(), { type: 'Identifier', position, table, name });
  }

  protected override parseDialectTableReference(position: SourcePosition): TableReference | null {
    if (this.callAhead('TABLE') && this.peekAt(2)?.value.toUpperCase() === 'XMLSEQUENCE' && this.peekAt(3)?.type === TokenType.LPAREN) return this.sequenceTable(position);
    if (!this.callAhead('XMLTABLE')) return null;
    this.advance();
    this.expect(TokenType.LPAREN);
    const namespaces = this.callAhead('XMLNAMESPACES') ? this.namespaces() : undefined;
    const { query, passed } = this.queryAndPassing(namespaces !== undefined);
    if (this.matchWord('RETURNING')) for (const word of ['SEQUENCE', 'BY', 'REF']) this.expectWord(word);
    const columns = this.matchWord('COLUMNS') ? this.tableColumns() : null;
    this.expect(TokenType.RPAREN);
    return { type: 'XmlTableRef', position, query, passed, columns, ...(namespaces ? { namespaces } : {}), ...this.optionality(), alias: this.parseOptionalAlias() };
  }

  private optionality(): { optional?: true } {
    if (!this.outerJoinMarkAhead()) return {};
    this.advance();
    this.advance();
    this.advance();
    return { optional: true };
  }

  private sequenceTable(position: SourcePosition): TableReference {
    this.advance();
    this.advance();
    const call = this.xmlCall() as FunctionCallExpr;
    this.expect(TokenType.RPAREN);
    return { type: 'XmlTableRef', position, query: NODES_OF_SEQUENCE, passed: [{ expr: call.args[0], name: null }], columns: null, ...this.optionality(), alias: this.parseOptionalAlias() };
  }

  private methodAhead(distance: number): boolean {
    return XML_METHODS.has(this.peekAt(distance)?.value.toUpperCase() ?? '') && this.peekAt(distance + 1)?.type === TokenType.LPAREN;
  }

  private callAhead(name: string): boolean {
    return this.current().value.toUpperCase() === name && this.current().type !== TokenType.STRING_LITERAL && this.peekNext()?.type === TokenType.LPAREN;
  }

  private methodCall(position: SourcePosition, name: string, receiver: Expression): FunctionCallExpr {
    this.expect(TokenType.LPAREN);
    const args = [receiver, ...(this.check(TokenType.RPAREN) ? [] : this.parseExpressionList())];
    this.expect(TokenType.RPAREN);
    return { type: 'FunctionCall', position, name: xmlMethod(name), args };
  }

  private writtenIdentifier(): string {
    const quoted = this.check(TokenType.QUOTED_IDENTIFIER);
    const name = this.expectIdentifier();
    return writtenName(quoted ? name : name.toUpperCase());
  }

  private textLiteral(position: SourcePosition, value: string): Expression {
    return { type: 'Literal', position, dataType: 'string', value };
  }

  private xmlCall(): FunctionCallExpr | IdentifierExpr | null {
    const { position } = this.current();
    const name = this.current().value.toUpperCase();
    if (name === 'XMLTYPE' && this.peekNext()?.type === TokenType.DOT && this.peekAt(2)?.value.toUpperCase() === 'CREATEXML') {
      this.advance();
      this.advance();
      this.advance();
      this.expect(TokenType.LPAREN);
      const args = this.parseExpressionList();
      this.expect(TokenType.RPAREN);
      return { type: 'FunctionCall', position, name, args };
    }
    if (this.peekNext()?.type !== TokenType.LPAREN || (this.current().type !== TokenType.IDENTIFIER && this.current().type !== TokenType.KEYWORD)) return null;
    const build = (args: Expression[], xml: FunctionCallExpr['xml'] = {}, rest: Partial<FunctionCallExpr> = {}, as = name): FunctionCallExpr => {
      this.expect(TokenType.RPAREN);
      return { type: 'FunctionCall', position, name: as, args, xml, ...rest };
    };
    const open = (): void => { this.advance(); this.advance(); };
    if (name === 'EXTRACT') {
      if (this.peekAt(3)?.value.toUpperCase() === 'FROM') return null;
      open();
      return build(this.parseExpressionList(), {}, {}, xmlMethod('EXTRACT'));
    }
    if (PLAIN_CALLS.has(name)) {
      open();
      return build(this.parseExpressionList(), {}, {}, name === 'EXISTSNODE' ? xmlMethod(name) : name);
    }
    switch (name) {
      case 'XMLSEQUENCE': {
        open();
        const args = [this.parseExpression()];
        if (args[0].type === 'Literal' && args[0].dataType === 'null') throw oracleFailureAt(position.offset, ORACLE_ERRORS.ORA_29900_XMLSEQUENCE);
        return build(args);
      }
      case 'VALUE': {
        if (this.peekAt(3)?.type !== TokenType.RPAREN) return null;
        open();
        const table = this.expectIdentifier();
        this.expect(TokenType.RPAREN);
        return { type: 'Identifier', position, table, name: 'COLUMN_VALUE' };
      }
      case 'XMLELEMENT': {
        open();
        const named = this.elementName();
        const { args, names } = this.namedContent(name);
        return build([named, ...args], { attributes: names.attributes, names: names.content });
      }
      case 'XMLFOREST':
      case 'XMLCOLATTVAL': {
        open();
        const { args, names } = this.aliasedList(name, false);
        return build(args, { names });
      }
      case 'XMLAGG': {
        open();
        const args = [this.parseExpression()];
        const withinGroup = this.matchKeyword('ORDER') ? (this.expectKeyword('BY'), this.parseOrderByList()) : undefined;
        return build(args, {}, withinGroup ? { withinGroup } : {});
      }
      case 'XMLSERIALIZE': {
        open();
        const form = this.form();
        const args = [this.parseExpression()];
        const targetType = this.matchKeyword('AS') ? this.parseTypeSpec() : undefined;
        return build(args, { form, targetType, ...this.serialization() });
      }
      case 'XMLPARSE': {
        open();
        const form = this.form();
        const args = [this.parseExpression()];
        this.matchWord('WELLFORMED');
        return build(args, { form });
      }
      case 'XMLPI': {
        open();
        const args = [this.elementName()];
        if (this.match(TokenType.COMMA)) args.push(this.parseExpression());
        return build(args);
      }
      case 'XMLROOT': {
        open();
        const args = [this.parseExpression()];
        this.expect(TokenType.COMMA);
        this.expectWord('VERSION');
        if (!this.noValue()) args.push(this.parseExpression());
        let standalone: string | undefined;
        if (this.match(TokenType.COMMA)) {
          this.expectWord('STANDALONE');
          if (this.matchWord('YES')) standalone = 'yes';
          else if (!this.noValue()) { this.expectWord('NO'); standalone = 'no'; }
        }
        return build(args, { standalone });
      }
      case 'XMLQUERY': {
        open();
        const { query, passed } = this.queryAndPassing(false);
        if (!this.matchWord('RETURNING')) throw oracleFailureAt(this.current().position.offset, ORACLE_ERRORS.ORA_19100);
        this.expectWord('CONTENT');
        if (this.matchWord('NULL')) for (const word of ['ON', 'EMPTY']) this.expectWord(word);
        return build(passed.map(({ expr }) => expr), { query, names: passed.map(value => value.name) });
      }
      case 'XMLEXISTS': {
        const condition = this.testing;
        open();
        const { query, passed } = this.queryAndPassing(false);
        if (!condition) throw this.error(INVALID_RELATIONAL_OPERATOR);
        return build(passed.map(({ expr }) => expr), { query, names: passed.map(value => value.name) });
      }
      case 'XMLCAST': {
        open();
        const args = [this.parseExpression()];
        this.expectKeyword('AS');
        return build(args, { targetType: this.parseTypeSpec() });
      }
      default: return null;
    }
  }

  private noValue(): boolean {
    if (this.current().value.toUpperCase() !== 'NO' || this.peekNext()?.value.toUpperCase() !== 'VALUE') return false;
    this.advance();
    this.advance();
    return true;
  }

  private form(): 'DOCUMENT' | 'CONTENT' {
    if (this.matchWord('DOCUMENT')) return 'DOCUMENT';
    this.expectWord('CONTENT');
    return 'CONTENT';
  }

  private serialization(): { indent?: number; encoding?: string; version?: string } {
    const clauses: { indent?: number; encoding?: string; version?: string } = {};
    if (this.matchWord('ENCODING')) clauses.encoding = this.expectStringLiteralText();
    if (this.matchWord('VERSION')) clauses.version = this.expectStringLiteralText();
    if (this.matchWord('NO')) { this.expectWord('INDENT'); clauses.indent = 0; }
    else if (this.matchWord('INDENT')) {
      clauses.indent = 2;
      if (this.matchWord('SIZE')) { this.advance(); clauses.indent = Number(this.expect(TokenType.NUMBER_LITERAL).value); }
    }
    if (this.matchWord('HIDE') || this.matchWord('SHOW')) this.expectWord('DEFAULTS');
    return clauses;
  }

  private elementName(): Expression {
    const { position } = this.current();
    if (this.matchWord('EVALNAME')) return this.parseExpression();
    if (this.current().value.toUpperCase() === 'NAME' && this.peekNext()?.type !== TokenType.COMMA && this.peekNext()?.type !== TokenType.RPAREN) this.advance();
    return this.textLiteral(position, this.writtenIdentifier());
  }

  private namedContent(owner: string): { args: Expression[]; names: { attributes: string[]; content: (string | null)[] } } {
    const args: Expression[] = [];
    let attributes: string[] = [];
    let content: (string | null)[] = [];
    if (this.match(TokenType.COMMA)) {
      if (this.callAhead('XMLATTRIBUTES')) {
        this.advance();
        this.advance();
        const listed = this.aliasedList(owner, false);
        this.expect(TokenType.RPAREN);
        args.push(...listed.args);
        attributes = listed.names as string[];
        if (!this.match(TokenType.COMMA)) return { args, names: { attributes, content } };
      }
      const listed = this.aliasedList(owner, true);
      args.push(...listed.args);
      content = listed.names;
    }
    return { args, names: { attributes, content } };
  }

  private aliasedList(owner: string, optional: boolean): { args: Expression[]; names: (string | null)[] } {
    const args: Expression[] = [];
    const names: (string | null)[] = [];
    do {
      const value = this.parseExpression();
      args.push(value);
      if (this.matchKeyword('AS')) names.push(this.writtenIdentifier());
      else if (this.check(TokenType.IDENTIFIER) || this.check(TokenType.QUOTED_IDENTIFIER)) names.push(this.writtenIdentifier());
      else if (optional) names.push(null);
      else {
        if (value.type !== 'Identifier') this.staticFault ??= { template: ORACLE_ERRORS.ORA_19208, values: [String(args.length), owner] };
        names.push(value.type === 'Identifier' ? writtenName(value.name.toUpperCase()) : null);
      }
    } while (this.match(TokenType.COMMA));
    return { args, names };
  }

  private namespaces(): Record<string, string> {
    this.advance();
    this.expect(TokenType.LPAREN);
    const declared: Record<string, string> = {};
    do {
      if (this.matchKeyword('DEFAULT')) declared[''] = this.expectStringLiteralText();
      else {
        const uri = this.expectStringLiteralText();
        this.expectKeyword('AS');
        declared[this.writtenIdentifier()] = uri;
      }
    } while (this.match(TokenType.COMMA));
    this.expect(TokenType.RPAREN);
    this.expect(TokenType.COMMA);
    return declared;
  }

  private queryAndPassing(declaresNamespaces: boolean): { query: XPathExpression; passed: XmlPassedValue[] } {
    const text = this.expectStringLiteralText();
    const passed: XmlPassedValue[] = [];
    const next = (): number => this.current().position.offset;
    let blamed = next();
    if (this.matchWord('PASSING')) {
      if (this.matchWord('BY')) this.expectWord('VALUE');
      blamed = next();
      do {
        const expr = this.parseExpression();
        passed.push({ expr, name: this.matchKeyword('AS') ? this.writtenIdentifier() : null });
      } while (this.match(TokenType.COMMA));
    }
    const query = this.xquery(text, blamed);
    const unknown = declaresNamespaces ? null : unknownReference(query, new Set(passed.flatMap(({ name }) => (name === null ? [] : [name]))), passed.some(({ name }) => name === null));
    if (unknown?.kind === 'prefix') throw oracleFailureAt(blamed, ORACLE_ERRORS.ORA_19228, unknown.name.split(':')[0], unknown.name);
    if (unknown !== null) {
      this.staticFault ??= { template: unknown.kind === 'function' ? ORACLE_ERRORS.ORA_19237 : ORACLE_ERRORS.ORA_19228, values: unknown.kind === 'function' ? [unknown.name] : [unknown.name, ''] };
    }
    return { query, passed };
  }

  private xquery(text: string, offset: number): XPathExpression {
    try {
      return XPathReader.read(text);
    } catch (error) {
      if (!(error instanceof XPathSyntaxFault)) throw error;
      const line = text.slice(0, error.offset).split('\n').length;
      const column = error.offset - (text.lastIndexOf('\n', error.offset - 1) + 1);
      throw oracleFailureAt(offset, ORACLE_ERRORS.ORA_19114_XPST0003, error.token, String(line), text.split('\n')[line - 1], ' '.repeat(column));
    }
  }

  private tableColumns(): XmlTableColumn[] {
    const columns: XmlTableColumn[] = [];
    do {
      const name = this.expectIdentifier().toUpperCase();
      if (this.matchWord('FOR')) {
        this.expectWord('ORDINALITY');
        columns.push({ name, type: null, path: null, defaultValue: null });
        continue;
      }
      const type: TypeSpec = this.parseTypeSpec();
      const written = this.matchWord('PATH') ? this.expectStringLiteralText() : writtenName(name);
      columns.push({ name, type, path: this.xquery(written, this.current().position.offset), defaultValue: this.matchKeyword('DEFAULT') ? this.parseExpression() : null });
    } while (this.match(TokenType.COMMA));
    return columns;
  }
}
