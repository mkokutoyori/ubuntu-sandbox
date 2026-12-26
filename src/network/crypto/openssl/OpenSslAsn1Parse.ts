import { base64ToBytes, bytesToFileText, fileTextToBytes } from '@/crypto/encoding';
import { DerError, integerMagnitude, readNode, TAG, type DerNode } from '@/network/pki/der/Asn1';
import { asn1TagName } from '@/network/pki/der/asn1TagNames';
import { PUBLIC_ASN1_ITEMS } from '@/network/pki/der/asn1Items';
import { objectByIdentifier, type NamedObject } from '@/network/pki/der/objectIdentifiers';
import { splitPemChain, derFromPem } from '@/network/pki/pem';
import { asn1LibraryError, dumpAsn1, normalizedBer, readBerHeader } from './Asn1Dump';
import { Asn1GenerationError, generateAsn1 } from './Asn1Generate';
import { asn1ItemText, Asn1ItemError } from './Asn1ItemPrint';
import { ASN1PARSE_OPTIONS } from './ContainerOptionTables';
import { configString, readConfiguration, type ConfigFile } from './OpenSslConfig';
import { noStartLine, printErrors, withErrors, type QueuedError } from './OpenSslErrorQueue';
import { fail, type OpenSslHost, type OpenSslResult } from './OpenSslHost';
import { finishWith, readInputText } from './OpenSslIo';
import { parseCommandLine, parseLong, type CommandLine } from './OpenSslOptions';

const nested = (routine: string, line: number, data?: string): QueuedError =>
  asn1LibraryError(0x8010a, routine, 'nested asn1 error', 'tasn_dec.c', line, data);
const BAD_OBJECT_HEADER = asn1LibraryError(102, 'asn1_check_tlen', 'bad object header', 'tasn_dec.c', 1188);

const NEVER_DUG: ReadonlySet<number> = new Set([TAG.OID, TAG.BOOLEAN, TAG.NULL]);

function base64Filter(text: string): Uint8Array {
  const collected: string[] = [];
  for (const line of text.split('\n').slice(0, -1)) {
    const trimmed = line.trimEnd();
    if (/^[A-Za-z0-9+/]+={0,2}$/.test(trimmed) && (collected.length > 0 || trimmed.length % 4 === 0)) collected.push(trimmed);
    else if (collected.length > 0) break;
  }
  const digits = collected.join('');
  return base64ToBytes(digits.slice(0, digits.length - (digits.length % 4)));
}

type Dug = { readonly bytes: Uint8Array } | { readonly failure: string };

function innerBytes(node: DerNode): Uint8Array {
  if ((node.tag & 0xc0) !== 0 || node.tag === TAG.SEQUENCE || node.tag === TAG.SET) return node.raw;
  if (node.tag === TAG.BIT_STRING) return node.content.slice(1);
  return node.tag === TAG.INTEGER ? integerMagnitude(node) : node.content;
}

function dig(host: OpenSslHost, bytes: Uint8Array, offsets: readonly string[], notices: string[]): Dug {
  let current = bytes;
  for (const written of offsets) {
    const offset = parseLong(written) ?? 0;
    if (offset <= 0 || offset >= current.length) {
      notices.push(`'${written}' is out of range`);
      continue;
    }
    const header = readBerHeader(current, offset, current.length);
    if ('problem' in header) {
      return { failure: withErrors(host, 'Error parsing structure', [header.problem, BAD_OBJECT_HEADER, nested('asn1_d2i_ex_primitive', 737)]) };
    }
    const tag = current[offset];
    if (NEVER_DUG.has(tag)) return { failure: `Can't parse ${asn1TagName(tag)} type` };
    current = header.header.tag > 30 || header.header.indefinite
      ? current.slice(offset, offset + header.header.headerLength + header.header.length)
      : innerBytes(readNode(current, offset).node);
  }
  return { bytes: current };
}

function generated(host: OpenSslHost, line: CommandLine): Dug {
  const path = line.value('genconf');
  let text = line.value('genstr');
  let config: ConfigFile | null = null;
  if (path !== undefined) {
    const read = readConfiguration(host, 'asn1parse', path);
    if (read.ok === false) return { failure: read.error };
    config = read.value;
    text ??= configString(config, 'default', 'asn1');
    if (text === undefined) return { failure: `Can't find 'asn1' in '${path}'` };
  }
  try {
    return { bytes: generateAsn1(text ?? '', config) };
  } catch (error) {
    if (error instanceof Asn1GenerationError) return { failure: printErrors(host, error.queue) };
    throw error;
  }
}

