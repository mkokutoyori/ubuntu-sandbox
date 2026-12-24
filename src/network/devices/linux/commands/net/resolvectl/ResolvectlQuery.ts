import { rcodeText, isIPv4Literal, isIPv6Literal, ptrQName, rrTypeFromName, rrTypeName } from '@/network/dns/compat/DnsWireCompat';
import { encodeCanonicalName, encodeCanonicalRData } from '@/network/dns/wire/DnsMessageCodec';
import { DnsRcode } from '@/network/dns/wire/DnsHeaderFlags';
import { RRType } from '@/network/dns/wire/RRType';
import type { ResourceRecord, ResourceRecordData, SrvRecordData, TxtRecordData } from '@/network/dns/wire/ResourceRecord';
import { PathClock } from '@/network/core/time/PathClock';
import { bytesToBinaryString, bytesToHex, utf8ToBytes } from '@/crypto/encoding';
import { sha224, sha256 } from '@/crypto/hash/sha256';
import { emit } from '../../../kerberos/Krb5ToolOutput';
import { kernelHostname } from '../../../KernelHostname';
import type { ResolutionRequest, ResolvedQueryOutcome } from '../../../net/ResolvedService';
import { dnsNameIsValid } from '../../../net/ResolvedConfig';
import { isLocalhostName, isOwnHostname } from '../../../net/ResolvedSynthesis';
import { formatTimespan } from '../../../systemd/SystemdTime';
import { stripDot } from '../../dns/RecordFormat';
import { columnsOf, type ResolvectlRun } from './ResolvectlHost';
import { resolvedRecordText } from './ResolvedRecordText';

type Record = ResourceRecord<ResourceRecordData>;

const COMMENT_COLUMN = 60;
const MAX_CNAME_REDIRECTS = 16;
const USEC_PER_MILLISECOND = 1000;
const RTT_ACCURACY_USEC = 100;
const OPENPGPKEY = 61;
const TLSA = 52;
const HTTPS_PORT = '443';
const OPENPGP_DIGEST_CHARACTERS = 56;
const SERVICE_FAMILIES: ReadonlySet<string> = new Set(['tcp', 'udp', 'sctp']);
const KEY_TYPES: ReadonlySet<number> = new Set([44, 45, TLSA, OPENPGPKEY]);
const SERVICE_TYPE = /^_[a-z][a-z0-9-]*\._[a-z][a-z0-9-]*$/i;
const SERVICE_NAME_MAX = 63;
const NO_NAME_SERVERS = 'No appropriate name servers or networks for name found';
const UNREACHED = 'All attempts to contact name servers or networks failed';
const ESCAPES: Readonly<{ [byte: number]: string }> = {
  0x07: '\\a', 0x08: '\\b', 0x0c: '\\f', 0x0a: '\\n', 0x0d: '\\r', 0x09: '\\t', 0x0b: '\\v', 0x5c: '\\\\', 0x22: '\\"', 0x27: "\\'",
};
const UNAUTHENTICATED_KEY = `WARNING: The resources shown contain cryptographic key data which could not be
         authenticated. It is not suitable to authenticate any communication.
         This is usually indication that DNSSEC authentication was not enabled
         or is not available for the selected protocol or DNS servers.`;

interface FoundAddress {
  readonly record: Record;
  readonly address: string;
  readonly link: string | null;
}

type Lookup<T> = { readonly found: T; readonly outcomes: readonly ResolvedQueryOutcome[] } | { readonly failure: string; readonly missing: boolean };

const sayFailure = (run: ResolvectlRun, message: string): void => emit(run.out, 'stderr', `${message}\n`);

const plainName = (name: string): string => stripDot(name).toLowerCase();

function requestOf({ settings }: ResolvectlRun): ResolutionRequest {
  return {
    link: settings.link, ...(settings.protocols.size === 0 ? {} : { protocols: settings.protocols }), validate: settings.validate, synthesize: settings.synthesize,
    cache: settings.cache, network: settings.network,
  };
}

function failureText(outcome: ResolvedQueryOutcome, asked: string): string {
  switch (outcome.refusedBecause) {
    case 'bogus': return 'DNSSEC validation failed: invalid';
    case 'unsigned-but-required': return 'DNSSEC validation failed: no-signature';
    case 'no-servers': return NO_NAME_SERVERS;
    case 'sources-off': return 'All suitable resolution sources turned off';
    default: break;
  }
  if (outcome.verdict === 'nxdomain') return `'${asked}' not found`;
  if (outcome.verdict === 'nodata') return `'${asked}' does not have any RR of the requested type`;
  if (outcome.rcode !== undefined && outcome.rcode !== DnsRcode.NOERROR) return `Could not resolve '${asked}', server or network returned error ${rcodeText(outcome.rcode)}`;
  return UNREACHED;
}

