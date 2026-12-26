import { isXPathFunction } from './XPathEvaluation';
import type { XPathExpression } from './XPathSyntax';

export interface UnknownReference { readonly kind: 'function' | 'variable' | 'prefix'; readonly name: string }

const readsContext = (node: unknown): boolean => {
  if (node === null || typeof node !== 'object') return false;
  if (Array.isArray(node)) return node.some(readsContext);
  const { kind } = node as { kind?: string };
  return kind === 'root' || kind === 'context' || Object.entries(node).some(([key, value]) => key !== 'steps' && key !== 'predicates' && readsContext(value));
};

export function unknownReference(expression: XPathExpression, known: ReadonlySet<string>, hasContext: boolean): UnknownReference | null {
  if (!hasContext && readsContext(expression)) return { kind: 'variable', name: '.' };
  const visit = (node: unknown, variables: ReadonlySet<string>): UnknownReference | null => {
    if (node === null || typeof node !== 'object') return null;
    if (Array.isArray(node)) return firstOf(node, variables);
    const { kind, name } = node as { kind?: string; name?: string };
    if (kind === 'variable' && !variables.has(name!)) return { kind: 'variable', name: name! };
    if (kind === 'call' && !isXPathFunction(name!)) return { kind: 'function', name: name! };
    const { prefix } = node as { prefix?: string | null };
    if (kind === 'name' && typeof prefix === 'string') return { kind: 'prefix', name: `${prefix}:${name}` };
    if (kind !== 'flwor') return firstOf(Object.values(node), variables);
    const flwor = node as Extract<XPathExpression, { kind: 'flwor' }>;
    let bound = variables;
    for (const binding of flwor.bindings) {
      const unknown = visit(binding.value, bound);
      if (unknown !== null) return unknown;
      bound = new Set([...bound, binding.variable, ...(binding.at === undefined ? [] : [binding.at])]);
    }
    return firstOf([flwor.where, flwor.order, flwor.result], bound);
  };
  const firstOf = (nodes: readonly unknown[], variables: ReadonlySet<string>): UnknownReference | null => {
    for (const node of nodes) {
      const unknown = visit(node, variables);
      if (unknown !== null) return unknown;
    }
    return null;
  };
  return visit(expression, known);
}
