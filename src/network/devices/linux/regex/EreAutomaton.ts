type Node =
  | { readonly kind: 'consume'; readonly source: string }
  | { readonly kind: 'assert'; readonly source: string }
  | { readonly kind: 'sequence' | 'choice'; readonly parts: readonly Node[] }
  | { readonly kind: 'repeat'; readonly inner: Node; readonly least: number; readonly most: number };

interface State {
  consumes: ((character: string) => boolean) | null;
  asserts: RegExp | null;
  next: number;
  other: number;
}

const LARGEST_AUTOMATON = 4000;
const NOWHERE = -1;

class NotRegular extends Error {}

class SourceReader {
  private at = 0;

  constructor(private readonly source: string) {}

  read(): Node {
    const node = this.choice();
    if (this.at < this.source.length) throw new NotRegular();
    return node;
  }

  private choice(): Node {
    const parts = [this.sequence()];
    while (this.source[this.at] === '|') {
      this.at++;
      parts.push(this.sequence());
    }
    return parts.length === 1 ? parts[0] : { kind: 'choice', parts };
  }

  private sequence(): Node {
    const parts: Node[] = [];
    while (this.at < this.source.length && this.source[this.at] !== '|' && this.source[this.at] !== ')') parts.push(this.quantified(this.atom()));
    return parts.length === 1 ? parts[0] : { kind: 'sequence', parts };
  }

  private quantified(atom: Node): Node {
    const found = /^(?:[*+?]|\{(\d+)(?:(,)(\d*))?\})/.exec(this.source.slice(this.at, this.at + 16));
    if (found === null) return atom;
    this.at += found[0].length;
    if (found[0] === '*') return { kind: 'repeat', inner: atom, least: 0, most: Infinity };
    if (found[0] === '+') return { kind: 'repeat', inner: atom, least: 1, most: Infinity };
    if (found[0] === '?') return { kind: 'repeat', inner: atom, least: 0, most: 1 };
    const least = Number(found[1]);
    return { kind: 'repeat', inner: atom, least, most: found[2] === undefined ? least : found[3] === '' ? Infinity : Number(found[3]) };
  }

  private atom(): Node {
    const start = this.at;
    const character = this.source[this.at];
    if (character === '^' || character === '$') {
      this.at++;
      return { kind: 'assert', source: character };
    }
    if (character === '(') return this.group();
    if (character === '[') this.skipClass();
    else if (character === '\\') {
      if (/[1-9]/.test(this.source[this.at + 1])) throw new NotRegular();
      this.at += 2;
    } else this.at += this.source.codePointAt(this.at)! > 0xffff ? 2 : 1;
    return { kind: 'consume', source: this.source.slice(start, this.at) };
  }

  private skipClass(): void {
    this.at++;
    if (this.source[this.at] === '^') this.at++;
    while (this.source[this.at] !== ']') this.at += this.source[this.at] === '\\' ? 2 : 1;
    this.at++;
  }

  private group(): Node {
    const start = this.at;
    const opening = /^\(\?(?:<?[=!])/.exec(this.source.slice(this.at, this.at + 5));
    this.at += opening?.[0].length ?? (this.source.startsWith('(?:', this.at) ? 3 : 1);
    const inner = this.choice();
    this.at++;
    return opening === null ? inner : { kind: 'assert', source: this.source.slice(start, this.at) };
  }
}

export class EreAutomaton {
  private readonly states: State[] = [];
  private readonly first: number;
  private readonly last: number;

  private constructor(root: Node, private readonly ignoreCase: boolean) {
    this.last = this.add({});
    this.first = this.build(root, this.last);
  }

  static from(source: string, ignoreCase: boolean): EreAutomaton | null {
    try {
      return new EreAutomaton(new SourceReader(source).read(), ignoreCase);
    } catch (error) {
      if (error instanceof NotRegular) return null;
      throw error;
    }
  }

  private add(state: Partial<State>): number {
    if (this.states.length >= LARGEST_AUTOMATON) throw new NotRegular();
    return this.states.push({ consumes: null, asserts: null, next: NOWHERE, other: NOWHERE, ...state }) - 1;
  }

  private consumer(source: string): (character: string) => boolean {
    if (source === '[^]') return () => true;
    if (!this.ignoreCase && !source.startsWith('[')) {
      const wanted = source.startsWith('\\') ? source.slice(1) : source;
      return (character) => character === wanted;
    }
    const pattern = new RegExp(`^${source}$`, this.ignoreCase ? 'iu' : 'u');
    const known = new Map<string, boolean>();
    return (character) => {
      let accepted = known.get(character);
      if (accepted === undefined) {
        accepted = pattern.test(character);
        known.set(character, accepted);
      }
      return accepted;
    };
  }

  private build(node: Node, after: number): number {
    switch (node.kind) {
      case 'consume': return this.add({ consumes: this.consumer(node.source), next: after });
      case 'assert': return this.add({ asserts: new RegExp(node.source, this.ignoreCase ? 'iuy' : 'uy'), next: after });
      case 'sequence': return node.parts.reduceRight((following, part) => this.build(part, following), after);
      case 'choice': return node.parts.map((part) => this.build(part, after)).reduceRight((other, next) => this.add({ next, other }));
      default: {
        const { inner, least, most } = node;
        let entry = after;
        if (most === Infinity) {
          const loop = this.add({ other: after });
          this.states[loop].next = this.build(inner, loop);
          entry = loop;
        } else for (let count = least; count < most; count++) entry = this.add({ next: this.build(inner, entry), other: after });
        for (let count = 0; count < least; count++) entry = this.build(inner, entry);
        return entry;
      }
    }
  }

  longestFrom(text: string, from: number, anchored: boolean): { readonly index: number; readonly end: number } | null {
    const { states } = this;
    let running: { readonly state: number; readonly start: number }[] = [];
    let best: { index: number; end: number } | null = null;
    const visited = new Int32Array(states.length).fill(-1);
    const enter = (list: typeof running, first: number, start: number, at: number): void => {
      const pending = [first];
      while (pending.length > 0) {
        const index = pending.pop()!;
        if (index === NOWHERE || visited[index] === at) continue;
        visited[index] = at;
        const state = states[index];
        if (index === this.last) {
          if (best === null || start <= best.index) best = { index: start, end: at };
        } else if (state.consumes !== null) list.push({ state: index, start });
        else if (state.asserts !== null) {
          state.asserts.lastIndex = at;
          if (state.asserts.test(text)) pending.push(state.next);
        } else pending.push(state.other, state.next);
      }
    };
    let at = from;
    for (;;) {
      if (best === null && (at === from || !anchored)) enter(running, this.first, at, at);
      if (at >= text.length || (running.length === 0 && (best !== null || anchored))) return best;
      const character = String.fromCodePoint(text.codePointAt(at)!);
      const following: typeof running = [];
      const found: { index: number; end: number } | null = best;
      for (const { state, start } of running) {
        if (found !== null && start > (found as { index: number }).index) break;
        const { consumes, next } = states[state];
        if (consumes!(character)) enter(following, next, start, at + character.length);
      }
      running = following;
      at += character.length;
    }
  }
}

