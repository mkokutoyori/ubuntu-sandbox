import { hex, hex8, invalidHex4, decimal, table, tok, OfPrinter, OF_HEADER_BYTES, type OfDecoder, type OfMessageInfo } from './TcpdumpOpenflow10';
import * as T from './TcpdumpOpenflow13Tables';

const OFPPC_U = ~(0x01 | 0x04 | 0x20 | 0x40) >>> 0;
const OFPPS_U = ~0x07 >>> 0;
const OFPPF_U = ~0xffff >>> 0;
const OFPCAP_U = ~(0x01 | 0x02 | 0x04 | 0x08 | 0x20 | 0x40 | 0x100) >>> 0;
const OF_BIT_VER_U = ~0x3f >>> 0;
const ASYNC_OFPR_U = ~0x07 >>> 0;
const ASYNC_OFPPR_U = ~0x07 >>> 0;
const HELLO_ELEMENT_MINIMUM = 4;
const OFPHET_VERSIONBITMAP = 1;
const MAX_PORT_NAME_BYTES = 16;

const NAMES = {
  config: table(T.OFP_CONFIG_STR), tableType: table(T.OFPTT_STR), controllerMaxLength: table(T.OFPCML_STR), helloElement: table(T.OFPHET_STR), port: table(T.OFPP_STR),
  role: table(T.OFPCR_STR), portReason: table(T.OFPPR_STR), errorType: table(T.OFPET_STR),
};

const ERROR_CODES: Readonly<Record<number, ReadonlyMap<number, string>>> = {
  0: table(T.OFPHFC_STR), 1: table(T.OFPBRC_STR), 2: table(T.OFPBAC_STR), 3: table(T.OFPBIC_STR), 4: table(T.OFPBMC_STR), 5: table(T.OFPFMFC_STR),
  6: table(T.OFPGMFC_STR), 7: table(T.OFPPMFC_STR), 8: table(T.OFPTMFC_STR), 9: table(T.OFPQOFC_STR), 10: table(T.OFPSCFC_STR), 11: table(T.OFPRRFC_STR),
  12: table(T.OFPMMFC_STR), 13: table(T.OFPTFFC_STR),
};

function port(p: OfPrinter, start: number): void {
  let cp = start;
  p.emit(`\n\t  port_no ${tok(NAMES.port, p.u32(cp), decimal)}`);
  cp += 4;
  cp += 4;
  p.emit(`, hw_addr ${p.mac(cp)}`);
  cp += 6;
  cp += 2;
  p.quotedJnp(', name ', cp, MAX_PORT_NAME_BYTES);
  cp += MAX_PORT_NAME_BYTES;
  if (p.context.verbose < 2) {
    p.need(cp, 32);
    return;
  }
  p.emit(`\n\t   config ${hex8(p.u32(cp))}`);
  p.bitmap(T.OFPPC_BM, p.u32(cp), OFPPC_U);
  cp += 4;
  p.emit(`\n\t   state ${hex8(p.u32(cp))}`);
  p.bitmap(T.OFPPS_BM, p.u32(cp), OFPPS_U);
  cp += 4;
  for (const name of ['curr', 'advertised', 'supported', 'peer']) {
    p.emit(`\n\t   ${name} ${hex8(p.u32(cp))}`);
    p.bitmap(T.OFPPF_BM, p.u32(cp), OFPPF_U);
    cp += 4;
  }
  p.emit(`\n\t   curr_speed ${p.u32(cp)}kbps`);
  cp += 4;
  p.emit(`\n\t   max_speed ${p.u32(cp)}kbps`);
}

function featuresReply(p: OfPrinter, start: number): void {
  let cp = start;
  p.emit(`\n\t dpid 0x${hex(p.u64(cp), 16)}`);
  cp += 8;
  p.emit(`, n_buffers ${p.u32(cp)}`);
  cp += 4;
  p.emit(`, n_tables ${p.u8(cp)}`);
  cp += 1;
  p.emit(`, auxiliary_id ${p.u8(cp)}`);
  cp += 1;
  cp += 2;
  p.emit(`\n\t capabilities ${hex8(p.u32(cp))}`);
  p.bitmap(T.OFP_CAPABILITIES_BM, p.u32(cp), OFPCAP_U);
  cp += 4;
  p.need(cp, 4);
}

function switchConfig(p: OfPrinter, cp: number): void {
  p.emit(`\n\t flags ${tok(NAMES.config, p.u16(cp), invalidHex4)}`);
  p.emit(`, miss_send_len ${tok(NAMES.controllerMaxLength, p.u16(cp + 2), decimal)}`);
}

