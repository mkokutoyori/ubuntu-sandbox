import { internetChecksum } from '@/network/layers/transport/L4Checksum';
import { unsignedRelativeTime } from './TcpdumpTime';
import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';

type AddressName = (address: string) => string;

const TRUNCATED = ' [|igmp]';
const DVMRP_TRUNCATED = ' [|dvmrp]';
const PIMV1_TRUNCATED = ' [|pimv1]';
const INVALID = ' (invalid)';
const IGMP_HEADER_BYTES = 8;
const MTRACE_QUERY_BYTES = 16;
const V3_QUERY_MIN_BYTES = 12;
const V3_REPORT_MIN_BYTES = 16;
const IGMP_V1_DEFAULT_RESPONSE = 100;
const RECORD_TYPES: Readonly<Record<number, string>> = { 1: 'is_in', 2: 'is_ex', 3: 'to_in', 4: 'to_ex', 5: 'allow', 6: 'block' };

function u8(bytes: readonly number[], at: number): number {
  if (at >= bytes.length) throw new LongjmpTruncated();
  return bytes[at];
}

function u16(bytes: readonly number[], at: number): number {
  return (u8(bytes, at) << 8) | u8(bytes, at + 1);
}

function u32(bytes: readonly number[], at: number): number {
  return ((u8(bytes, at) << 24) | (u8(bytes, at + 1) << 16) | (u8(bytes, at + 2) << 8) | u8(bytes, at + 3)) >>> 0;
}

function dotted(bytes: readonly number[], at: number, name: AddressName): string {
  u8(bytes, at + 3);
  return name(`${bytes[at]}.${bytes[at + 1]}.${bytes[at + 2]}.${bytes[at + 3]}`);
}

function responseTime(code: number): number {
  return code < 128 ? code : ((code & 0x0f) | 0x10) << (((code & 0x70) >> 4) + 3);
}

function versionThreeQuery(bytes: readonly number[], length: number, verbose: number, name: AddressName, emit: (text: string) => void): void {
  emit(' v3');
  if (length < V3_QUERY_MIN_BYTES || (length & 3) !== 0) {
    emit(` [invalid len ${length}]`);
    return;
  }
  const code = u8(bytes, 1);
  const tenths = responseTime(code);
  if (code !== IGMP_V1_DEFAULT_RESPONSE) emit(` [max resp time ${tenths < 600 ? `${(tenths * 0.1).toFixed(1)}s` : unsignedRelativeTime(Math.floor(tenths / 10))}]`);
  if (u32(bytes, 4) === 0) return;
  emit(` [gaddr ${dotted(bytes, 4, name)}`);
  const sources = u16(bytes, 10);
  if (sources > 0) {
    if (length < 12 + (sources << 2)) emit(' [invalid number of sources]');
    else if (verbose > 1) {
      emit(' {');
      for (let index = 0; index < sources; index++) emit(` ${dotted(bytes, 12 + (index << 2), name)}`);
      emit(' }');
    } else emit(`, ${sources} source(s)`);
  }
  emit(']');
}