const failed = (outcome: ResolvedQueryOutcome, asked: string): { failure: string; missing: boolean } => ({
  failure: failureText(outcome, asked), missing: outcome.verdict === 'nxdomain' || outcome.verdict === 'nodata',
});

function canonicalTarget(records: readonly Record[], name: string): string {
  let target = plainName(name);
  for (let hops = 0; hops < MAX_CNAME_REDIRECTS; hops++) {
    const alias = records.find((rr) => rr.data.type === RRType.CNAME && plainName(rr.name) === target);
    if (alias === undefined || alias.data.type !== RRType.CNAME) return target;
    target = plainName(alias.data.cname);
  }
  return target;
}

async function followed(run: ResolvectlRun, name: string, qtypes: readonly string[]): Promise<readonly ResolvedQueryOutcome[] | 'alias-loop'> {
  let asked = name;
  for (let hops = 0; hops < MAX_CNAME_REDIRECTS; hops++) {
    const outcomes: ResolvedQueryOutcome[] = [];
    for (const qtype of qtypes) outcomes.push(await run.service.resolve(asked, qtype, requestOf(run)));
    const target = canonicalTarget(outcomes.flatMap(({ records }) => records), asked);
    if (target === plainName(asked) || qtypes.some((qtype) => rrTypeFromName(qtype) === RRType.CNAME)) return outcomes;
    if (!run.settings.cname) return 'alias-loop';
    if (outcomes.some(({ verdict }) => verdict === 'answer')) return outcomes;
    asked = target;
  }
  return 'alias-loop';
}

const aliasLoop = (asked: string): { failure: string; missing: boolean } => ({
  failure: `CNAME loop detected, or CNAME resolving disabled on '${asked}'`, missing: false,
});

function linksWithRecords(outcome: ResolvedQueryOutcome): Array<{ record: Record; link: string | null }> {
  return outcome.records.map((record, index) => ({ record, link: outcome.recordLinks?.[index] ?? outcome.link }));
}

function namesToTry(run: ResolvectlRun, name: string): string[] {
  const { service, settings, ctx } = run;
  const lower = name.toLowerCase();
  const special = isLocalhostName(lower) || isOwnHostname(lower, kernelHostname(ctx.executor.vfs)) || lower.startsWith('_');
  if (name.includes('.') || !settings.search || special) return [name];
  return [...service.searchDomains().map((domain) => `${name}.${domain}`), name];
}

async function addressesOfName(run: ResolvectlRun, name: string, asked: string): Promise<Lookup<FoundAddress[]>> {
  const types = run.settings.family === null ? ['A', 'AAAA'] : [run.settings.family === 4 ? 'A' : 'AAAA'];
  const outcomes = await followed(run, name, types);
  if (outcomes === 'alias-loop') return aliasLoop(asked);
  const answered = outcomes.filter(({ verdict }) => verdict === 'answer');
  if (answered.length === 0) {
    const refused = outcomes.find(({ refusedBecause }) => refusedBecause !== undefined);
    return failed(refused ?? outcomes.find(({ verdict, protocol }) => verdict === 'nodata' && protocol !== 'mdns') ?? outcomes[0], asked);
  }
  const found = answered.flatMap(linksWithRecords).flatMap(({ record, link }): FoundAddress[] => {
    const { data } = record;
    return data.type === RRType.A || data.type === RRType.AAAA ? [{ record, address: data.address.toString(), link }] : [];
  });
  return { found, outcomes: [...answered, ...outcomes.filter(({ verdict }) => verdict === 'nodata')] };
}

async function lookupHost(run: ResolvectlRun, name: string): Promise<Lookup<FoundAddress[]>> {
  if (!dnsNameIsValid(name)) return { failure: `Invalid hostname '${name}'`, missing: false };
  let last: Lookup<FoundAddress[]> | null = null;
  for (const candidate of namesToTry(run, name)) {
    last = await addressesOfName(run, candidate, name);
    if ('found' in last) return last;
  }
  return last!;
}

function linkComment(run: ResolvectlRun, printed: number, link: string | null): string {
  if (link === null) return '';
  const { grey, normal } = run.palette;
  return `${' '.repeat(Math.max(1, COMMENT_COLUMN - printed))}${grey}-- link: ${link}${normal}`;
}

