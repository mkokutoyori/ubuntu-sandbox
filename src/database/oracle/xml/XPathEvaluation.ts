import { stringValue, type XmlAttribute, type XmlElement, type XmlNode } from './XmlNode';
import type { XPathConstructor, XPathContent, XPathExpression, XPathStep, XPathTest } from './XPathSyntax';

interface LocatedNode {
  readonly kind: 'document' | 'node' | 'attribute';
  readonly node: XmlNode | null;
  readonly attribute: XmlAttribute | null;
  readonly parent: LocatedNode | null;
  readonly children: LocatedNode[];
  readonly attributes: LocatedNode[];
  readonly scope: Readonly<Record<string, string>>;
  order: number;
}

export interface XmlNumber { readonly number: number; readonly double: boolean }
type XPathItem = LocatedNode | string | boolean | XmlNumber;
export type XPathValue = { readonly node: XmlNode } | { readonly attribute: XmlAttribute } | { readonly atom: string | boolean | XmlNumber };

export type XPathFault =
  | { readonly fault: 'UNKNOWN_FUNCTION' | 'UNKNOWN_VARIABLE' | 'UNKNOWN_PREFIX'; readonly name: string }
  | { readonly fault: 'NO_CONTEXT' | 'NOT_A_SINGLETON' | 'NOT_A_NODE' };

export class XPathFaultFound extends Error {
  constructor(readonly detail: XPathFault) { super(detail.fault); }
}

export interface XPathSurroundings {
  readonly context: readonly XmlNode[] | null;
  readonly item?: boolean;
  readonly variables: ReadonlyMap<string, readonly XmlNode[] | string | number>;
  readonly namespaces: Readonly<Record<string, string>>;
}

interface Focus { readonly item: XPathItem | null; readonly position: number; readonly size: number; readonly variables: ReadonlyMap<string, readonly XPathItem[]> }

const isNode = (item: XPathItem): item is LocatedNode => typeof item === 'object' && 'scope' in item;
const integer = (number: number): XmlNumber => ({ number, double: false });
const double = (number: number): XmlNumber => ({ number, double: true });

export function doubleText(value: number): string {
  if (Number.isNaN(value)) return 'NaN';
  if (!Number.isFinite(value)) return value > 0 ? 'INF' : '-INF';
  const [mantissa, exponent] = value.toExponential().split('e');
  return `${mantissa.includes('.') ? mantissa : `${mantissa}.0`}E${exponent[0]}${exponent.slice(1).padStart(3, '0')}`;
}

export const atomText = (atom: string | boolean | XmlNumber): string => (typeof atom === 'object' ? (atom.double ? doubleText(atom.number) : String(atom.number)) : String(atom));

const textOf = (item: XPathItem): string => {
  if (!isNode(item)) return atomText(item);
  if (item.attribute !== null) return item.attribute.value;
  return item.node === null ? item.children.map(textOf).join('') : stringValue(item.node);
};

const numberOf = (item: XPathItem | undefined): number => {
  if (item === undefined) return Number.NaN;
  if (typeof item === 'object' && !isNode(item)) return item.number;
  if (typeof item === 'boolean') return item ? 1 : 0;
  const text = textOf(item).trim();
  return text === '' ? Number.NaN : Number(text);
};

function locatedTree(nodes: readonly XmlNode[]): LocatedNode {
  let order = 0;
  const locate = (kind: LocatedNode['kind'], node: XmlNode | null, attribute: XmlAttribute | null, parent: LocatedNode | null): LocatedNode => {
    const scope = { ...(parent?.scope ?? { xml: 'http://www.w3.org/XML/1998/namespace' }) };
    if (node?.kind === 'element') {
      for (const { name, value } of node.attributes) {
        if (name === 'xmlns') scope[''] = value;
        else if (name.startsWith('xmlns:')) scope[name.slice(6)] = value;
      }
    }
    const located: LocatedNode = { kind, node, attribute, parent, children: [], attributes: [], scope, order: order++ };
    if (node?.kind === 'element') {
      for (const own of node.attributes) if (!/^xmlns(?::|$)/.test(own.name)) located.attributes.push(locate('attribute', null, own, located));
      for (const child of node.children) located.children.push(locate('node', child, null, located));
    }
    return located;
  };
  const document = locate('document', null, null, null);
  for (const node of nodes) document.children.push(locate('node', node, null, document));
  return document;
}

