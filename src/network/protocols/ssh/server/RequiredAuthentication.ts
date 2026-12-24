const KNOWN_METHODS: ReadonlySet<string> = new Set([
  'none', 'publickey', 'password', 'keyboard-interactive', 'hostbased', 'gssapi-with-mic', 'gssapi-keyex',
]);

export const ANY_METHOD = 'any';

const listsOf = (argument: string): string[] => argument.split(/\s+/).filter((word) => word !== '');

const bareName = (method: string): string => method.split(':')[0];

export function parseAuthenticationMethods(argument: string): readonly string[] {
  const lists = listsOf(argument);
  return lists.length === 1 && lists[0] === ANY_METHOD ? [] : lists;
}

export function authenticationMethodsProblem(keyword: string, argument: string): string | null {
  const lists = listsOf(argument);
  if (lists.length === 0) return `no ${keyword} specified`;
  if (lists.includes(ANY_METHOD) && lists.length > 1) return `"any" must appear alone in ${keyword}`;
  if (lists[0] === ANY_METHOD) return null;
  return lists.every((list) => list.split(',').every((method) => KNOWN_METHODS.has(bareName(method)))) ? null : `invalid ${keyword} method list.`;
}

export class RequiredAuthentication {
  private remaining: string[][];
  private readonly demanded: boolean;
  readonly skipped: readonly string[];

  constructor(lists: readonly string[], enabled: (method: string) => boolean) {
    this.demanded = lists.length > 0;
    const usable = lists.filter((list) => list.split(',').every((method) => enabled(bareName(method))));
    this.skipped = lists.filter((list) => !usable.includes(list));
    this.remaining = usable.map((list) => list.split(','));
  }

  get impossible(): boolean { return this.demanded && this.remaining.length === 0; }

  allows(method: string): boolean {
    return !this.demanded || this.remaining.some((list) => bareName(list[0] ?? '') === method);
  }

  complete(method: string, submethod?: string): boolean {
    if (!this.demanded) return true;
    let finished = false;
    this.remaining = this.remaining.map((list) => {
      const [name, device] = (list[0] ?? '').split(':');
      if (name !== method || (device !== undefined && !(submethod ?? '').startsWith(device))) return list;
      if (list.length === 1) finished = true;
      return list.slice(1);
    });
    return finished;
  }
}
