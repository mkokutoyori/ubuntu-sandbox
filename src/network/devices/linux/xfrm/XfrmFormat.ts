import { IP_PROTO_ICMP } from '../../../core/types';
import type { XfrmAlgorithm, XfrmDirection, XfrmLimits, XfrmPolicy, XfrmSelector, XfrmState, XfrmStateFlag, XfrmTemplate } from './XfrmTypes';
import { XFRM_STATE_FLAGS } from './XfrmTypes';

export interface XfrmPrintOptions {
  readonly stats: boolean;
  readonly oneline: boolean;
  readonly nokeys: boolean;
  readonly protocolName: (protocol: number) => string;
  readonly clockText: (epochMs: number) => string;
}

export interface XfrmTimes {
  readonly addedAtMs: number;
  readonly usedAtMs: number | null;
}

const ESN_BITMAP_WORDS_PER_LINE = 8;
const STATE_FLAG_BITS: ReadonlyMap<XfrmStateFlag, number> = new Map(XFRM_STATE_FLAGS.map((flag, index) => [flag, 1 << index]));

const hex8 = (value: number): string => (value >>> 0).toString(16).padStart(8, '0');
const mask8 = (value: number): string => value.toString(2).padStart(8, '0');
const limitText = (value: number): string => (value === Infinity ? '(INF)' : String(value));

function idLines(
  source: string, destination: string, spi: number, showSpi: boolean, reqid: number, mode: string, options: XfrmPrintOptions,
): string[] {
  const spiText = showSpi || options.stats ? `spi 0x${hex8(spi)}${options.stats ? `(${spi >>> 0})` : ''} ` : '';
  const reqidText = `reqid ${reqid}${options.stats ? `(0x${hex8(reqid)})` : ''} `;
  return [`src ${source} dst ${destination}`, `\tproto esp ${spiText}${reqidText}mode ${mode}`];
}

export function xfrmSelectorText(selector: XfrmSelector, family: 'inet' | 'inet6', options: XfrmPrintOptions): string {
  const shown = (address: string): string => (family === 'inet6' ? '::' : address);
  let text = `src ${shown(selector.source.toString())}/${selector.sourcePrefix} dst ${shown(selector.destination.toString())}/${selector.destinationPrefix} `;
  if (selector.protocol !== 0) text += `proto ${options.protocolName(selector.protocol)} `;
  const [first, second] = selector.protocol === IP_PROTO_ICMP ? ['type', 'code'] : ['sport', 'dport'];
  if (selector.sourcePort !== null) text += `${first} ${selector.sourcePort} `;
  if (selector.destinationPort !== null) text += `${second} ${selector.destinationPort} `;
  if (selector.device !== null) text += `dev ${selector.device} `;
  if (options.stats) text += 'uid 0';
  return text;
}

function algorithmLine(algorithm: XfrmAlgorithm, options: XfrmPrintOptions): string {
  const key = algorithm.key === '' ? '' : `0x${algorithm.key}${options.stats ? ` (${algorithm.key.length * 4} bits)` : ''}`;
  const lead = `\t${algorithm.kind} ${algorithm.name} ${options.nokeys ? '<<Keys hidden>>' : key}`;
  if (algorithm.kind === 'auth-trunc') return `${lead} ${algorithm.truncationBits}`;
  return algorithm.kind === 'aead' ? `${lead} ${algorithm.icvBits}` : lead;
}

function lifetimeLines(limits: XfrmLimits, bytes: number, packets: number, times: XfrmTimes, options: XfrmPrintOptions): string[] {
  return [
    '\tlifetime config:',
    `\t  limit: soft ${limitText(limits.softBytes)}(bytes), hard ${limitText(limits.hardBytes)}(bytes)`,
    `\t  limit: soft ${limitText(limits.softPackets)}(packets), hard ${limitText(limits.hardPackets)}(packets)`,
    `\t  expire add: soft ${limits.softAddSeconds}(sec), hard ${limits.hardAddSeconds}(sec)`,
    `\t  expire use: soft ${limits.softUseSeconds}(sec), hard ${limits.hardUseSeconds}(sec)`,
    '\tlifetime current:',
    `\t  ${bytes}(bytes), ${packets}(packets)`,
    `\t  add ${options.clockText(times.addedAtMs)} use ${times.usedAtMs === null ? '-' : options.clockText(times.usedAtMs)}`,
  ];
}

function replayLines(state: XfrmState): string[] {
  const counters = state.carrier.counters();
  const extended = state.flags.has('esn') || state.replayWindow > 32;
  const hex = (value: number): string => (value >>> 0).toString(16);
  if (!extended) {
    return [`\tanti-replay context: seq 0x${hex(counters.inboundSequence)}, oseq 0x${hex(counters.outboundSequence)}, `
      + `bitmap 0x${hex8(counters.replayBitmap[0] ?? 0)}`];
  }
  const words = Math.ceil(state.replayWindow / 32);
  const bitmap = Array.from({ length: words }, (_, index) => hex8(counters.replayBitmap[words - 1 - index] ?? 0));
  const lines = [
    '\tanti-replay esn context:',
    `\t seq-hi 0x${hex(counters.inboundSequenceHigh)}, seq 0x${hex(counters.inboundSequence)}, `
      + `oseq-hi 0x${hex(counters.outboundSequenceHigh)}, oseq 0x${hex(counters.outboundSequence)}`,
    `\t replay_window ${state.replayWindow}, bitmap-length ${words}`,
  ];
  for (let start = 0; start < words; start += ESN_BITMAP_WORDS_PER_LINE) {
    lines.push(`\t ${bitmap.slice(start, start + ESN_BITMAP_WORDS_PER_LINE).map(word => `${word} `).join('')}`);
  }
  return lines;
}