const isDouble = (item: XPathItem): boolean => isNode(item) || typeof item !== 'object' || item.double;

function truth(items: readonly XPathItem[]): boolean {
  const [first] = items;
  if (first === undefined) return false;
  if (isNode(first)) return true;
  if (typeof first === 'object') return first.number !== 0 && !Number.isNaN(first.number);
  return typeof first === 'boolean' ? first : first !== '';
}

function appliedFunction(name: string, values: ReadonlyArray<readonly XPathItem[]>, focus: Focus): XPathItem[] | null {
  const first = values.length === 0 && focus.item !== null ? [focus.item] : values[0] ?? [];
  const text = (index: number): string => (values[index]?.[0] === undefined ? '' : textOf(values[index][0]));
  const own = first[0] === undefined ? '' : textOf(first[0]);
  const nodeName = (): string => { const [node] = first; return node === undefined || !isNode(node) ? '' : node.attribute?.name ?? (node.node?.kind === 'element' ? node.node.name : ''); };
  const rounded = (round: (value: number) => number): XPathItem[] => (first[0] === undefined ? [] : [{ number: round(numberOf(first[0])), double: isDouble(first[0]) }]);
  const numbers = (): number[] => first.map(numberOf);
  const sameKind = (number: number): XPathItem => (first.some(item => isDouble(item)) ? double(number) : integer(number));
  const isText = first.length > 0 && first.every(item => typeof item === 'string');
  switch (name) {
    case 'position': return [integer(focus.position)];
    case 'last': return [integer(focus.size)];
    case 'count': return [integer(first.length)];
    case 'string': case 'data': return name === 'data' ? first.map(textOf) : [own];
    case 'number': return [double(numberOf(first[0]))];
    case 'boolean': return [truth(first)];
    case 'not': return [!truth(first)];
    case 'true': return [true];
    case 'false': return [false];
    case 'exists': return [first.length > 0];
    case 'empty': return [first.length === 0];
    case 'name': return [nodeName()];
    case 'local-name': return [nodeName().replace(/^.*:/, '')];
    case 'namespace-uri': { const [node] = first; return [node !== undefined && isNode(node) ? node.scope[nodeName().includes(':') ? nodeName().split(':')[0] : ''] ?? '' : '']; }
    case 'contains': return [text(0).includes(text(1))];
    case 'starts-with': return [text(0).startsWith(text(1))];
    case 'ends-with': return [text(0).endsWith(text(1))];
    case 'substring-before': return [text(0).includes(text(1)) ? text(0).slice(0, text(0).indexOf(text(1))) : ''];
    case 'substring-after': return [text(0).includes(text(1)) ? text(0).slice(text(0).indexOf(text(1)) + text(1).length) : ''];
    case 'substring': {
      const start = Math.round(numberOf(values[1]?.[0]));
      const end = values[2] === undefined ? Infinity : start + Math.round(numberOf(values[2][0]));
      return [[...text(0)].filter((_character, index) => index + 1 >= start && index + 1 < end).join('')];
    }
    case 'string-length': return [integer([...own].length)];
    case 'normalize-space': return [own.trim().replace(/\s+/g, ' ')];
    case 'upper-case': return [own.toUpperCase()];
    case 'lower-case': return [own.toLowerCase()];
    case 'translate': return [[...text(0)].map(character => { const at = [...text(1)].indexOf(character); return at < 0 ? character : [...text(2)][at] ?? ''; }).join('')];
    case 'concat': return [values.map(value => (value[0] === undefined ? '' : textOf(value[0]))).join('')];
    case 'string-join': return [first.map(textOf).join(text(1))];
    case 'distinct-values': return [...new Set(first.map(textOf))];
    case 'reverse': return [...first].reverse();
    case 'floor': return rounded(Math.floor);
    case 'ceiling': return rounded(Math.ceil);
    case 'round': return rounded(value => Math.floor(value + 0.5));
    case 'abs': return rounded(Math.abs);
    case 'sum': return [first.length === 0 ? integer(0) : sameKind(numbers().reduce((total, value) => total + value, 0))];
    case 'avg': return first.length === 0 ? [] : [sameKind(numbers().reduce((total, value) => total + value, 0) / first.length)];
    case 'max': case 'min': {
      if (first.length === 0) return [];
      const sign = name === 'max' ? 1 : -1;
      if (isText) return [first.map(textOf).reduce((best, value) => ((value > best ? 1 : -1) === sign ? value : best))];
      return [sameKind(name === 'max' ? Math.max(...numbers()) : Math.min(...numbers()))];
    }
    default: return null;
  }
}

