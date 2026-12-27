export interface XmlAttribute { readonly name: string; readonly value: string }
export interface XmlElement { readonly kind: 'element'; readonly name: string; readonly attributes: readonly XmlAttribute[]; readonly children: readonly XmlNode[]; readonly built?: true }
export interface XmlText { readonly kind: 'text'; readonly text: string; readonly literal?: 'CDATA' }
export interface XmlComment { readonly kind: 'comment'; readonly text: string }
export interface XmlInstruction { readonly kind: 'instruction'; readonly target: string; readonly text: string }
export type XmlNode = XmlElement | XmlText | XmlComment | XmlInstruction;

export const escapedText = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

const NAMED: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

const unescaped = (text: string): string => text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (_whole, name: string) => {
  if (name[0] !== '#') {
    if (NAMED[name] === undefined) throw new XmlFaultFound({ fault: 'UNKNOWN_ENTITY', name });
    return NAMED[name];
  }
  return String.fromCodePoint(/^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1)));
});

function openingTag(element: XmlElement): string {
  return `${element.name}${element.attributes.map(({ name, value }) => ` ${name}="${escapedText(value)}"`).join('')}`;
}

function lineOf(node: XmlNode): string {
  switch (node.kind) {
    case 'text': return node.literal === 'CDATA' ? `<![CDATA[${node.text}]]>` : escapedText(node.text);
    case 'comment': return `<!--${node.text}-->`;
    case 'instruction': return `<?${node.target} ${node.text}?>`;
    case 'element': return node.children.length === 0 ? `<${openingTag(node)}/>` : `<${openingTag(node)}>${compactXml(node.children)}</${node.name}>`;
  }
}

export const compactXml = (nodes: readonly XmlNode[]): string => nodes.map(lineOf).join('');

const holdsPlainText = (node: XmlElement): boolean => node.children.some(child => child.kind === 'text' && child.literal !== 'CDATA') || node.children.every(child => child.kind === 'text');

const breaksLine = (node: XmlNode | undefined): boolean => node?.kind !== 'text';

function indented(node: XmlNode, depth: number, step: number, following?: XmlNode): string {
  const end = breaksLine(following) ? '\n' : '';
  if (node.kind === 'text') return `${lineOf(node)}${end}`;
  const margin = ' '.repeat(depth * step);
  if (node.kind !== 'element' || holdsPlainText(node)) return `${margin}${lineOf(node)}${end}`;
  return `${margin}<${openingTag(node)}>\n${node.children.map((child, index) => indented(child, depth + 1, step, node.children[index + 1])).join('')}${margin}</${node.name}>${end}`;
}

export const indentedXml = (nodes: readonly XmlNode[], step = 2): string => nodes.map(node => (node.kind === 'text' ? lineOf(node) : indented(node, 0, step))).join('');

export const builtXml = (node: XmlNode): string => {
  if (node.kind !== 'element') return lineOf(node);
  if (node.built !== true) return indented(node, 0, 0);
  return `<${openingTag(node)}>${node.children.map(builtXml).join('')}</${node.name}>`;
};

export function stringValue(node: XmlNode): string {
  return node.kind === 'element' ? node.children.map(stringValue).join('') : node.kind === 'text' ? node.text : '';
}

export type XmlFault =
  | { readonly fault: 'END_OF_FILE' | 'UNQUOTED_ATTRIBUTE' | 'EXTRA_DATA' }
  | { readonly fault: 'MISMATCH'; readonly end: string; readonly start: string; readonly line: number }
  | { readonly fault: 'NOT_A_TAG'; readonly found: string; readonly line: number }
  | { readonly fault: 'REPEATED_ATTRIBUTE' | 'UNKNOWN_ENTITY'; readonly name: string };

export class XmlFaultFound extends Error {
  constructor(readonly detail: XmlFault) { super(detail.fault); }
}