export function joinXfrmLines(lines: readonly string[], options: Pick<XfrmPrintOptions, 'oneline'>): string {
  return options.oneline ? lines.map(line => `${line}\\`).join('') : lines.join('\n');
}

export function xfrmStateText(state: XfrmState, times: XfrmTimes, options: XfrmPrintOptions): string {
  const flags = XFRM_STATE_FLAGS.filter(flag => state.flags.has(flag));
  const bits = flags.reduce((mask, flag) => mask | (STATE_FLAG_BITS.get(flag) ?? 0), 0);
  let window = `\treplay-window ${state.replayWindow > 32 || state.flags.has('esn') ? 0 : state.replayWindow} `;
  if (options.stats) window += `seq 0x${String(state.sequence).padStart(8, '0')} `;
  if (options.stats || flags.length > 0) window += `flag ${flags.join(' ')}`;
  if (options.stats) window += ` (0x${mask8(bits)})`;
  const lines = [
    ...idLines(state.source.toString(), state.destination.toString(), state.spi, true, state.reqid, state.mode, options),
    window,
    ...state.algorithms.map(algorithm => algorithmLine(algorithm, options)),
  ];
  if (state.encapsulation !== null) {
    lines.push(`\tencap type espinudp sport ${state.encapsulation.sourcePort} dport ${state.encapsulation.destinationPort}`
      + ` addr ${state.encapsulation.originalAddress}`);
  }
  lines.push(...replayLines(state));
  if (state.selector.specified) lines.push(`\tsel ${xfrmSelectorText(state.selector, 'inet', options)}`);
  if (options.stats) {
    const counters = state.carrier.counters();
    lines.push(...lifetimeLines(state.limits, counters.bytes, counters.packets, times, options),
      '\tstats:', `\t  replay-window 0 replay ${counters.replayed} failed ${counters.integrityFailures}`);
  }
  return joinXfrmLines(lines, options);
}

function templateLines(template: XfrmTemplate, options: XfrmPrintOptions): string[] {
  const [head, detail] = idLines(template.source.toString(), template.destination.toString(), template.spi, template.spi !== 0,
    template.reqid, template.mode, options);
  const lines = [`\ttmpl ${head}`, `\t${detail}`];
  if (options.stats || template.optional) {
    lines.push(`\t\tlevel ${template.optional ? 'use' : 'required'} ${options.stats ? 'share any ' : ''}`);
  }
  if (options.stats) lines.push('\t\tenc-mask ffffffff auth-mask ffffffff comp-mask ffffffff');
  return lines;
}

export function xfrmPolicyText(policy: XfrmPolicy, times: XfrmTimes, options: XfrmPrintOptions): string {
  const flags = [...(policy.flags.localOk ? ['localok'] : []), ...(policy.flags.icmp ? ['icmp'] : [])];
  const bits = (policy.flags.localOk ? 1 : 0) | (policy.flags.icmp ? 2 : 0);
  let head = `\t${policy.socket ? 'socket' : 'dir'} ${policy.direction} `;
  if (policy.action === 'block') head += 'action block ';
  else if (options.stats) head += 'action allow ';
  if (options.stats) head += `index ${policy.index} `;
  head += `priority ${policy.priority} `;
  if (options.stats) head += 'share any ';
  if (options.stats || flags.length > 0) head += `flag ${flags.join(' ')}`;
  if (options.stats) head += ` (0x${mask8(bits)})`;
  return joinXfrmLines([
    xfrmSelectorText(policy.selector, policy.selectorFamily, options),
    head,
    ...(options.stats ? lifetimeLines(policy.limits, 0, 0, times, options) : []),
    ...policy.templates.flatMap(template => templateLines(template, options)),
  ], options);
}

export function sadCountText(states: readonly XfrmState[], options: Pick<XfrmPrintOptions, 'stats'>): string {
  return `\t SAD count ${states.length}${options.stats ? ' (buckets count 8 Max 1048576)' : ''}`;
}

export function spdCountText(policies: readonly XfrmPolicy[], options: Pick<XfrmPrintOptions, 'stats' | 'oneline'>): string {
  const count = (direction: XfrmDirection, socket: boolean): number => policies
    .filter(policy => policy.direction === direction && policy.socket === socket).length;
  const line = `\t SPD IN  ${count('in', false)} OUT ${count('out', false)} FWD ${count('fwd', false)}`
    + (options.stats ? ` (Sock: IN ${count('in', true)} OUT ${count('out', true)} FWD ${count('fwd', true)})` : '');
  return joinXfrmLines([line], options);
}