export const isXPathFunction = (name: string): boolean => appliedFunction(name, [[], [], []], { item: null, position: 1, size: 1, variables: new Map() }) !== null;

export class XPathEvaluation {
  constructor(private readonly surroundings: XPathSurroundings) {}

  valuesOf(expression: XPathExpression): XPathValue[] {
    const { variables } = this.surroundings;
    const known = new Map<string, readonly XPathItem[]>([...variables].map(([name, value]) => [name, typeof value === 'object' ? [locatedTree(value)] : [typeof value === 'number' ? integer(value) : value]]));
    const items = this.evaluate(expression, { item: this.startingPoint(), position: 1, size: 1, variables: known });
    return items.flatMap((item): XPathValue[] => {
      if (!isNode(item)) return [{ atom: item }];
      if (item.attribute !== null) return [{ attribute: item.attribute }];
      return item.node === null ? item.children.map(child => ({ node: this.selfContained(child) })) : [{ node: this.selfContained(item) }];
    });
  }

  private startingPoint(): LocatedNode | null {
    const { context, item } = this.surroundings;
    if (context === null) return null;
    const document = locatedTree(context);
    return item === true ? document.children[0] ?? null : document;
  }

  private selfContained(item: LocatedNode): XmlNode {
    const node = item.node!;
    if (node.kind !== 'element') return node;
    const prefix = node.name.includes(':') ? node.name.split(':')[0] : '';
    const declared = prefix === '' ? 'xmlns' : `xmlns:${prefix}`;
    if (item.scope[prefix] === undefined || node.attributes.some(({ name }) => name === declared)) return node;
    return { ...node, attributes: [{ name: declared, value: item.scope[prefix] }, ...node.attributes] };
  }

  private evaluate(expression: XPathExpression, focus: Focus): XPathItem[] {
    switch (expression.kind) {
      case 'number': return [{ number: expression.value, double: expression.double }];
      case 'string': return [expression.value];
      case 'variable': {
        const value = focus.variables.get(expression.name);
        if (value === undefined) throw new XPathFaultFound({ fault: 'UNKNOWN_VARIABLE', name: expression.name });
        return [...value];
      }
      case 'context': return [this.contextItem(focus)];
      case 'root': {
        let node = this.contextItem(focus);
        if (!isNode(node)) throw new XPathFaultFound({ fault: 'NOT_A_NODE' });
        while (node.parent !== null) node = node.parent;
        return [node];
      }
      case 'sequence': return expression.items.flatMap(item => this.evaluate(item, focus));
      case 'negative': {
        const [value] = this.evaluate(expression.value, focus);
        return value === undefined ? [] : [{ number: -numberOf(value), double: isDouble(value) }];
      }
      case 'if': return this.evaluate(truth(this.evaluate(expression.test, focus)) ? expression.then : expression.otherwise, focus);
      case 'filter': return this.filtered(this.evaluate(expression.value, focus), expression.predicates, focus);
      case 'path': return expression.steps.reduce((items, step) => this.stepped(items, step, focus), this.evaluate(expression.from, focus));
      case 'operation': return this.operation(expression.operator, expression.left, expression.right, focus);
      case 'flwor': return this.flwor(expression, focus);
      case 'constructor': return [locatedTree([this.constructed(expression, focus)]).children[0]];
      case 'call': return this.call(expression.name, expression.args, focus);
    }
  }

  private contextItem(focus: Focus): XPathItem {
    if (focus.item === null) throw new XPathFaultFound({ fault: 'NO_CONTEXT' });
    return focus.item;
  }

