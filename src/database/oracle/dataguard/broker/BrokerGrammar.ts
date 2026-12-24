import { DGMGRL_MESSAGES, brokerMessage } from './BrokerMessages';

export type CommandArguments = Readonly<Record<string, string | undefined>>;

interface Token {
  readonly text: string;
  readonly at: number;
}

type Element =
  | { readonly kind: 'word'; readonly word: string }
  | { readonly kind: 'place'; readonly name: string }
  | { readonly kind: 'optional'; readonly elements: readonly Element[] };

export interface CommandForm<Handler> {
  readonly elements: readonly Element[];
  readonly handler: Handler;
}

export type CommandReading<Handler> =
  | { readonly understood: true; readonly handler: Handler; readonly given: CommandArguments }
  | { readonly understood: false; readonly complaint: string[] };

const TEMPLATE_PART = /\[|\]|<\w+>|=|[^\s[\]<>=]+/g;
const COMMAND_TOKEN = /'[^']*'|"[^"]*"|;|=|[^\s;='"]+/g;
const END_OF_LINE = 'end-of-line';

function elementsOf(parts: string[]): Element[] {
  const elements: Element[] = [];
  while (parts.length > 0) {
    const part = parts.shift()!;
    if (part === ']') return elements;
    if (part === '[') elements.push({ kind: 'optional', elements: elementsOf(parts) });
    else if (part.startsWith('<')) elements.push({ kind: 'place', name: part.slice(1, -1) });
    else elements.push({ kind: 'word', word: part });
  }
  return elements;
}

export function commandForm<Handler>(template: string, handler: Handler): CommandForm<Handler> {
  return { elements: elementsOf(template.match(TEMPLATE_PART) ?? []), handler };
}

const tokensOf = (text: string): Token[] => [...text.matchAll(COMMAND_TOKEN)].map((found) => ({ text: found[0], at: found.index }));

interface Progress {
  furthest: number;
}

type Continuation = (at: number, given: CommandArguments) => CommandArguments | null;

function match(elements: readonly Element[], tokens: readonly Token[], at: number, given: CommandArguments, progress: Progress, next: Continuation): CommandArguments | null {
  if (elements.length === 0) return next(at, given);
  const [element, ...rest] = elements;
  const following: Continuation = (position, collected) => match(rest, tokens, position, collected, progress, next);
  if (element.kind === 'optional') return match(element.elements, tokens, at, given, progress, following) ?? following(at, given);
  progress.furthest = Math.max(progress.furthest, at);
  const token = tokens[at]?.text;
  if (token === undefined || token === ';') return null;
  if (element.kind === 'word') return token.toUpperCase() === element.word ? following(at + 1, given) : null;
  return token === '=' ? null : following(at + 1, { ...given, [element.name]: token });
}

function complaint(text: string, token: Token | undefined): string[] {
  const at = token?.at ?? text.length;
  return [text, `${' '.repeat(at)}^`, brokerMessage(DGMGRL_MESSAGES.SYNTAX_ERROR, token?.text ?? END_OF_LINE)];
}

export function readCommand<Handler>(typed: string, forms: readonly CommandForm<Handler>[]): CommandReading<Handler> {
  const text = typed.trim();
  const tokens = tokensOf(text);
  const verb = tokens[0]?.text ?? '';
  const candidates = forms.filter(({ elements: [first] }) => first.kind === 'word' && first.word === verb.toUpperCase());
  if (candidates.length === 0) return { understood: false, complaint: [brokerMessage(DGMGRL_MESSAGES.UNRECOGNIZED, verb)] };
  const progress: Progress = { furthest: 0 };
  const finished: Continuation = (at, given) => {
    progress.furthest = Math.max(progress.furthest, tokens[at]?.text === ';' ? at + 1 : at);
    return at === tokens.length || (tokens[at].text === ';' && at === tokens.length - 1) ? given : null;
  };
  for (const { elements, handler } of candidates) {
    const given = match(elements, tokens, 0, {}, progress, finished);
    if (given !== null) return { understood: true, handler, given };
  }
  return { understood: false, complaint: complaint(text, tokens[progress.furthest]) };
}