function tableMod(p: OfPrinter, cp: number): void {
  p.emit(`\n\t table_id ${tok(NAMES.tableType, p.u8(cp), decimal)}`);
  p.emit(`, config ${hex8(p.u32(cp + 4))}`);
}

function roleMessage(p: OfPrinter, cp: number): void {
  p.emit(`\n\t role ${tok(NAMES.role, p.u32(cp), (v) => `invalid (0x${hex(v, 8)})`)}`);
  p.emit(`, generation_id 0x${hex(p.u64(cp + 8), 16)}`);
}

function asyncMessage(p: OfPrinter, start: number): void {
  let cp = start;
  const fields: readonly (readonly [string, readonly (readonly [number, string])[], number])[] = [
    ['packet_in_mask[EM]', T.ASYNC_OFPR_BM, ASYNC_OFPR_U], ['packet_in_mask[S]', T.ASYNC_OFPR_BM, ASYNC_OFPR_U],
    ['port_status_mask[EM]', T.ASYNC_OFPPR_BM, ASYNC_OFPPR_U], ['port_status_mask[S]', T.ASYNC_OFPPR_BM, ASYNC_OFPPR_U],
    ['flow_removed_mask[EM]', T.ASYNC_OFPPR_BM, ASYNC_OFPPR_U], ['flow_removed_mask[S]', T.ASYNC_OFPPR_BM, ASYNC_OFPPR_U],
  ];
  for (const [label, tokens, unassigned] of fields) {
    p.emit(`\n\t ${label} ${hex8(p.u32(cp))}`);
    p.bitmap(tokens, p.u32(cp), unassigned);
    cp += 4;
  }
}

function portMod(p: OfPrinter, start: number): void {
  let cp = start;
  p.emit(`\n\t port_no ${tok(NAMES.port, p.u32(cp), decimal)}`);
  cp += 4;
  cp += 4;
  p.emit(`, hw_addr ${p.mac(cp)}`);
  cp += 6;
  cp += 2;
  p.emit(`\n\t  config ${hex8(p.u32(cp))}`);
  p.bitmap(T.OFPPC_BM, p.u32(cp), OFPPC_U);
  cp += 4;
  p.emit(`\n\t  mask ${hex8(p.u32(cp))}`);
  p.bitmap(T.OFPPC_BM, p.u32(cp), OFPPC_U);
  cp += 4;
  p.emit(`\n\t  advertise ${hex8(p.u32(cp))}`);
  p.bitmap(T.OFPPF_BM, p.u32(cp), OFPPF_U);
  cp += 4;
  p.need(cp, 4);
}

function portStatus(p: OfPrinter, start: number): void {
  p.emit(`\n\t reason ${tok(NAMES.portReason, p.u8(start), () => "invalid (0x02x)")}`);
  port(p, start + 8);
}

function helloElements(p: OfPrinter, start: number, length: number): void {
  let cp = start;
  let len = length;
  const fwd = (n: number): void => {
    cp += n;
    len -= n;
  };
  while (len) {
    if (len < HELLO_ELEMENT_MINIMUM) return p.invalidThenCheck(cp, len);
    const type = p.u16(cp);
    fwd(2);
    p.emit(`\n\t type ${tok(NAMES.helloElement, type, (v) => `unknown (0x${hex(v, 4)})`)}`);
    const bitmapLength = p.u16(cp);
    fwd(2);
    p.emit(`, length ${bitmapLength}`);
    if (bitmapLength < HELLO_ELEMENT_MINIMUM || bitmapLength > HELLO_ELEMENT_MINIMUM + len) return p.invalidThenCheck(cp, len);
    if (type === OFPHET_VERSIONBITMAP) {
      if (bitmapLength === HELLO_ELEMENT_MINIMUM + 4) {
        const bitmap = p.u32(cp);
        p.emit(`, bitmap ${hex8(bitmap)}`);
        p.bitmap(T.OFVERBM_STR, bitmap, OF_BIT_VER_U);
      } else {
        p.emit(' (bogus)');
        p.need(cp, bitmapLength - HELLO_ELEMENT_MINIMUM);
      }
    } else {
      p.need(cp, bitmapLength - HELLO_ELEMENT_MINIMUM);
    }
    fwd(bitmapLength - HELLO_ELEMENT_MINIMUM);
  }
}

function experimenterMessage(p: OfPrinter, start: number, length: number): void {
  let cp = start;
  const experimenter = p.u32(cp);
  cp += 4;
  p.emit(`\n\t experimenter ${hex8(experimenter)} (${p.vendorName(experimenter)})`);
  p.emit(`, exp_type ${hex8(p.u32(cp))}`);
  cp += 4;
  p.data(cp, length - 8);
}

