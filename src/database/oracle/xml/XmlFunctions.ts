import type { CellValue } from '../../engine/storage/BaseStorage';
import type { FunctionCallExpr } from '../../engine/parser/ASTNode';
import { parseOracleType, type ColumnDataType } from '../../engine/catalog/DataType';
import { LPX_ERRORS, ORACLE_ERRORS, oracleError } from '../OracleConfig';
import { backtraceLine } from '../plsql/PlsqlException';
import { oracleFailure } from '../OracleFailure';
import { rawCell } from '../functions/RawValue';
import { numberText } from '../functions/numberFormatModel';
import { atomText, doubleText, XPathEvaluation, XPathFaultFound, type XPathSurroundings, type XPathValue } from './XPathEvaluation';
import { XPathReader, XPathSyntaxFault, type XPathExpression } from './XPathSyntax';
import { builtXml, compactXml, escapedText, indentedXml, parseXml, stringValue, XmlFaultFound, type ParsedXml, type XmlElement, type XmlNode } from './XmlNode';

export type XmlEntry = 'CONSTRUCTOR' | 'BLOCK' | 'ASSIGNED_CONSTRUCTOR' | 'TEXT';

export const XML_TYPED_CALLS: ReadonlySet<string> = new Set([
  'XMLTYPE', 'XMLELEMENT', 'XMLFOREST', 'XMLCOLATTVAL', 'XMLAGG', 'SYS_XMLAGG', 'XMLCONCAT', 'XMLPARSE', 'XMLCOMMENT', 'XMLPI', 'XMLROOT', 'XMLCDATA', 'XMLQUERY',
  'UPDATEXML', 'DELETEXML', 'INSERTCHILDXML', 'APPENDCHILDXML', 'XMLTYPE.EXTRACT',
]);
export const XML_CALLS: ReadonlySet<string> = new Set([
  'XMLSEQUENCE',
  ...XML_TYPED_CALLS, 'XMLSERIALIZE', 'XMLCAST', 'XMLEXISTS', 'EXTRACTVALUE', 'XMLISVALID', 'XMLTYPE.EXISTSNODE', 'XMLTYPE.GETSTRINGVAL', 'XMLTYPE.GETCLOBVAL', 'XMLTYPE.GETNUMBERVAL',
  'XMLTYPE.GETROOTELEMENT', 'XMLTYPE.ISFRAGMENT',
]);

export const XML_METHODS: ReadonlySet<string> = new Set(['EXTRACT', 'EXISTSNODE', 'GETSTRINGVAL', 'GETCLOBVAL', 'GETNUMBERVAL', 'GETROOTELEMENT', 'ISFRAGMENT']);
export const xmlMethod = (name: string): string => `XMLTYPE.${name}`;

const PLAIN_DECLARATION = '<?xml version="1.0"?>';
export const AGGREGATED_XML = 'XMLAGG';
const isXml = (type: ColumnDataType): boolean => type.baseType === 'XMLTYPE';

function lpxLine(error: XmlFaultFound): string {
  const { detail } = error;
  switch (detail.fault) {
    case 'END_OF_FILE': return LPX_ERRORS.LPX_00007;
    case 'UNQUOTED_ATTRIBUTE': return LPX_ERRORS.LPX_00243;
    case 'EXTRA_DATA': return LPX_ERRORS.LPX_00245;
    case 'MISMATCH': return oracleError(LPX_ERRORS.LPX_00225, detail.end, detail.start);
    case 'NOT_A_TAG': return oracleError(LPX_ERRORS.LPX_00210, detail.found);
    case 'REPEATED_ATTRIBUTE': return oracleError(LPX_ERRORS.LPX_00224, detail.name);
    case 'UNKNOWN_ENTITY': return oracleError(LPX_ERRORS.LPX_00118, detail.name);
  }
}

function xmlFailure(error: XmlFaultFound, entry: XmlEntry): Error {
  const { detail } = error;
  const line = 'line' in detail ? detail.line : 1;
  const atEnd = detail.fault === 'END_OF_FILE';
  if (entry === 'ASSIGNED_CONSTRUCTOR') {
    const where = atEnd ? '' : `\n${oracleError(LPX_ERRORS.IN_STREAM, String(line))}\n`;
    return oracleFailure(`${ORACLE_ERRORS.ORA_64464}\n${ORACLE_ERRORS.ORA_19202}${where}${lpxLine(error)}`);
  }
  const lines = [ORACLE_ERRORS.ORA_31011, atEnd ? ORACLE_ERRORS.ORA_19202 : oracleError(ORACLE_ERRORS.ORA_19213, String(line)), lpxLine(error)];
  return oracleFailure([...lines, ...framesOf(entry)].join('\n'));
}