function protocolName(outcome: ResolvedQueryOutcome): string {
  if (outcome.protocol === 'dns') return 'DNS';
  return `${outcome.protocol === 'llmnr' ? 'LLMNR' : 'mDNS'}/IPv4`;
}

const SOURCES = [['hosts', 'synthetic'], ['cache', 'cache'], ['network', 'network']] as const;

function printSource(run: ResolvectlRun, outcomes: readonly ResolvedQueryOutcome[], startedAt: number): void {
  if (!run.settings.legend) return;
  const { grey, normal } = run.palette;
  const spent = Math.max(1, Math.round((PathClock.now() - startedAt) * USEC_PER_MILLISECOND));
  const yesNo = (value: boolean): string => (value ? 'yes' : 'no');
  const answered = outcomes.filter(({ verdict }) => verdict === 'answer');
  const sources = SOURCES.filter(([origin]) => outcomes.some((outcome) => outcome.origin === origin)).map(([, name]) => name);
  emit(run.out, 'stdout', `\n${grey}-- Information acquired via protocol ${protocolName(outcomes[0])} in ${formatTimespan(spent, RTT_ACCURACY_USEC)}.${normal}\n`
    + `${grey}-- Data is authenticated: ${yesNo(answered.every(({ dnssec }) => dnssec === 'secure'))}; Data was acquired via local or encrypted transport: ${yesNo(answered.every(({ encrypted }) => encrypted))}${normal}\n`
    + `${grey}-- Data from: ${sources.join(' ')}${normal}\n`);
}

function printAnswers(run: ResolvectlRun, subject: string, answers: ReadonlyArray<{ readonly text: string; readonly link: string | null }>): void {
  const { highlight, normal } = run.palette;
  answers.forEach(({ text, link }, index) => {
    const head = index === 0 ? `${subject}:` : ' '.repeat(subject.length + 1);
    const shown = `${head} ${highlight}${text}${normal}`;
    emit(run.out, 'stdout', `${shown}${linkComment(run, shown.length, link)}\n`);
  });
}

function scoped(run: ResolvectlRun, address: string, link: string | null): string {
  return link !== null && /^fe[89ab]/i.test(address) ? `${address}%${run.ctx.net.getIfIndex(link)}` : address;
}

async function queryHost(run: ResolvectlRun, name: string): Promise<boolean> {
  const startedAt = PathClock.now();
  const lookup = await lookupHost(run, name);
  if ('failure' in lookup) {
    sayFailure(run, `${name}: resolve call failed: ${lookup.failure}`);
    return false;
  }
  printAnswers(run, name, lookup.found.map(({ address, link }) => ({ text: scoped(run, address, link), link })));
  const canonical = stripDot(lookup.found[0].record.name);
  if (canonical.toLowerCase() !== plainName(name)) emit(run.out, 'stdout', `${' '.repeat(name.length + 1)} (${canonical})\n`);
  printSource(run, lookup.outcomes, startedAt);
  return true;
}

async function queryAddress(run: ResolvectlRun, address: string): Promise<boolean> {
  const startedAt = PathClock.now();
  const outcomes = await followed(run, ptrQName(address), ['PTR']);
  const outcome = outcomes === 'alias-loop' ? outcomes : outcomes[0];
  const refusal = outcome === 'alias-loop' ? aliasLoop(address).failure
    : outcome.verdict === 'nodata' ? `Address '${address}' does not have any RR of requested type`
      : outcome.verdict === 'answer' ? null : failureText(outcome, address);
  if (refusal !== null || outcome === 'alias-loop') {
    sayFailure(run, `${address}: resolve call failed: ${refusal}`);
    return false;
  }
  printAnswers(run, address, linksWithRecords(outcome).flatMap(({ record, link }) => (record.data.type === RRType.PTR
    ? [{ text: stripDot(record.data.ptrdname), link }] : [])));
  printSource(run, [outcome], startedAt);
  return true;
}

function rawRecord(run: ResolvectlRun, { name, ttl, rrClass, data }: Record): string {
  const rdata = encodeCanonicalRData(data);
  if (run.settings.raw === 'payload') return bytesToBinaryString(rdata);
  const uint16 = (value: number): number[] => [value >> 8 & 0xff, value & 0xff];
  const packet = [...encodeCanonicalName(name), ...uint16(data.type), ...uint16(rrClass), ...uint16(ttl >>> 16), ...uint16(ttl), ...uint16(rdata.length), ...rdata];
  const length = [...uint16(packet.length).reverse(), 0, 0, 0, 0, 0, 0];
  return bytesToBinaryString(Uint8Array.from([...length, ...packet]));
}

