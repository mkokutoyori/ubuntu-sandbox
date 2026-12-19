export type StateListModule = 'state' | 'conntrack';

const PARSED_NAMES: Readonly<Record<StateListModule, readonly string[]>> = {
  conntrack: ['INVALID', 'NEW', 'ESTABLISHED', 'RELATED', 'UNTRACKED', 'SNAT', 'DNAT'],
  state: ['INVALID', 'NEW', 'ESTABLISHED', 'RELATED', 'UNTRACKED'],
};

const PRINTED_ORDER: readonly string[] = ['INVALID', 'NEW', 'RELATED', 'ESTABLISHED', 'UNTRACKED', 'SNAT', 'DNAT'];

function stateNamed(module: StateListModule, token: string): string | undefined {
  const typed = token.toUpperCase();
  return PARSED_NAMES[module].find((name) => typed.length <= name.length && name.startsWith(typed));
}

export function parseStateList(module: StateListModule, argument: string): { readonly states: string } | { readonly problem: string } {
  const bad = (rest: string): { problem: string } => ({ problem: module === 'state' ? `Bad state "${rest}"` : `Bad ctstate "${rest}"` });
  const found = new Set<string>();
  let rest = argument;
  for (let comma = rest.indexOf(','); comma !== -1; comma = rest.indexOf(',')) {
    const state = comma === 0 ? undefined : stateNamed(module, rest.slice(0, comma));
    if (state === undefined) return bad(rest);
    found.add(state);
    rest = rest.slice(comma + 1);
  }
  if (rest === '' && module === 'state') {
    return { problem: '"--state" requires a list of states with no spaces, e.g. ESTABLISHED,RELATED' };
  }
  const last = rest === '' ? undefined : stateNamed(module, rest);
  if (last === undefined) return bad(rest);
  found.add(last);
  return { states: PRINTED_ORDER.filter((name) => found.has(name)).join(',') };
}