const framesOf = (entry: XmlEntry): string[] => [...(entry === 'CONSTRUCTOR' || entry === 'BLOCK' ? [backtraceLine('SYS.XMLTYPE', 310)] : []), ...(entry === 'CONSTRUCTOR' ? [backtraceLine(null, 1)] : [])];

function parsed(text: string, form: 'DOCUMENT' | 'CONTENT', entry: XmlEntry): ParsedXml {
  try {
    return parseXml(text, form);
  } catch (error) {
    throw error instanceof XmlFaultFound ? xmlFailure(error, entry) : error;
  }
}

function printed({ declaration, nodes }: ParsedXml, step = 2): string {
  const encoded = declaration?.replace(/encoding\s*=\s*(["'])[^"']*\1/, 'encoding="UTF-8"');
  return `${encoded === undefined ? '' : `${encoded}\n`}${indentedXml(nodes, step)}`;
}

export function xmlDocument(text: string, entry: XmlEntry): string {
  if (text.trim() === '') throw oracleFailure([ORACLE_ERRORS.ORA_19032, ...framesOf(entry)].join('\n'));
  return printed(parsed(text, 'DOCUMENT', entry));
}

export const KEPT_AS_WRITTEN: ReadonlySet<string> = new Set(['XMLTYPE', 'XMLPARSE']);

export const displayedXml = (text: string): string => printed(parsed(text, 'CONTENT', 'TEXT'));

const nodesOf = (value: CellValue): readonly XmlNode[] => parsed(String(value), 'CONTENT', 'TEXT').nodes;

export function xmlScalarText(value: CellValue, type: ColumnDataType): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return type.name === 'BINARY_DOUBLE' || type.name === 'BINARY_FLOAT' ? doubleText(value) : numberText(value);
  const text = value instanceof Date ? value.toISOString().slice(0, 19).replace('T', ' ') : String(value);
  if (type.baseType === 'DATE') return text.slice(0, 10);
  if (!/^TIMESTAMP/.test(type.name)) return text;
  const moment = /^(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d:\d\d)(?:\.(\d+))?\s*(\S.*)?$/.exec(text);
  if (moment === null) return text;
  const digits = type.precision ?? 6;
  return `${moment[1]}T${moment[2]}${digits === 0 ? '' : `.${(moment[3] ?? '').padEnd(digits, '0').slice(0, digits)}`}${moment[4] ?? ''}`;
}

const contentText = (value: CellValue, type: ColumnDataType): string => (value !== null && isXml(type) ? (type.name === AGGREGATED_XML ? String(value) : String(value).replace(/\n +(?=<)/g, '\n')) : escapedText(xmlScalarText(value, type)));

export function xpathOf(text: string): XPathExpression {
  try {
    return XPathReader.read(text);
  } catch (error) {
    if (!(error instanceof XPathSyntaxFault)) throw error;
    throw oracleFailure([ORACLE_ERRORS.ORA_31011, ORACLE_ERRORS.ORA_19202, oracleError(LPX_ERRORS.LPX_00601, text)].join('\n'));
  }
}

export function queriedValues(query: XPathExpression, surroundings: XPathSurroundings): XPathValue[] {
  try {
    return new XPathEvaluation(surroundings).valuesOf(query);
  } catch (error) {
    if (!(error instanceof XPathFaultFound)) throw error;
    const { detail } = error;
    switch (detail.fault) {
      case 'UNKNOWN_FUNCTION': throw oracleFailure(ORACLE_ERRORS.ORA_19237, detail.name);
      case 'UNKNOWN_VARIABLE': throw oracleFailure(ORACLE_ERRORS.ORA_19228, detail.name, '');
      case 'UNKNOWN_PREFIX': throw oracleFailure([ORACLE_ERRORS.ORA_31011, ORACLE_ERRORS.ORA_19202, oracleError(LPX_ERRORS.LPX_00601, detail.name)].join('\n'));
      default: throw oracleFailure(ORACLE_ERRORS.ORA_19228, '.', '');
    }
  }
}

export function passedValues(names: ReadonlyArray<string | null>, values: readonly CellValue[], types: readonly ColumnDataType[], namespaces: Readonly<Record<string, string>> = {}): XPathSurroundings {
  const variables = new Map<string, readonly XmlNode[] | string | number>();
  let context: readonly XmlNode[] | null = null;
  names.forEach((name, index) => {
    const value = values[index];
    const nodes = value === null ? [] : isXml(types[index]) ? nodesOf(value) : null;
    if (name === null) context = nodes ?? [{ kind: 'text', text: xmlScalarText(value, types[index]) }];
    else variables.set(name, nodes ?? (typeof value === 'number' ? value : String(value)));
  });
  return { context, variables, namespaces };
}

export function valueText(value: XPathValue): string {
  return 'atom' in value ? atomText(value.atom) : 'attribute' in value ? value.attribute.value : stringValue(value.node);
}

const isSourceNode = (value: XPathValue): boolean => 'node' in value && !(value.node.kind === 'element' && value.node.built === true);

export function serializedValues(values: readonly XPathValue[]): string | null {
  if (values.length === 0) return null;
  if (values.every(isSourceNode)) return indentedXml(values.map(value => (value as { node: XmlNode }).node));
  return values.map((value, index) => {
    if (!('node' in value)) return `${index > 0 && 'atom' in value ? ' ' : ''}${escapedText(valueText(value))}`;
    const { node } = value;
    return node.kind === 'element' && node.children.length === 0 ? compactXml([node]) : builtXml(node).replace(/\n$/, '');
  }).join('');
}

function namespacesIn(text: CellValue | undefined): Record<string, string> {
  const declared: Record<string, string> = {};
  for (const [, prefix, uri] of String(text ?? '').matchAll(/xmlns(?::([^\s=]+))?\s*=\s*"([^"]*)"/g)) declared[prefix ?? ''] = uri;
  return declared;
}

const selected = (document: CellValue, path: CellValue, namespaces?: CellValue): XPathValue[] =>
  queriedValues(xpathOf(String(path)), { context: nodesOf(document), variables: new Map(), namespaces: namespacesIn(namespaces) });

type NodeEdit = (node: XmlNode) => readonly XmlNode[];

function edited(document: CellValue, path: CellValue, edit: NodeEdit): string {
  const { declaration, nodes } = parsed(String(document), 'CONTENT', 'TEXT');
  const targets = new Set(queriedValues(xpathOf(String(path)), { context: nodes, variables: new Map(), namespaces: {} }).map(value => ('node' in value ? value.node : 'attribute' in value ? value.attribute : null)));
  const rewritten = (node: XmlNode): readonly XmlNode[] => {
    if (targets.has(node)) return edit(node);
    if (node.kind !== 'element') return [node];
    const attributes = node.attributes.flatMap(attribute => (targets.has(attribute) ? edit({ kind: 'text', text: attribute.value }).map(value => ({ name: attribute.name, value: stringValue(value) })) : [attribute]));
    return [{ ...node, attributes, children: node.children.flatMap(rewritten) }];
  };
  return printed({ declaration, nodes: nodes.flatMap(rewritten) });
}

const withChildren = (added: readonly XmlNode[]): NodeEdit => node => (node.kind === 'element' ? [{ ...node, children: [...node.children, ...added] } satisfies XmlElement] : [node]);

function extractedValue(document: CellValue, path: CellValue, namespaces?: CellValue): string | null {
  const values = selected(document, path, namespaces);
  if (values.length === 0) return null;
  const [value] = values;
  if (values.length > 1 || ('node' in value && value.node.kind === 'element' && value.node.children.some(child => child.kind === 'element'))) throw oracleFailure(ORACLE_ERRORS.ORA_19025);
  return valueText(value) || null;
}

const wrapped = (name: string, value: CellValue, type: ColumnDataType): string => `<${name}>${contentText(value, type)}</${name}>`;

export function xmlAggregate(name: string, values: readonly CellValue[], type: ColumnDataType): string | null {
  if (!isXml(type)) throw oracleFailure(ORACLE_ERRORS.ORA_06553, name === 'XMLAGG' ? 'SYS_IXMLAGG' : name);
  const present = values.filter(value => value !== null);
  if (present.length === 0) return null;
  if (name === 'XMLAGG') return present.map((value, index) => (index < present.length - 1 ? String(value).replace(/\n$/, '') : String(value))).join('');
  return `${PLAIN_DECLARATION}\n${indentedXml([{ kind: 'element', name: 'ROWSET', attributes: [], children: present.flatMap(nodesOf) }])}`;
}

export function xmlCall(expr: FunctionCallExpr, args: readonly CellValue[], types: readonly ColumnDataType[], entry: XmlEntry): CellValue {
  const { name, xml = {} } = expr;
  const [first, second] = args;
  switch (name) {
    case 'XMLTYPE': {
      if (expr.args[0]?.type === 'Literal' && expr.args[0].dataType === 'null' && expr.args[0].emptyString !== true) throw oracleFailure(ORACLE_ERRORS.ORA_06553_XMLTYPE);
      xmlDocument(String(first ?? ''), entry);
      return first;
    }
    case 'XMLELEMENT': {
      const attributes = xml.attributes ?? [];
      const content = args.slice(1 + attributes.length);
      const aliased = xml.names?.find(alias => alias !== null);
      if (aliased !== undefined) throw oracleFailure(ORACLE_ERRORS.ORA_19207, String(aliased));
      const written = attributes.map((attribute, index) => (args[index + 1] === null ? '' : ` ${attribute}="${escapedText(xmlScalarText(args[index + 1], types[index + 1]))}"`));
      return `<${first}${written.join('')}>${content.map((value, index) => contentText(value, types[1 + attributes.length + index])).join('')}</${first}>`;
    }
    case 'XMLFOREST': return args.map((value, index) => (value === null ? '' : wrapped(String(xml.names?.[index]), value, types[index]))).join('') || null;
    case 'XMLCOLATTVAL': return args.map((value, index) => `<column name = "${xml.names?.[index]}">${contentText(value, types[index])}</column>`).join('');
    case 'XMLSEQUENCE': return `XMLSEQUENCETYPE(${nodesOf(first).map(node => `XMLTYPE(${indentedXml([node])})`).join(', ')})`;
    case 'XMLCONCAT': {
      if (types.some((type, index) => args[index] !== null && !isXml(type))) throw oracleFailure(ORACLE_ERRORS.ORA_00932, '-', '-');
      return args.filter(value => value !== null).join('') || null;
    }
    case 'XMLCOMMENT': {
      if (first === null) return null;
      if (String(first).includes('--')) throw oracleFailure(ORACLE_ERRORS.ORA_19041);
      return `<!--${first}-->`;
    }
    case 'XMLCDATA': return first === null ? null : `<![CDATA[${first}]]>`;
    case 'XMLPI': {
      if (/^xml$/i.test(String(first))) throw oracleFailure(ORACLE_ERRORS.ORA_19042, String(first));
      return `<?${first} ${second ?? ''}?>`;
    }
    case 'XMLROOT': return first === null ? null : `<?xml version="${second ?? '1.0'}"${xml.standalone === undefined ? '' : ` standalone="${xml.standalone}"`}?>\n${indentedXml(nodesOf(first))}`;
    case 'XMLPARSE': {
      if (first !== null) parsed(String(first), xml.form ?? 'DOCUMENT', 'TEXT');
      return first;
    }
    case 'XMLSERIALIZE': return serialized(expr, first);
    case 'XMLISVALID': return first === null ? null : 0;
    case 'XMLQUERY': return serializedValues(queriedValues(xml.query!, passedValues(xml.names ?? [], args, types)));
    case 'XMLEXISTS': return args.length > 0 && args[0] === null ? false : queriedValues(xml.query!, passedValues(xml.names ?? [], args, types)).length > 0;
    case 'EXTRACTVALUE': {
      if (first !== null && !isXml(types[0])) throw oracleFailure(ORACLE_ERRORS.ORA_00932, '-', '-');
      return first === null ? null : extractedValue(first, second, args[2]);
    }
    case 'XMLTYPE.EXTRACT': return first === null ? null : serializedValues(selected(first, second, args[2]));
    case 'XMLTYPE.EXISTSNODE': return first === null ? null : selected(first, second, args[2]).length > 0 ? 1 : 0;
    case 'XMLTYPE.GETSTRINGVAL':
    case 'XMLTYPE.GETCLOBVAL': return first;
    case 'XMLTYPE.GETNUMBERVAL': return first === null ? null : Number(nodesOf(first).map(stringValue).join(''));
    case 'XMLTYPE.GETROOTELEMENT': return first === null ? null : nodesOf(first).find((node): node is XmlElement => node.kind === 'element')?.name.replace(/^.*:/, '') ?? null;
    case 'XMLTYPE.ISFRAGMENT': return first === null ? null : nodesOf(first).filter(node => node.kind === 'element').length === 1 ? 0 : 1;
    case 'UPDATEXML': {
      let document = first;
      for (let index = 1; index + 1 < args.length; index += 2) {
        const replacement = args[index + 1];
        const typed = types[index + 1];
        document = document === null ? null : edited(document, args[index], node => {
          if (replacement !== null && isXml(typed)) return nodesOf(replacement);
          const text: readonly XmlNode[] = replacement === null ? [] : [{ kind: 'text', text: xmlScalarText(replacement, typed) }];
          return node.kind === 'element' ? [{ ...node, children: text }] : text;
        });
      }
      return document;
    }
    case 'DELETEXML': return first === null ? null : edited(first, second, () => []);
    case 'INSERTCHILDXML': return first === null ? null : edited(first, second, node => (String(args[2]).startsWith('@') && node.kind === 'element'
      ? [{ ...node, attributes: [...node.attributes, { name: String(args[2]).slice(1), value: String(args[3] ?? '') }] }]
      : withChildren(nodesOf(args[3]))(node)));
    case 'APPENDCHILDXML': return first === null ? null : edited(first, second, withChildren(nodesOf(args[2])));
    default: return null;
  }
}

function serialized(expr: FunctionCallExpr, value: CellValue): CellValue {
  if (value === null) return null;
  const { indent, encoding, version, targetType } = expr.xml!;
  const prolog = version === undefined && encoding === undefined ? '' : `<?xml version="${version ?? '1.0'}"${encoding === undefined ? '' : ` encoding="${encoding}"`}?>\n`;
  const { declaration, nodes } = indent === undefined && prolog === '' ? { declaration: null, nodes: [] } : parsed(String(value), 'CONTENT', 'TEXT');
  const body = indent === 0 ? `${declaration ?? ''}${compactXml(nodes)}` : indent === undefined && prolog === '' ? String(value) : indentedXml(nodes, indent);
  const text = `${prolog}${body}`;
  if (targetType?.name.toUpperCase() === 'BLOB') return rawCell([...new TextEncoder().encode(text)].map(byte => byte.toString(16).toUpperCase().padStart(2, '0')).join(''));
  const limit = targetType?.precision;
  if (limit !== undefined && /CHAR/i.test(targetType!.name) && text.length > limit) throw oracleFailure(ORACLE_ERRORS.ORA_19044);
  return text;
}

export const stringValueOf = (xml: string): string => nodesOf(xml).map(stringValue).join('');

export function valuesWithin(item: XPathValue, path: XPathExpression, namespaces: Readonly<Record<string, string>>): XPathValue[] {
  const own: XPathExpression = { kind: 'path', from: { kind: 'context' }, steps: [{ axis: 'self', test: { kind: 'node' }, predicates: [] }] };
  if (!('node' in item)) return JSON.stringify(path) === JSON.stringify(own) ? [item] : [];
  return queriedValues(path, { context: [item.node], item: true, variables: new Map(), namespaces });
}

export function xmlRoutine(name: string, args: readonly CellValue[]): CellValue {
  if (name === 'XMLTYPE.GETCLOBVAL' && args[0] !== null) return displayedXml(String(args[0]));
  const position = { offset: 0, line: 1, column: 1 };
  const types = args.map((value, index) => parseOracleType(index === 0 && name !== 'XMLTYPE' ? 'XMLTYPE' : typeof value === 'number' ? 'NUMBER' : 'VARCHAR2'));
  return xmlCall({ type: 'FunctionCall', position, name, args: [] }, args, types, 'BLOCK');
}