async function queryRecord(run: ResolvectlRun, name: string, type: number, mentionMissing: boolean): Promise<'ok' | 'missing' | 'failed'> {
  const { out, palette } = run;
  const startedAt = PathClock.now();
  const lower = name.toLowerCase();
  if (!name.includes('.') && !isLocalhostName(lower) && lower !== '_gateway' && !isOwnHostname(lower, kernelHostname(run.ctx.executor.vfs))) {
    sayFailure(run, '(Note that search domains are not appended when --type= is specified. '
      + 'Please specify fully qualified domain names, or remove --type= switch from invocation in order to request regular hostname resolution.)');
  }
  const refused = (reason: string, missing: boolean): 'missing' | 'failed' => {
    if (mentionMissing || !missing) sayFailure(run, `${name}: resolve call failed: ${reason}`);
    return missing ? 'missing' : 'failed';
  };
  if (!dnsNameIsValid(name)) return refused(`Invalid name '${name}'`, false);
  if (type === RRType.AXFR || type === RRType.IXFR) return refused('Zone transfers not permitted via this programming interface.', false);
  if (type === 0 || type === RRType.OPT || type === RRType.TSIG || type === 249) return refused(`Specified resource record type ${type} may not be used in a query.`, false);
  const outcomes = await followed(run, name, [rrTypeName(type)]);
  if (outcomes === 'alias-loop') return refused(aliasLoop(name).failure, false);
  const [outcome] = outcomes;
  if (outcome.verdict !== 'answer') {
    const { failure, missing } = failed(outcome, name);
    return refused(failure, missing);
  }
  const shown = linksWithRecords(outcome).filter(({ record }) => type === RRType.ANY || record.data.type === type);
  for (const { record, link } of shown) {
    if (run.settings.raw !== null) {
      emit(out, 'stdout', rawRecord(run, record));
      continue;
    }
    const text = resolvedRecordText(record, columnsOf(run));
    emit(out, 'stdout', `${text}${linkComment(run, text.length, link)}\n`);
  }
  printSource(run, [outcome], startedAt);
  if (outcome.dnssec !== 'secure' && shown.some(({ record }) => KEY_TYPES.has(record.data.type))) {
    emit(out, 'stderr', `\n${palette.highlightRed}${UNAUTHENTICATED_KEY}${palette.normal}\n`);
  }
  return 'ok';
}

async function queryUri(run: ResolvectlRun, uri: string): Promise<boolean> {
  const invalid = (): boolean => {
    sayFailure(run, `Invalid DNS URI: ${uri}`);
    return false;
  };
  let rest = uri.slice('dns:'.length);
  if (rest.startsWith('/')) {
    const end = rest.startsWith('//') ? rest.indexOf('/', 2) : -1;
    if (end < 0) return invalid();
    if (end !== 2) sayFailure(run, 'DNS authority specification not supported; ignoring specified authority.');
    rest = rest.slice(end + 1);
  }
  const question = rest.indexOf('?');
  const name = question < 0 ? rest : rest.slice(0, question);
  let type = run.settings.type ?? RRType.A;
  for (const part of question < 0 ? [] : rest.slice(question + 1).split(';')) {
    const [key, value = ''] = part.split('=');
    if (/^class$/i.test(key)) {
      if (!/^(IN|ANY)$/i.test(value)) {
        sayFailure(run, `Unknown DNS class ${value}.`);
        return false;
      }
    } else if (/^type$/i.test(key)) {
      const parsed = rrTypeFromName(value);
      if (parsed === null) {
        sayFailure(run, `Unknown DNS type ${value}: Invalid argument`);
        return false;
      }
      type = parsed;
    } else return invalid();
  }
  return await queryRecord(run, name, type, true) === 'ok';
}

export async function runQuery(run: ResolvectlRun, subjects: readonly string[]): Promise<boolean> {
  let succeeded = true;
  for (const subject of subjects) {
    const { type } = run.settings;
    const answered = type !== null ? await queryRecord(run, subject, type, true) === 'ok'
      : subject.startsWith('dns:') ? await queryUri(run, subject)
        : isIPv4Literal(subject) || isIPv6Literal(subject) ? await queryAddress(run, subject) : await queryHost(run, subject);
    if (!answered) succeeded = false;
  }
  return succeeded;
}

function serviceRefusal(name: string, type: string, domain: string): string | null {
  if (name !== '' && name.length > SERVICE_NAME_MAX) return `Invalid service name '${name}'`;
  if (type !== '' && !SERVICE_TYPE.test(type)) return `Invalid SRV service type '${type}'`;
  if (!dnsNameIsValid(domain)) return `Invalid domain '${domain}'`;
  return name !== '' && type === '' ? 'Service name cannot be specified without service type.' : null;
}

