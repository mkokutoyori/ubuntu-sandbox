import type {
  AndOrList, Assignment, CaseClause, Command, CommandList, DBExpr, FunctionDef, IfClause, Pipeline, Program, Redirection,
  SimpleCommand, TimedAs, Word,
} from '@/bash/parser/ASTNode';
import { isPlainPipeline } from '@/bash/parser/ASTNode';
import { parseScript, quotedSubstitutions } from '@/bash/parser/ParseScript';
import { isShellReservedWord } from '@/bash/runtime/Builtins';
import { variableBody } from '@/bash/runtime/Expansion';

type Connector = ';' | '\n' | '&' | '&&' | '||' | '|';

type PrintNode =
  | { readonly kind: 'connection'; readonly first: PrintNode; readonly connector: Connector; readonly second: PrintNode | null; readonly invert: boolean; readonly timed?: TimedAs }
  | { readonly kind: 'command'; readonly command: Command; readonly invert: boolean; readonly timed?: TimedAs };

const INDENTATION_AMOUNT = 4;

function connection(first: PrintNode, connector: Connector, second: PrintNode | null): PrintNode {
  return { kind: 'connection', first, connector, second, invert: false };
}

export function wordSource(node: Word): string {
  return word(node);
}

function commandNode(command: Command): PrintNode {
  return { kind: 'command', command, invert: false };
}

const EMPTY_COMMAND: Command = { type: 'SimpleCommand', assignments: [], words: [], redirections: [] };

function pipelineNode(pipeline: Pipeline): PrintNode {
  const [head = EMPTY_COMMAND, ...tail] = pipeline.commands;
  const node = tail.reduce<PrintNode>((left, command) => connection(left, '|', commandNode(command)), commandNode(head));
  return isPlainPipeline(pipeline) ? node : { ...node, invert: pipeline.negated === true, timed: pipeline.timed };
}

function andOrNode(entry: AndOrList): PrintNode {
  return entry.rest.reduce<PrintNode>((left, part) => connection(left, part.operator, pipelineNode(part.pipeline)), pipelineNode(entry.first));
}

function listNode(list: CommandList): PrintNode | null {
  let node: PrintNode | null = null;
  let separator: Connector = ';';
  for (const entry of list.commands) {
    const current = andOrNode(entry);
    node = node === null ? current : connection(node, separator, current);
    separator = entry.background ? '&' : entry.newlineAfter ? '\n' : ';';
  }
  return node !== null && list.commands[list.commands.length - 1].background ? connection(node, '&', null) : node;
}

function singleQuote(text: string): string {
  return `'${text.replace(/'/g, "'\\''")}'`;
}

function substitution(body: string): string {
  const parsed = parseScript(body);
  if (parsed.syntaxFailure !== undefined) return body;
  return new CommandPrinter({ posix: false, comsub: true }).print(listNode(parsed.body));
}

function quotedText(text: string): string {
  let printed = '';
  let from = 0;
  for (const span of quotedSubstitutions(text)) {
    printed += `${text.slice(from, span.start)}$(${substitution(span.body)})`;
    from = span.end;
  }
  return printed + text.slice(from);
}

function word(node: Word): string {
  switch (node.type) {
    case 'LiteralWord': return node.value;
    case 'SingleQuotedWord': return singleQuote(node.value);
    case 'DoubleQuotedWord':
      return `"${node.parts.map((part) => {
        switch (part.type) {
          case 'text': return quotedText(part.value);
          case 'variable': return part.braced ? `\${${variableBody(part)}}` : `$${part.name}`;
          case 'special': return `$${part.name}`;
          case 'command': return `$(${substitution(part.command)})`;
          case 'arithmetic': return `$((${part.expression}))`;
        }
      }).join('')}"`;
    case 'VariableRef': return node.braced ? `\${${variableBody(node)}}` : `$${node.name}`;
    case 'CommandSubstitution': return node.backtick ? `\`${node.command}\`` : `$(${substitution(node.command)})`;
    case 'ArithmeticSubstitution': return `$((${node.expression}))`;
    case 'ProcessSubstitution': return `${node.direction === 'in' ? '<' : '>'}(${substitution(node.command)})`;
    case 'CompoundWord': return node.parts.map(word).join('');
  }
}