const TOKEN = /<!--([\s\S]*?)-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?([^\s?]+)\s*([\s\S]*?)\?>|<!DOCTYPE[^>]*>|<\/\s*([^\s>]+)\s*>|<([^\s/>!?=]+)((?:\s+[^\s=>/]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
const ATTRIBUTE = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const UNQUOTED = /<[^\s/>!?=]+(?:\s+[^\s=>/]+\s*=\s*(?:"[^"]*"|'[^']*'))*\s+[^\s=>/]+\s*=\s*[^\s"']/y;

export interface ParsedXml { readonly declaration: string | null; readonly nodes: readonly XmlNode[] }

function attributesOf(written: string): XmlAttribute[] {
  const attributes: XmlAttribute[] = [];
  for (const [, name, double, single] of written.matchAll(ATTRIBUTE)) {
    if (attributes.some(attribute => attribute.name === name)) throw new XmlFaultFound({ fault: 'REPEATED_ATTRIBUTE', name });
    attributes.push({ name, value: unescaped(double ?? single) });
  }
  return attributes;
}

export function parseXml(source: string, form: 'DOCUMENT' | 'CONTENT'): ParsedXml {
  const root: XmlNode[] = [];
  const open: Array<{ element: XmlElement; children: XmlNode[] }> = [];
  let declaration: string | null = null;
  let at = 0;
  const lineAt = (offset: number): number => source.slice(0, offset).split('\n').length;
  const put = (node: XmlNode): void => {
    if (open.length > 0) { open[open.length - 1].children.push(node); return; }
    const outside = node.kind === 'text' && node.text.trim() === '';
    if (form === 'DOCUMENT' && !outside && (node.kind === 'element' || node.kind === 'text')) {
      if (root.some(({ kind }) => kind === 'element')) throw new XmlFaultFound({ fault: 'EXTRA_DATA' });
      if (node.kind === 'text') throw new XmlFaultFound({ fault: 'NOT_A_TAG', found: node.text.trimStart()[0], line: lineAt(at - 1) });
    }
    if (form === 'CONTENT' || !outside) root.push(node);
  };
  for (const found of source.matchAll(TOKEN)) {
    if (found.index !== at) break;
    at += found[0].length;
    const [whole, comment, cdata, target, instruction, closing, opening, attributes, empty, text] = found;
    if (comment !== undefined) put({ kind: 'comment', text: comment });
    else if (cdata !== undefined) put({ kind: 'text', text: cdata, literal: 'CDATA' });
    else if (target === 'xml') declaration = whole;
    else if (target !== undefined) put({ kind: 'instruction', target, text: instruction });
    else if (closing !== undefined) {
      const ended = open.pop();
      if (ended?.element.name !== closing) throw new XmlFaultFound({ fault: 'MISMATCH', end: closing, start: ended?.element.name ?? '', line: lineAt(found.index) });
      put({ ...ended.element, children: withoutLayout(ended.children) });
    } else if (opening !== undefined) {
      const element: XmlElement = { kind: 'element', name: opening, attributes: attributesOf(attributes ?? ''), children: [] };
      if (empty === '/') put(element); else open.push({ element, children: [] });
    } else if (text !== undefined) put({ kind: 'text', text: unescaped(text) });
  }
  if (at !== source.length) {
    UNQUOTED.lastIndex = at;
    throw new XmlFaultFound({ fault: UNQUOTED.test(source) ? 'UNQUOTED_ATTRIBUTE' : 'END_OF_FILE' });
  }
  if (open.length > 0 || (form === 'DOCUMENT' && !root.some(({ kind }) => kind === 'element'))) {
    throw new XmlFaultFound(form === 'CONTENT' ? { fault: 'MISMATCH', end: 'DummyFragment', start: open[open.length - 1].element.name, line: lineAt(source.length) } : { fault: 'END_OF_FILE' });
  }
  return { declaration, nodes: withoutLayout(root) };
}

const withoutLayout = (children: readonly XmlNode[]): XmlNode[] => children.filter(child => child.kind !== 'text' || child.literal === 'CDATA' || child.text.trim() !== '');