  private filtered(items: readonly XPathItem[], predicates: readonly XPathExpression[], focus: Focus): XPathItem[] {
    return predicates.reduce<XPathItem[]>((kept, predicate) => kept.filter((item, index) => {
      const outcome = this.evaluate(predicate, { ...focus, item, position: index + 1, size: kept.length });
      const [first] = outcome;
      return outcome.length === 1 && typeof first === 'object' && !isNode(first) ? first.number === index + 1 : truth(outcome);
    }), [...items]);
  }

  private along(node: LocatedNode, axis: XPathStep['axis']): LocatedNode[] {
    const below = (from: LocatedNode): LocatedNode[] => from.children.flatMap(child => [child, ...below(child)]);
    const above = (from: LocatedNode): LocatedNode[] => (from.parent === null ? [] : [from.parent, ...above(from.parent)]);
    const siblings = node.parent?.children ?? [];
    switch (axis) {
      case 'child': return node.children;
      case 'attribute': return node.attributes;
      case 'self': return [node];
      case 'parent': return node.parent === null ? [] : [node.parent];
      case 'descendant': return below(node);
      case 'descendant-or-self': return [node, ...below(node)];
      case 'ancestor': return above(node);
      case 'following-sibling': return siblings.filter(sibling => sibling.order > node.order);
      case 'preceding-sibling': return siblings.filter(sibling => sibling.order < node.order).reverse();
    }
  }

  private passes(node: LocatedNode, test: XPathTest, axis: XPathStep['axis']): boolean {
    if (test.kind === 'node') return true;
    if (test.kind !== 'name') return node.node?.kind === (test.kind === 'processing-instruction' ? 'instruction' : test.kind);
    const named = axis === 'attribute' ? node.attribute : node.node?.kind === 'element' ? node.node : null;
    if (named === null) return false;
    const [prefix, local] = named.name.includes(':') ? named.name.split(':') : ['', named.name];
    if (test.name !== '*' && test.name !== local) return false;
    if (test.name === '*' && test.prefix === null) return true;
    const uri = prefix === '' && axis === 'attribute' ? undefined : node.scope[prefix];
    const wanted = test.prefix === null ? (axis === 'attribute' ? undefined : this.surroundings.namespaces['']) : this.surroundings.namespaces[test.prefix] ?? node.scope[test.prefix];
    if (test.prefix !== null && wanted === undefined) throw new XPathFaultFound({ fault: 'UNKNOWN_PREFIX', name: test.prefix });
    return uri === wanted;
  }

  private stepped(items: readonly XPathItem[], step: XPathStep, focus: Focus): XPathItem[] {
    const reached = new Set<LocatedNode>();
    for (const item of items) {
      if (!isNode(item)) throw new XPathFaultFound({ fault: 'NOT_A_NODE' });
      const candidates = this.along(item, step.axis).filter(node => this.passes(node, step.test, step.axis));
      for (const node of this.filtered(candidates, step.predicates, focus)) reached.add(node as LocatedNode);
    }
    return items.length > 1 || step.axis === 'ancestor' || step.axis === 'preceding-sibling' ? [...reached].sort((left, right) => left.order - right.order) : [...reached];
  }

  private operation(operator: string, left: XPathExpression, right: XPathExpression, focus: Focus): XPathItem[] {
    if (operator === 'or') return [truth(this.evaluate(left, focus)) || truth(this.evaluate(right, focus))];
    if (operator === 'and') return [truth(this.evaluate(left, focus)) && truth(this.evaluate(right, focus))];
    const lefts = this.evaluate(left, focus);
    const rights = this.evaluate(right, focus);
    if (operator === '|' || operator === 'union') return [...new Set([...lefts, ...rights])].sort((one, other) => (one as LocatedNode).order - (other as LocatedNode).order);
    if (operator === 'to') {
      const [from, to] = [numberOf(lefts[0]), numberOf(rights[0])];
      return Array.from({ length: Math.max(0, to - from + 1) }, (_unused, index) => integer(from + index));
    }
    const comparison = this.comparison(operator);
    if (comparison !== null) return [lefts.some(one => rights.some(other => comparison(this.compared(one, other))))];
    if (lefts.length === 0 || rights.length === 0) return [];
    const [one, other] = [numberOf(lefts[0]), numberOf(rights[0])];
    const inDouble = isDouble(lefts[0]) || isDouble(rights[0]);
    const result = operator === '+' ? one + other : operator === '-' ? one - other : operator === '*' ? one * other : operator === 'mod' ? one % other : one / other;
    return [{ number: operator === 'idiv' ? Math.trunc(result) : result, double: inDouble }];
  }