export async function runService(run: ResolvectlRun, operands: readonly string[]): Promise<boolean> {
  const { out, settings } = run;
  const [domain, type = '', name = ''] = [...operands].reverse();
  const startedAt = PathClock.now();
  const failure = (reason: string): boolean => {
    sayFailure(run, `Resolve call failed: ${reason}`);
    return false;
  };
  const invalid = serviceRefusal(name, type, domain);
  if (invalid !== null) return failure(invalid);
  const fqdn = [name, type, domain].filter((part) => part !== '').join('.');
  const outcome = await run.service.resolve(fqdn, 'SRV', requestOf(run));
  if (outcome.verdict !== 'answer') return failure(failureText(outcome, fqdn));
  const targets = outcome.records.flatMap((rr) => (rr.data.type === RRType.SRV ? [rr.data as SrvRecordData] : []))
    .sort((a, b) => a.priority - b.priority || a.weight - b.weight);
  if (targets.length === 1 && stripDot(targets[0].target) === '.') return failure(`'${fqdn}' does not provide the requested service`);
  const subject = [name, type, domain].filter((part) => part !== '').join('/');
  const margin = ' '.repeat(subject.length + 2);
  for (const [index, target] of targets.entries()) {
    const host = stripDot(target.target);
    emit(out, 'stdout', `${index === 0 ? `${subject}:` : ' '.repeat(subject.length + 1)} ${host}:${target.port} [priority=${target.priority}, weight=${target.weight}]\n`);
    const addresses = settings.serviceAddress ? await addressesOfName(run, host, host) : null;
    if (addresses === null) continue;
    if ('failure' in addresses) return failure(addresses.failure);
    for (const { address, link } of addresses.found) {
      const text = `${margin}${scoped(run, address, link)}`;
      emit(out, 'stdout', `${text}${linkComment(run, text.length, link)}\n`);
    }
  }
  const text = settings.serviceTxt ? await run.service.resolve(fqdn, 'TXT', requestOf(run)) : null;
  for (const rr of text?.records ?? []) {
    if (rr.data.type !== RRType.TXT) continue;
    for (const segment of (rr.data as TxtRecordData).text) emit(out, 'stdout', `${margin}${escapedForC(segment)}\n`);
  }
  printSource(run, [outcome], startedAt);
  return true;
}

function escapedForC(text: string): string {
  return [...utf8ToBytes(text)].map((byte) => ESCAPES[byte]
    ?? (byte < 0x20 || byte >= 0x7f ? `\\${byte.toString(8).padStart(3, '0')}` : String.fromCharCode(byte))).join('');
}

export async function runOpenpgp(run: ResolvectlRun, addresses: readonly string[]): Promise<boolean> {
  let succeeded = true;
  for (const address of addresses) {
    const at = address.lastIndexOf('@');
    if (at <= 0 || at === address.length - 1) {
      sayFailure(run, at < 0 ? `Address does not contain '@': "${address}"` : `Address starts or ends with '@': "${address}"`);
      succeeded = false;
      continue;
    }
    const local = utf8ToBytes(address.slice(0, at));
    const type = run.settings.type ?? OPENPGPKEY;
    const nameWith = (digest: Uint8Array): string => `${bytesToHex(digest).slice(0, OPENPGP_DIGEST_CHARACTERS)}._openpgpkey.${address.slice(at + 1)}`;
    const first = await queryRecord(run, nameWith(sha256(local)), type, false);
    const verdict = first === 'missing' ? await queryRecord(run, nameWith(sha224(local)), type, true) : first;
    if (verdict !== 'ok') succeeded = false;
  }
  return succeeded;
}

export async function runTlsa(run: ResolvectlRun, operands: readonly string[]): Promise<boolean> {
  const family = SERVICE_FAMILIES.has(operands[0]) ? operands[0] : 'tcp';
  let succeeded = true;
  for (const address of SERVICE_FAMILIES.has(operands[0]) ? operands.slice(1) : operands) {
    const colon = address.lastIndexOf(':');
    const port = colon < 0 ? HTTPS_PORT : address.slice(colon + 1);
    if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
      sayFailure(run, `Invalid port "${port}".`);
      succeeded = false;
      continue;
    }
    const host = colon < 0 ? address : address.slice(0, colon);
    if (await queryRecord(run, `_${Number(port)}._${family}.${host}`, run.settings.type ?? TLSA, true) !== 'ok') succeeded = false;
  }
  return succeeded;
}