function queueGetConfigRequest(p: OfPrinter, cp: number): void {
  p.emit(`\n\t port ${tok(NAMES.port, p.u32(cp), decimal)}`);
  p.need(cp + 4, 4);
}

function error(p: OfPrinter, start: number, length: number): void {
  let cp = start;
  const type = p.u16(cp);
  cp += 2;
  p.emit(`\n\t type ${tok(NAMES.errorType, type, invalidHex4)}`);
  const code = p.u16(cp);
  cp += 2;
  const codes = ERROR_CODES[type];
  if (codes !== undefined) p.emit(`, code ${tok(codes, code, invalidHex4)}`);
  else p.emit(`, code ${invalidHex4(code)}`);
  p.data(cp, length - 4);
}

const dataDecoder: OfDecoder = (p, cp, len) => p.data(cp, len);
const named = (name: string): OfMessageInfo => ({ name, decoder: null, requirement: 'none', value: 0 });
const fixedEmpty = (name: string): OfMessageInfo => ({ name, decoder: null, requirement: 'fixed', value: 0 });

const MESSAGES: readonly OfMessageInfo[] = [
  { name: 'HELLO', decoder: helloElements, requirement: 'minimum', value: 0 },
  { name: 'ERROR', decoder: error, requirement: 'minimum', value: 12 - OF_HEADER_BYTES },
  { name: 'ECHO_REQUEST', decoder: dataDecoder, requirement: 'minimum', value: 0 },
  { name: 'ECHO_REPLY', decoder: dataDecoder, requirement: 'minimum', value: 0 },
  { name: 'EXPERIMENTER', decoder: experimenterMessage, requirement: 'minimum', value: 16 - OF_HEADER_BYTES },
  fixedEmpty('FEATURES_REQUEST'),
  { name: 'FEATURES_REPLY', decoder: (p, cp) => featuresReply(p, cp), requirement: 'fixed', value: 32 - OF_HEADER_BYTES },
  fixedEmpty('GET_CONFIG_REQUEST'),
  { name: 'GET_CONFIG_REPLY', decoder: (p, cp) => switchConfig(p, cp), requirement: 'fixed', value: 12 - OF_HEADER_BYTES },
  { name: 'SET_CONFIG', decoder: (p, cp) => switchConfig(p, cp), requirement: 'fixed', value: 12 - OF_HEADER_BYTES },
  named('PACKET_IN'),
  named('FLOW_REMOVED'),
  { name: 'PORT_STATUS', decoder: (p, cp) => portStatus(p, cp), requirement: 'fixed', value: 80 - OF_HEADER_BYTES },
  named('PACKET_OUT'),
  named('FLOW_MOD'),
  named('GROUP_MOD'),
  { name: 'PORT_MOD', decoder: (p, cp) => portMod(p, cp), requirement: 'fixed', value: 40 - OF_HEADER_BYTES },
  { name: 'TABLE_MOD', decoder: (p, cp) => tableMod(p, cp), requirement: 'fixed', value: 16 - OF_HEADER_BYTES },
  named('MULTIPART_REQUEST'),
  named('MULTIPART_REPLY'),
  fixedEmpty('BARRIER_REQUEST'),
  fixedEmpty('BARRIER_REPLY'),
  { name: 'QUEUE_GET_CONFIG_REQUEST', decoder: (p, cp) => queueGetConfigRequest(p, cp), requirement: 'fixed', value: 16 - OF_HEADER_BYTES },
  named('QUEUE_GET_CONFIG_REPLY'),
  { name: 'ROLE_REQUEST', decoder: (p, cp) => roleMessage(p, cp), requirement: 'fixed', value: 24 - OF_HEADER_BYTES },
  { name: 'ROLE_REPLY', decoder: (p, cp) => roleMessage(p, cp), requirement: 'fixed', value: 24 - OF_HEADER_BYTES },
  fixedEmpty('GET_ASYNC_REQUEST'),
  { name: 'GET_ASYNC_REPLY', decoder: (p, cp) => asyncMessage(p, cp), requirement: 'fixed', value: 32 - OF_HEADER_BYTES },
  { name: 'SET_ASYNC', decoder: (p, cp) => asyncMessage(p, cp), requirement: 'fixed', value: 32 - OF_HEADER_BYTES },
  named('METER_MOD'),
];

export function of13MessageInfo(type: number): OfMessageInfo | null {
  return MESSAGES[type] ?? null;
}