function extraObjects(text: string): ReadonlyMap<string, NamedObject> {
  const extra = new Map<string, NamedObject>();
  for (const line of text.split('\n')) {
    const match = /^([0-9][0-9.]*)\s+(\S+)(?:\s+(.*?))?\s*$/.exec(line);
    if (match === null) break;
    if (objectByIdentifier(match[1]) === undefined) extra.set(match[1], { oid: match[1], shortName: match[2], longName: match[3] || match[2] });
  }
  return extra;
}

export function runAsn1Parse(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(ASN1PARSE_OPTIONS, argv);
  if (parsed.ok === false) return parsed.result;
  const { line } = parsed;
  const item = line.value('item');
  if (item !== undefined && !PUBLIC_ASN1_ITEMS.includes(item)) {
    return fail(`Unknown item name ${item}\nSupported types:\n${PUBLIC_ASN1_ITEMS.map((name) => `    ${name}\n`).join('')}`);
  }
  if (line.rest.length > 0) return line.usageError();
  const oidFile = line.value('oid');
  let extra: ReadonlyMap<string, NamedObject> = new Map();
  if (oidFile !== undefined) {
    const read = readInputText(host, oidFile);
    if (read.ok === false) return fail(read.error);
    extra = extraObjects(read.value);
  }
  const wantsDer = line.wantsDer('inform') && line.lastOf(['inform', 'strictpem']) !== 'strictpem';
  const input = line.value('in') === undefined && (line.has('genstr') || line.has('genconf'))
    ? { ok: true as const, value: '' } : readInputText(host, line.value('in'), wantsDer ? 'binary' : 'text');
  if (input.ok === false) return fail(input.error);

  let source: Dug;
  if (line.has('strictpem')) {
    const [block] = splitPemChain(input.value);
    const body = block === undefined ? null : derFromPem(block);
    if (body === null) return fail(withErrors(host, 'Error reading PEM file', [{ ...noStartLine(''), data: '' }]));
    source = { bytes: fileTextToBytes(body) };
  } else if (line.has('genstr') || line.has('genconf')) source = generated(host, line);
  else source = { bytes: wantsDer ? fileTextToBytes(input.value) : base64Filter(input.value) };
  if ('failure' in source) return fail(source.failure);

  const notices: string[] = [];
  const target = dig(host, source.bytes, line.values('strparse'), notices);
  const say = (message = ''): string => [...notices, ...(message === '' ? [] : [message])].join('\n');
  if ('failure' in target) return fail(say(target.failure));
  const offset = parseLong(line.value('offset') ?? '0') ?? 0;
  if (offset < 0 || offset >= target.bytes.length) return fail(say('Error: offset out of range'));
  const wanted = parseLong(line.value('length') ?? '0') ?? 0;
  const available = target.bytes.length - offset;
  const bytes = target.bytes.slice(offset, offset + (wanted === 0 || wanted > available ? available : wanted));
  if (line.value('out') !== undefined) {
    const written = finishWith(host, { path: line.value('out'), mode: 'binary' }, bytesToFileText(bytes), say());
    if (written.exitCode !== 0) return written;
  }
  if (line.has('noout')) return { output: '', stderr: say(), exitCode: 0 };
  if (item !== undefined) return printedItem(host, item, bytes, say);
  const limited = line.lastOf(['dump', 'dlimit']);
  const dump = dumpAsn1(bytes, {
    indented: line.has('i'), extraObjects: extra, dumpLimit: limited === undefined ? 0 : limited === 'dump' ? -1 : parseLong(line.value('dlimit')!) ?? 0,
  });
  return { output: dump.text, stderr: say(printErrors(host, dump.errors)), exitCode: dump.complete ? 0 : 1 };
}

function printedItem(host: OpenSslHost, item: string, bytes: Uint8Array, say: (message?: string) => string): OpenSslResult {
  try {
    const { node } = readNode(normalizedBer(bytes));
    return { output: asn1ItemText(item, node), stderr: say(), exitCode: 0 };
  } catch (error) {
    if (error instanceof Asn1ItemError) return fail(say(withErrors(host, `Error parsing item ${item}`, error.queue)));
    if (error instanceof DerError) return fail(say(`Error parsing item ${item}`));
    throw error;
  }
}