function versionThreeReport(bytes: readonly number[], length: number, verbose: number, name: AddressName, emit: (text: string) => void): void {
  if (length < V3_REPORT_MIN_BYTES || (length & 3) !== 0) {
    emit(` [invalid len ${length}]`);
    return;
  }
  const groups = u16(bytes, 6);
  emit(`, ${groups} group record(s)`);
  if (verbose < 1) return;
  let group = 8;
  for (let index = 0; index < groups; index++) {
    if (length < group + 8) {
      emit(' [invalid number of groups]');
      return;
    }
    emit(` [gaddr ${dotted(bytes, group + 4, name)}`);
    const type = u8(bytes, group);
    emit(` ${RECORD_TYPES[type] ?? ` [v3-report-#${type}]`}`);
    const sources = u16(bytes, group + 2);
    if (length < group + 8 + (sources << 2)) {
      emit(` [invalid number of sources ${sources}]`);
      return;
    }
    if (verbose === 1) emit(`, ${sources} source(s)`);
    else {
      emit(' {');
      for (let source = 0; source < sources; source++) emit(` ${dotted(bytes, group + 8 + (source << 2), name)}`);
      emit(' }');
    }
    group += 8 + (sources << 2);
    emit(']');
  }
}

const DVMRP_TYPES: Readonly<Record<number, string>> = {
  1: 'Probe', 2: 'Report', 3: 'Ask-neighbors(old)', 4: 'Neighbors(old)', 5: 'Ask-neighbors2', 6: 'Neighbors2', 7: 'Prune', 8: 'Graft', 9: 'Graft-ACK',
};
const DVMRP_NEIGHBOR_FLAGS: ReadonlyArray<readonly [number, string]> = [
  [0x01, '/tunnel'], [0x02, '/srcrt'], [0x40, '/querier'], [0x20, '/disabled'], [0x10, '/down'],
];

function dvmrpProbe(bytes: readonly number[], at: number, length: number, verbose: number, name: AddressName, emit: (text: string) => void): void {
  if (length < 4) {
    emit(` [full length ${length} < 4]${INVALID}`);
    return;
  }
  emit(verbose > 1 ? '\n\t' : ' ');
  emit(`genid ${u32(bytes, at)}`);
  if (verbose < 2) return;
  let cursor = at + 4;
  let left = length - 4;
  while (left > 0) {
    if (left < 4) {
      emit(`[remaining length ${left} < 4]${INVALID}`);
      return;
    }
    emit(`\n\tneighbor ${dotted(bytes, cursor, name)}`);
    cursor += 4;
    left -= 4;
  }
}

function dvmrpReport(bytes: readonly number[], at: number, length: number, name: AddressName, emit: (text: string) => void): void {
  let cursor = at;
  let left = length;
  while (left > 0) {
    if (left < 3) {
      emit(` [length ${left} < 3]${INVALID}`);
      return;
    }
    const mask = [255, u8(bytes, cursor), u8(bytes, cursor + 1), u8(bytes, cursor + 2)];
    let width = 1;
    if (u8(bytes, cursor)) width = 2;
    if (u8(bytes, cursor + 1)) width = 3;
    if (u8(bytes, cursor + 2)) width = 4;
    emit(`\n\tMask ${name(mask.join('.'))}`);
    cursor += 3;
    left -= 3;
    let done: number;
    do {
      if (left < width + 1) {
        emit(`\n\t  [Truncated Report]${INVALID}`);
        return;
      }
      const origin = [0, 0, 0, 0];
      for (let i = 0; i < width; i++) origin[i] = u8(bytes, cursor + i);
      cursor += width;
      const metric = u8(bytes, cursor);
      cursor += 1;
      done = metric & 0x80;
      emit(`\n\t  ${name(origin.join('.'))} metric ${metric & 0x7f}`);
      left -= width + 1;
    } while (!done);
  }
}

function dvmrpNeighbors(bytes: readonly number[], at: number, length: number, name: AddressName, emit: (text: string) => void): void {
  let cursor = at;
  let left = length;
  while (left > 0) {
    if (left < 7) {
      emit(` [length ${left} < 7]${INVALID}`);
      return;
    }
    const local = cursor;
    const metric = u8(bytes, cursor + 4);
    const threshold = u8(bytes, cursor + 5);
    let count = u8(bytes, cursor + 6);
    cursor += 7;
    left -= 7;
    while (--count >= 0) {
      if (left < 4) {
        emit(` [length ${left} < 4]${INVALID}`);
        return;
      }
      emit(` [${dotted(bytes, local, name)} ->`);
      emit(` ${dotted(bytes, cursor, name)}, (${metric}/${threshold})]`);
      cursor += 4;
      left -= 4;
    }
  }
}

function dvmrpNeighbors2(bytes: readonly number[], at: number, length: number, major: number, minor: number, name: AddressName, emit: (text: string) => void): void {
  emit(` (v ${major}.${minor}):`);
  let cursor = at;
  let left = length;
  while (left > 0) {
    if (left < 8) {
      emit(` [length ${left} < 8]${INVALID}`);
      return;
    }
    const local = cursor;
    const metric = u8(bytes, cursor + 4);
    const threshold = u8(bytes, cursor + 5);
    const flags = u8(bytes, cursor + 6);
    let count = u8(bytes, cursor + 7);
    cursor += 8;
    left -= 8;
    while (--count >= 0 && left > 0) {
      if (left < 4) {
        emit(` [length ${left} < 4]${INVALID}`);
        return;
      }
      emit(` [${dotted(bytes, local, name)} -> `);
      emit(`${dotted(bytes, cursor, name)} (${metric}/${threshold}`);
      for (const [bit, text] of DVMRP_NEIGHBOR_FLAGS) if (flags & bit) emit(text);
      emit(')]');
      cursor += 4;
      left -= 4;
    }
    if (count !== -1) {
      emit(` [invalid ncount]${INVALID}`);
      return;
    }
  }
}

function dvmrp(bytes: readonly number[], length: number, verbose: number, name: AddressName, emit: (text: string) => void): void {
  const type = u8(bytes, 1);
  const at = IGMP_HEADER_BYTES;
  const left = length - IGMP_HEADER_BYTES;
  emit(` ${DVMRP_TYPES[type] ?? `[type ${type}]`}`);
  switch (type) {
    case 1:
      if (verbose) dvmrpProbe(bytes, at, left, verbose, name, emit);
      break;
    case 2:
      if (verbose > 1) dvmrpReport(bytes, at, left, name, emit);
      break;
    case 4:
      dvmrpNeighbors(bytes, at, left, name, emit);
      break;
    case 6:
      dvmrpNeighbors2(bytes, at, left, u8(bytes, 7), u8(bytes, 6), name, emit);
      break;
    case 7:
      emit(` src ${dotted(bytes, at, name)} grp ${dotted(bytes, at + 4, name)} timer ${unsignedRelativeTime(u32(bytes, at + 8))}`);
      break;
    case 8:
    case 9:
      emit(` src ${dotted(bytes, at, name)} grp ${dotted(bytes, at + 4, name)}`);
      break;
    default:
      break;
  }
}

class Pimv1Trunc extends Error {}

const PIMV1_TYPES: Readonly<Record<number, string>> = {
  0: 'Query', 1: 'Register', 2: 'Register-Stop', 3: 'Join/Prune', 4: 'RP-reachable', 5: 'Assert', 6: 'Graft', 7: 'Graft-ACK',
};
const PIMV1_MODES: Readonly<Record<number, string>> = { 0: ' Dense-mode', 1: ' Sparse-mode', 2: ' Sparse-Dense-mode' };

function pimv1JoinPrune(bytes: readonly number[], start: number, available: number, verbose: number, name: AddressName, emit: (text: string) => void): void {
  let at = start;
  let left = available;
  const need = (count: number): void => { if (left < count) throw new Pimv1Trunc(); };
  if (bytes.length >= at + 30 && u8(bytes, at + 11) === 1 && u16(bytes, at + 20) + u16(bytes, at + 22) === 1) {
    emit(` RPF ${dotted(bytes, at, name)} `);
    const hold = u16(bytes, at + 6);
    if (hold !== 180) emit(`Hold ${unsignedRelativeTime(hold)}`);
    emit(`${u16(bytes, at + 20) !== 0 ? 'Join' : 'Prune'} (${dotted(bytes, at + 26, name)}/${u8(bytes, at + 25) & 0x3f}, ${dotted(bytes, at + 12, name)}`);
    if (u32(bytes, at + 16) !== 0xffffffff) emit(`/${dotted(bytes, at + 16, name)}`);
    emit(`) ${u8(bytes, at + 24) & 0x01 ? 'Sparse' : 'Dense'}${u8(bytes, at + 25) & 0x80 ? ' WC' : ''} ${u8(bytes, at + 25) & 0x40 ? 'RP' : 'SPT'}`);
    return;
  }
  need(4);
  if (verbose > 1) emit('\n');
  emit(` Upstream Nbr: ${dotted(bytes, at, name)}`);
  at += 4; left -= 4;
  need(4);
  if (verbose > 1) emit('\n');
  emit(` Hold time: ${unsignedRelativeTime(u16(bytes, at + 2))}`);
  if (verbose < 2) return;
  at += 4; left -= 4;
  need(4);
  let groups = u8(bytes, at + 3);
  at += 4; left -= 4;
  while (groups !== 0) {
    need(4);
    emit(`\n\tGroup: ${dotted(bytes, at, name)}`);
    at += 4; left -= 4;
    need(4);
    if (u32(bytes, at) !== 0xffffffff) emit(`/${dotted(bytes, at, name)}`);
    at += 4; left -= 4;
    need(4);
    const joined = u16(bytes, at);
    const pruned = u16(bytes, at + 2);
    emit(` joined: ${joined} pruned: ${pruned}`);
    at += 4; left -= 4;
    for (let index = 0; index < joined + pruned; index++) {
      need(6);
      emit(`\n\t${index < joined ? 'Join ' : 'Prune'} ${u8(bytes, at) & 0x01 ? 'Sparse ' : 'Dense '}${u8(bytes, at + 1) & 0x80 ? 'WC ' : ''}${u8(bytes, at + 1) & 0x40 ? 'RP ' : 'SPT '}${dotted(bytes, at + 2, name)}/${u8(bytes, at + 1) & 0x3f}`);
      at += 6; left -= 6;
    }
    groups--;
  }
}

function pimv1(bytes: readonly number[], length: number, verbose: number, name: AddressName, emit: (text: string) => void): void {
  const type = u8(bytes, 1);
  emit(` ${PIMV1_TYPES[type] ?? `[type ${type}]`}`);
  if (type === 0) {
    if (bytes.length > 8) emit(PIMV1_MODES[u8(bytes, 8) >> 4] ?? ` mode-${u8(bytes, 8) >> 4}`);
    if (verbose > 0) {
      emit(' (Hold-time ');
      emit(`${unsignedRelativeTime(u16(bytes, 10))})`);
    }
  } else if (type === 1) {
    if (bytes.length < 28) throw new Pimv1Trunc();
    emit(` for ${dotted(bytes, 20, name)} > ${dotted(bytes, 24, name)}`);
  } else if (type === 2) {
    emit(` for ${dotted(bytes, 8, name)} > ${dotted(bytes, 12, name)}`);
  } else if (type === 4) {
    if (verbose > 0) {
      emit(` group ${dotted(bytes, 8, name)}`);
      if (u32(bytes, 12) !== 0xffffffff) emit(`/${dotted(bytes, 12, name)}`);
      emit(` RP ${dotted(bytes, 16, name)} hold ${unsignedRelativeTime(u16(bytes, 22))}`);
    }
  } else if (type === 5) {
    emit(` for ${dotted(bytes, 16, name)} > ${dotted(bytes, 8, name)}`);
    if (u32(bytes, 12) !== 0xffffffff) emit(`/${dotted(bytes, 12, name)}`);
    emit(` ${u8(bytes, 20) & 0x80 ? 'RP-tree' : 'SPT'} pref ${u32(bytes, 20) & 0x7fffffff} metric ${u32(bytes, 24)}`);
  } else if (type === 3 || type === 6 || type === 7) {
    if (verbose > 0) {
      if (length < 8) throw new Pimv1Trunc();
      pimv1JoinPrune(bytes, 8, length - 8, verbose, name, emit);
    }
  }
  if ((u8(bytes, 4) >> 4) !== 1) emit(` [v${u8(bytes, 4) >> 4}]`);
}

function mtrace(typeName: string, bytes: readonly number[], length: number, name: AddressName, emit: (text: string) => void): void {
  if (length < IGMP_HEADER_BYTES + MTRACE_QUERY_BYTES) {
    emit(` [invalid len ${length}]`);
    return;
  }
  const query = IGMP_HEADER_BYTES;
  const queryId = (u8(bytes, query + 13) << 16) | (u8(bytes, query + 14) << 8) | u8(bytes, query + 15);
  emit(`${typeName} ${queryId}: ${dotted(bytes, query, name)} to ${dotted(bytes, query + 4, name)} reply-to ${dotted(bytes, query + 8, name)}`);
  if (((u32(bytes, query + 8) & 0xf0000000) >>> 0) === 0xe0000000) emit(` with-ttl ${u8(bytes, query + 12)}`);
}

function print(bytes: readonly number[], length: number, verbose: number, quiet: boolean, name: AddressName, emit: (text: string) => void): void {
  if (quiet) {
    emit('igmp');
    return;
  }
  const type = u8(bytes, 0);
  if (type === 0x11) {
    emit('igmp query');
    if (length >= V3_QUERY_MIN_BYTES) versionThreeQuery(bytes, length, verbose, name, emit);
    else {
      const response = u8(bytes, 1);
      if (response !== 0) {
        emit(' v2');
        if (response !== IGMP_V1_DEFAULT_RESPONSE) emit(` [max resp time ${response}]`);
      } else emit(' v1');
      if (u32(bytes, 4) !== 0) emit(` [gaddr ${dotted(bytes, 4, name)}]`);
      if (length !== 8) emit(` [len ${length}]`);
    }
  } else if (type === 0x12) {
    emit(`igmp v1 report ${dotted(bytes, 4, name)}`);
    if (length !== 8) emit(` [len ${length}]`);
  } else if (type === 0x16) {
    emit(`igmp v2 report ${dotted(bytes, 4, name)}`);
  } else if (type === 0x22) {
    emit('igmp v3 report');
    versionThreeReport(bytes, length, verbose, name, emit);
  } else if (type === 0x17) {
    emit(`igmp leave ${dotted(bytes, 4, name)}`);
  } else if (type === 0x13) {
    emit('igmp dvmrp');
    if (length < IGMP_HEADER_BYTES) emit(` [len ${length}]`);
    else {
      try {
        dvmrp(bytes, length, verbose, name, emit);
      } catch (error) {
        if (error instanceof Truncated) emit(DVMRP_TRUNCATED);
        else throw error;
        return;
      }
    }
  } else if (type === 0x14) {
    emit('igmp pimv1');
    try {
      pimv1(bytes, length, verbose, name, emit);
    } catch (error) {
      if (error instanceof Pimv1Trunc) emit(PIMV1_TRUNCATED);
      else if (error instanceof Truncated) { emit(PIMV1_TRUNCATED); return; }
      else throw error;
    }
  } else if (type === 0x1e) {
    mtrace('mresp', bytes, length, name, emit);
  } else if (type === 0x1f) {
    mtrace('mtrace', bytes, length, name, emit);
  } else {
    emit(`igmp-${type}`);
  }
  if (verbose > 0 && length >= 4 && bytes.length >= length && internetChecksum(bytes.slice(0, length)) !== 0) {
    emit(` bad igmp cksum ${u16(bytes, 2).toString(16)}!`);
  }
}

export function igmpText(bytes: readonly number[], length: number, verbose: number, quiet: boolean, name: AddressName): string {
  let text = '';
  try {
    print(bytes, length, verbose, quiet, name, (piece) => { text += piece; });
  } catch (error) {
    if (error instanceof Truncated) return text + TRUNCATED;
    throw error;
  }
  return text;
}