function assignment(node: Assignment): string {
  const subscript = node.subscript === undefined ? '' : `[${node.subscript}]`;
  const operator = node.append ? '+=' : '=';
  if (node.arrayElements !== undefined) return `${node.name}${subscript}${operator}(${node.arrayElements.map(word).join(' ')})`;
  return `${node.name}${subscript}${operator}${node.value === null ? '' : word(node.value)}`;
}

function sourceOrder(parts: readonly { readonly node: Word | Assignment; readonly text: string }[]): string[] {
  const ordered = parts.every((part) => part.node.position !== undefined)
    ? [...parts].sort((left, right) => left.node.position!.offset - right.node.position!.offset)
    : parts;
  return ordered.map((part) => part.text);
}

function descriptorTarget(target: string, redirector: number, duplicate: '<&' | '>&'): string {
  if (target === '-') return `${redirector}>&-`;
  const moved = /^(\d+)-$/.exec(target);
  if (moved !== null) return `${redirector}${duplicate}${moved[1]}-`;
  if (/^\d+$/.test(target)) return `${redirector}${duplicate}${target}`;
  return `${redirector === (duplicate === '>&' ? 1 : 0) ? '' : redirector}${duplicate}${target}`;
}

function redirection(node: Redirection): string {
  const target = word(node.target);
  if (node.descriptorVariable !== undefined) return `{${node.descriptorVariable}}${/^[<>]&$/.test(node.op) ? `${node.op}${target}` : `${node.op} ${target}`}`;
  const prefix = (implicit: number): string => (node.fd === undefined || node.fd === implicit ? '' : `${node.fd}`);
  switch (node.op) {
    case '<': return `${prefix(0)}< ${target}`;
    case '<<<': return `${prefix(0)}<<< ${target}`;
    case '>': case '>>': case '>|': return `${prefix(1)}${node.op} ${target}`;
    case '&>': case '&>>': return `${node.op} ${target}`;
    case '>&': return descriptorTarget(target, node.fd ?? 1, '>&');
    case '<&': return descriptorTarget(target, node.fd ?? 0, '<&');
    case '<>': return `${node.fd ?? 0}<> ${target}`;
    default: return `${node.fd ?? ''}${node.op} ${target}`;
  }
}

function heredocHeader(node: Redirection): string {
  const heredoc = node.hereDocument!;
  const redirector = node.fd === undefined || node.fd === 0 ? '' : `${node.fd}`;
  const delimiter = heredoc.quoted ? singleQuote(heredoc.delimiter) : heredoc.delimiter;
  return `${redirector}<<${heredoc.stripTabs ? '-' : ''}${delimiter}`;
}

function condition(node: DBExpr): string {
  const printed = ((): string => {
    switch (node.kind) {
      case 'or': return `${condition(node.left)} || ${condition(node.right)}`;
      case 'and': return `${condition(node.left)} && ${condition(node.right)}`;
      case 'not': return `! ${condition(node.expr)}`;
      case 'unary': return `${node.op} ${word(node.arg)}`;
      case 'binary': return `${word(node.lhs)} ${node.op} ${word(node.rhs)}`;
      case 'lit': return `-n ${word(node.word)}`;
    }
  })();
  return node.parenthesized ? `( ${printed} )` : printed;
}

function compoundRedirections(command: Command): readonly Redirection[] {
  switch (command.type) {
    case 'SimpleCommand': case 'FunctionDef': return [];
    default: return command.redirections ?? [];
  }
}

function functionParts(body: Command): { inner: PrintNode | null; redirections: readonly Redirection[] } {
  if (body.type === 'BraceGroup') return { inner: listNode(body.body), redirections: body.redirections };
  return { inner: commandNode(body), redirections: [] };
}