  private comparison(operator: string): ((order: number) => boolean) | null {
    switch (operator) {
      case '=': case 'eq': return order => order === 0;
      case '!=': case 'ne': return order => order !== 0;
      case '<': case 'lt': return order => order < 0;
      case '<=': case 'le': return order => order <= 0;
      case '>': case 'gt': return order => order > 0;
      case '>=': case 'ge': return order => order >= 0;
      default: return null;
    }
  }

  private compared(left: XPathItem, right: XPathItem): number {
    const numeric = [left, right].some(item => typeof item === 'object' && !isNode(item));
    if (numeric) return numberOf(left) - numberOf(right);
    const [one, other] = [textOf(left), textOf(right)];
    return one < other ? -1 : one > other ? 1 : 0;
  }

  private flwor(expression: Extract<XPathExpression, { kind: 'flwor' }>, focus: Focus): XPathItem[] {
    let tuples: Focus[] = [focus];
    for (const binding of expression.bindings) {
      tuples = tuples.flatMap(tuple => {
        const value = this.evaluate(binding.value, tuple);
        if (binding.clause === 'let') return [{ ...tuple, variables: new Map([...tuple.variables, [binding.variable, value]]) }];
        return value.map((item, index) => ({
          ...tuple, variables: new Map<string, readonly XPathItem[]>([...tuple.variables, [binding.variable, [item]], ...(binding.at === undefined ? [] : [[binding.at, [integer(index + 1)]] as const])]),
        }));
      });
    }
    const { where } = expression;
    if (where !== null) tuples = tuples.filter(tuple => truth(this.evaluate(where, tuple)));
    if (expression.order.length > 0) {
      const keyed = tuples.map(tuple => ({ tuple, keys: expression.order.map(({ key }) => this.evaluate(key, tuple)[0]) }));
      keyed.sort((one, other) => {
        for (const [index, { descending }] of expression.order.entries()) {
          const [left, right] = [one.keys[index], other.keys[index]];
          const order = left === undefined ? (right === undefined ? 0 : -1) : right === undefined ? 1 : this.compared(left, right);
          if (order !== 0) return descending ? -order : order;
        }
        return 0;
      });
      tuples = keyed.map(({ tuple }) => tuple);
    }
    return tuples.flatMap(tuple => this.evaluate(expression.result, tuple));
  }

  private constructed(expression: XPathConstructor, focus: Focus): XmlElement {
    const attributes: XmlAttribute[] = expression.attributes.map(({ name, content }) => ({ name, value: content.map(part => this.contentText(part, focus)).join('') }));
    const children: XmlNode[] = [];
    for (const part of expression.content) {
      if ('text' in part) children.push({ kind: 'text', text: part.text });
      else if ('element' in part) children.push(this.constructed(part.element, focus));
      else {
        let atoms: string[] = [];
        const flush = (): void => { if (atoms.length > 0) children.push({ kind: 'text', text: atoms.join(' ') }); atoms = []; };
        for (const item of this.evaluate(part.value, focus)) {
          if (!isNode(item)) atoms.push(atomText(item));
          else if (item.attribute !== null) attributes.push(item.attribute);
          else { flush(); children.push(...(item.node === null ? item.children.map(child => child.node!) : [item.node])); }
        }
        flush();
      }
    }
    return { kind: 'element', name: expression.name, attributes, children, built: true };
  }

  private contentText(part: XPathContent, focus: Focus): string {
    if ('text' in part) return part.text;
    return 'element' in part ? stringValue(this.constructed(part.element, focus)) : this.evaluate(part.value, focus).map(textOf).join(' ');
  }

  private call(name: string, args: readonly XPathExpression[], focus: Focus): XPathItem[] {
    const applied = appliedFunction(name, args.map(argument => this.evaluate(argument, focus)), focus);
    if (applied === null) throw new XPathFaultFound({ fault: 'UNKNOWN_FUNCTION', name });
    return applied;
  }
}