function elseAsNestedIf(node: IfClause): CommandList | null {
  const [elif, ...rest] = node.elifClauses;
  if (elif === undefined) return node.elseBody;
  const nested: IfClause = { type: 'IfClause', condition: elif.condition, thenBody: elif.body, elifClauses: rest, elseBody: node.elseBody, redirections: [] };
  return { type: 'CommandList', commands: [{ type: 'AndOrList', first: { type: 'Pipeline', commands: [nested] }, rest: [] }] };
}

class CommandPrinter {
  private text = '';
  private indentation = 0;
  private indentationAmount = INDENTATION_AMOUNT;
  private skipThisIndent = 0;
  private insideFunctionDef = 0;
  private printingConnection = 0;
  private deferredHeredocs: readonly Redirection[] = [];
  private wasHeredoc = false;

  constructor(private readonly mode: { readonly posix: boolean; readonly comsub: boolean }) {}

  print(node: PrintNode | null): string {
    this.node(node);
    return this.text;
  }

  environmentFunction(body: Command): string {
    this.indentation = 1;
    this.indentationAmount = 0;
    this.write('() { ');
    return this.functionBody(body);
  }

  namedFunction(name: string, body: Command): string {
    if (isShellReservedWord(name)) this.write('function ');
    this.write(`${name} () \n`);
    this.indentation += this.indentationAmount;
    this.write('{ \n');
    return this.functionBody(body);
  }

  private functionBody(body: Command): string {
    this.insideFunctionDef++;
    const { inner, redirections } = functionParts(body);
    this.node(inner);
    this.flushDeferredHeredocs('');
    this.indentation = 0;
    this.insideFunctionDef--;
    this.closeFunction(redirections);
    return this.text;
  }

  private write(text: string): void {
    this.text += text;
  }

  private indent(amount: number): void {
    this.write(' '.repeat(amount));
  }

  private newline(text: string): void {
    this.write('\n');
    this.indent(this.indentation);
    this.write(text);
  }

  private semicolon(): void {
    const last = this.text[this.text.length - 1];
    if (last === '&' || last === '\n') return;
    this.write(';');
  }

  private node(node: PrintNode | null): void {
    if (node === null) return;
    if (this.skipThisIndent > 0) this.skipThisIndent--;
    else this.indent(this.indentation);
    if (node.timed !== undefined) this.write(node.timed === 'posix' ? 'time -p ' : 'time ');
    if (node.invert) this.write('! ');
    if (node.kind === 'connection') {
      this.connection(node);
      return;
    }
    this.command(node.command);
    const redirections = compoundRedirections(node.command);
    if (redirections.length > 0) {
      this.write(' ');
      this.redirectionList(redirections);
    }
  }

  private connection(node: Extract<PrintNode, { kind: 'connection' }>): void {
    this.skipThisIndent++;
    this.printingConnection++;
    this.node(node.first);
    const connector = node.connector === '\n' && !this.mode.comsub ? ';' : node.connector;
    switch (connector) {
      case '&':
      case '|':
        this.printDeferredHeredocs(` ${connector}`);
        if (connector !== '&' || node.second !== null) {
          this.write(' ');
          this.skipThisIndent++;
        }
        break;
      case '&&':
      case '||':
        this.printDeferredHeredocs(` ${connector} `);
        if (node.second !== null) this.skipThisIndent++;
        break;
      case ';':
      case '\n': {
        const wasNewline = this.deferredHeredocs.length === 0 && !this.wasHeredoc && connector === '\n';
        if (this.deferredHeredocs.length === 0) {
          if (!this.wasHeredoc) this.write(connector);
          else this.wasHeredoc = false;
        } else {
          this.printDeferredHeredocs(this.insideFunctionDef > 0 ? '' : ';');
        }
        if (this.insideFunctionDef > 0) this.write('\n');
        else if (connector === '\n' && !wasNewline) this.write('\n');
        else {
          if (connector === ';') this.write(' ');
          if (node.second !== null) this.skipThisIndent++;
        }
        break;
      }
    }
    this.node(node.second);
    this.flushDeferredHeredocs('');
    this.printingConnection--;
  }

  private command(command: Command): void {
    switch (command.type) {
      case 'SimpleCommand': this.simple(command); break;
      case 'ForClause': {
        const words = command.words === null ? '"$@"' : command.words.map(word).join(' ');
        this.write(`${command.select ? 'select' : 'for'} ${command.variable} in ${words}`);
        this.write(';');
        this.loopBody(command.body, 'do\n');
        break;
      }
      case 'CStyleForClause':
        this.write(`for ((${command.init}; ${command.cond}; ${command.update}))`);
        this.loopBody(command.body, 'do\n');
        break;
      case 'CaseClause': this.caseCommand(command); break;
      case 'WhileClause': case 'UntilClause':
        this.write(command.type === 'WhileClause' ? 'while ' : 'until ');
        this.skipThisIndent++;
        this.node(listNode(command.condition));
        this.flushDeferredHeredocs('');
        this.semicolon();
        this.write(' do\n');
        this.indentation += this.indentationAmount;
        this.node(listNode(command.body));
        this.flushDeferredHeredocs('');
        this.indentation -= this.indentationAmount;
        this.semicolon();
        this.newline('done');
        break;
      case 'IfClause': this.ifCommand(command); break;
      case 'ArithmeticCommand': this.write(`((${command.raw ?? command.expression}))`); break;
      case 'DoubleBracket': this.write(`[[ ${condition(command.expr)} ]]`); break;
      case 'FunctionDef': this.functionDef(command); break;
      case 'BraceGroup': this.group(command.body); break;
      case 'Subshell':
        this.write('( ');
        this.skipThisIndent++;
        this.node(listNode(command.body));
        this.flushDeferredHeredocs('');
        this.write(' )');
        break;
    }
  }

  private loopBody(body: CommandList, opening: string): void {
    this.newline(opening);
    this.indentation += this.indentationAmount;
    this.node(listNode(body));
    this.flushDeferredHeredocs('');
    this.semicolon();
    this.indentation -= this.indentationAmount;
    this.newline('done');
  }

  private simple(command: SimpleCommand): void {
    const words = sourceOrder([
      ...command.assignments.map((node) => ({ node, text: assignment(node) })),
      ...command.words.map((node) => ({ node, text: word(node) })),
    ]);
    this.write(words.join(' '));
    if (command.redirections.length > 0) {
      if (words.length > 0) this.write(' ');
      this.redirectionList(command.redirections);
    }
  }

  private group(body: CommandList): void {
    this.write('{ ');
    if (this.insideFunctionDef === 0) this.skipThisIndent++;
    else {
      this.write('\n');
      this.indentation += this.indentationAmount;
    }
    this.node(listNode(body));
    this.flushDeferredHeredocs('');
    if (this.insideFunctionDef > 0) {
      this.write('\n');
      this.indentation -= this.indentationAmount;
      this.indent(this.indentation);
    } else {
      this.semicolon();
      this.write(' ');
    }
    this.write('}');
  }

  private caseCommand(command: CaseClause): void {
    this.write(`case ${word(command.word)} in `);
    this.indentation += this.indentationAmount;
    for (const item of command.items) {
      this.newline('');
      this.write(item.patterns.map(word).join(' | '));
      this.write(')\n');
      this.indentation += this.indentationAmount;
      this.node(item.body === null ? null : listNode(item.body));
      this.indentation -= this.indentationAmount;
      this.flushDeferredHeredocs('');
      this.newline(item.terminator === ';&' || item.terminator === ';;&' ? item.terminator : ';;');
    }
    this.indentation -= this.indentationAmount;
    this.newline('esac');
  }

  private ifCommand(command: IfClause): void {
    this.write('if ');
    this.skipThisIndent++;
    this.node(listNode(command.condition));
    this.semicolon();
    this.write(' then\n');
    this.indentation += this.indentationAmount;
    this.node(listNode(command.thenBody));
    this.flushDeferredHeredocs('');
    this.indentation -= this.indentationAmount;
    const elseBody = elseAsNestedIf(command);
    if (elseBody !== null) {
      this.semicolon();
      this.newline('else\n');
      this.indentation += this.indentationAmount;
      this.node(listNode(elseBody));
      this.flushDeferredHeredocs('');
      this.indentation -= this.indentationAmount;
    }
    this.semicolon();
    this.newline('fi');
  }

  private functionDef(command: FunctionDef): void {
    this.write(this.mode.posix ? `${command.name} () \n` : `function ${command.name} () \n`);
    this.indent(this.indentation);
    this.write('{ \n');
    this.insideFunctionDef++;
    this.indentation += this.indentationAmount;
    const { inner, redirections } = functionParts(command.body);
    this.node(inner);
    this.flushDeferredHeredocs('');
    this.indentation -= this.indentationAmount;
    this.insideFunctionDef--;
    this.closeFunction(redirections);
  }

  private closeFunction(redirections: readonly Redirection[]): void {
    if (redirections.length > 0) {
      this.newline('} ');
      this.redirectionList(redirections);
    } else {
      this.newline('}');
      this.wasHeredoc = false;
    }
  }

  private redirectionList(redirections: readonly Redirection[]): void {
    const heredocs: Redirection[] = [];
    this.wasHeredoc = false;
    redirections.forEach((node, index) => {
      if (node.hereDocument !== undefined) {
        this.write(heredocHeader(node));
        heredocs.push(node);
      } else {
        this.write(redirection(node));
      }
      if (index < redirections.length - 1) this.write(' ');
    });
    if (heredocs.length > 0 && this.printingConnection > 0) this.deferredHeredocs = heredocs;
    else if (heredocs.length > 0) this.heredocBodies(heredocs);
  }

  private heredocBodies(heredocs: readonly Redirection[]): void {
    this.write('\n');
    for (const node of heredocs) this.write(`${node.hereDocument!.body}${node.hereDocument!.delimiter}\n`);
    this.wasHeredoc = true;
  }

  private printDeferredHeredocs(connector: string): void {
    const printable = connector !== '' && (connector[0] !== ';' || connector.length > 1);
    if (printable) this.write(connector);
    if (this.deferredHeredocs.length > 0) {
      this.heredocBodies(this.deferredHeredocs);
      if (printable) this.write(' ');
      this.wasHeredoc = true;
    }
    this.deferredHeredocs = [];
  }

  private flushDeferredHeredocs(connector: string): void {
    if (this.deferredHeredocs.length > 0) this.printDeferredHeredocs(connector);
  }
}

export function functionDefinition(name: string, body: Command, options: { readonly posix?: boolean } = {}): string {
  return `${new CommandPrinter({ posix: options.posix ?? false, comsub: false }).namedFunction(name, body)}\n`;
}

export function functionEnvironmentValue(body: Command): string {
  return new CommandPrinter({ posix: false, comsub: false }).environmentFunction(body);
}

export function andOrString(entry: AndOrList): string {
  return new CommandPrinter({ posix: false, comsub: false }).print(andOrNode(entry));
}

export function commandString(command: Command): string {
  return new CommandPrinter({ posix: false, comsub: false }).print(commandNode(command));
}

export function prettyPrint(program: Program): string {
  const commands = program.body.commands;
  let printed = '';
  let lastWasNewline = false;
  let consumedLine = (program.input?.firstLine ?? 1) - 1;
  const emptyRead = (): void => {
    if (!lastWasNewline) printed += '\n';
    lastWasNewline = true;
  };
  for (let index = 0; index < commands.length;) {
    const inputEnd = commands[index].inputEnd;
    let end = index + 1;
    while (end < commands.length && commands[end].inputEnd === inputEnd) end++;
    if ((commands[index].position?.line ?? consumedLine + 1) > consumedLine + 1) emptyRead();
    const group: CommandList = { type: 'CommandList', commands: commands.slice(index, end) };
    printed += `${new CommandPrinter({ posix: true, comsub: false }).print(listNode(group))}\n`;
    lastWasNewline = false;
    consumedLine = inputEnd ?? consumedLine;
    index = end;
  }
  if (program.syntaxFailure === undefined) emptyRead();
  return printed;
}
