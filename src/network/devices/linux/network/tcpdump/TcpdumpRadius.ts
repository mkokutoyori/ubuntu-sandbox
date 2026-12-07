import { eapText } from './TcpdumpEap';
import { hexAndAsciiLines, hexPrintLines, printableByte } from './TcpdumpHex';
import { ntpTimestampText } from './TcpdumpNtp';
import {
  BLPR_BM, ERRORCAUSETYPE, LOCATION_INFORMATION_CODE_VECTOR, LOCATION_INFORMATION_ENTITY_VECTOR, OPERATOR_NAME_VECTOR, RADIUS_ATTRIBUTES,
  RADIUS_COMMAND_VALUES, RFC4675_TAGGED, SMI_VENDORS, SUBTYPE_TABLES,
} from './TcpdumpRadiusTables';
import { bitTokens, ipv6Text } from './TcpdumpTokens';
import { Truncated } from './TcpdumpTruncated';

type AddressName = (address: string) => string;

const MINIMUM_LENGTH = 20;
const TRUNCATED = '[|radius]';

const ATTRIBUTE_FRAMED_IP_ADDRESS = 8;
const ATTRIBUTE_LOGIN_IP_HOST = 14;
const ATTRIBUTE_FRAMED_IPX = 23;
const ATTRIBUTE_SESSION_TIMEOUT = 27;
const ATTRIBUTE_IDLE_TIMEOUT = 28;
const ATTRIBUTE_FRAMED_ATALK_LINK = 37;
const ATTRIBUTE_FRAMED_ATALK_NETWORK = 38;
const ATTRIBUTE_ACCT_DELAY = 41;
const ATTRIBUTE_ACCT_SESSION_TIME = 46;
const ATTRIBUTE_EGRESS_VLAN_ID = 56;
const ATTRIBUTE_EGRESS_VLAN_NAME = 58;
const ATTRIBUTE_TUNNEL_TYPE = 64;
const ATTRIBUTE_TUNNEL_MEDIUM = 65;
const ATTRIBUTE_TUNNEL_CLIENT_END = 66;
const ATTRIBUTE_TUNNEL_SERVER_END = 67;
const ATTRIBUTE_TUNNEL_PASSWORD = 69;
const ATTRIBUTE_ARAP_PASSWORD = 70;
const ATTRIBUTE_ARAP_FEATURES = 71;
const ATTRIBUTE_EAP_MESSAGE = 79;
const ATTRIBUTE_TUNNEL_PRIVATE_GROUP = 81;
const ATTRIBUTE_TUNNEL_ASSIGNMENT = 82;
const ATTRIBUTE_TUNNEL_PREFERENCE = 83;
const ATTRIBUTE_ARAP_CHALLENGE_RESPONSE = 84;
const ATTRIBUTE_ACCT_INTERIM_INTERVAL = 85;
const ATTRIBUTE_TUNNEL_CLIENT_AUTH = 90;
const ATTRIBUTE_TUNNEL_SERVER_AUTH = 91;
const ATTRIBUTE_ERROR_CAUSE = 101;
const TIMEOUT_ATTRIBUTES = new Set([ATTRIBUTE_SESSION_TIMEOUT, ATTRIBUTE_IDLE_TIMEOUT, ATTRIBUTE_ACCT_DELAY, ATTRIBUTE_ACCT_SESSION_TIME, ATTRIBUTE_ACCT_INTERIM_INTERVAL]);
const TAGGED_STRING_ATTRIBUTES = new Set([
  ATTRIBUTE_TUNNEL_CLIENT_END, ATTRIBUTE_TUNNEL_SERVER_END, ATTRIBUTE_TUNNEL_PRIVATE_GROUP, ATTRIBUTE_TUNNEL_ASSIGNMENT,
  ATTRIBUTE_TUNNEL_CLIENT_AUTH, ATTRIBUTE_TUNNEL_SERVER_AUTH,
]);

const MIP6_FEATURES: ReadonlyArray<readonly [bigint, string]> = [
  [0x0000000000000001n, 'MIP6_INTEGRATED'], [0x0000000000000002n, 'LOCAL_HOME_AGENT_ASSIGNMENT'], [0x0000010000000000n, 'PMIP6_SUPPORTED'],
  [0x0000020000000000n, 'IP4_HOA_SUPPORTED'], [0x0000040000000000n, 'LOCAL_MAG_ROUTING_SUPPORTED'], [0x0000080000000000n, 'ASSIGN_LOCAL_IP'],
  [0x0000100000000000n, 'MIP4_SUPPORTED'], [0x0000200000000000n, 'OPTIMIZED_IDLE_MODE_MOBILITY'], [0x0000400000000000n, 'GTPv2_SUPPORTED'],
  [0x0000800000000000n, 'IP4_TRANSPORT_SUPPORTED'], [0x0001000000000000n, 'IP4_HOA_ONLY_SUPPORTED'], [0x0002000000000000n, 'INTER_MAG_ROUTING_SUPPORTED'],
];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function u8(bytes: readonly number[], at: number): number {
  if (at < 0 || at >= bytes.length) throw new Truncated();
  return bytes[at];
}

function u16(bytes: readonly number[], at: number): number {
  return (u8(bytes, at) << 8) | u8(bytes, at + 1);
}

function u24(bytes: readonly number[], at: number): number {
  return (u16(bytes, at) << 8) | u8(bytes, at + 2);
}

function u32(bytes: readonly number[], at: number): number {
  return ((u16(bytes, at) << 16) | u16(bytes, at + 2)) >>> 0;
}

function hex2(value: number): string {
  return value.toString(16).padStart(2, '0');
}

function lookup(names: Readonly<Record<number, string>>, value: number, fallback: string): string {
  return names[value] ?? fallback;
}

function tokenList(names: Readonly<Record<number, string>>): Array<readonly [number, string]> {
  return Object.entries(names).map(([value, name]) => [Number(value), name] as const);
}

function printableRun(bytes: readonly number[], at: number, length: number): string {
  let text = '';
  for (let i = 0; i < length; i++) text += printableByte(u8(bytes, at + i));
  return text;
}

function dottedQuad(bytes: readonly number[], at: number, name: AddressName): string {
  return name(`${u8(bytes, at)}.${u8(bytes, at + 1)}.${u8(bytes, at + 2)}.${u8(bytes, at + 3)}`);
}

function stringAttribute(code: number, bytes: readonly number[], start: number, size: number): string {
  let at = start;
  let length = size;
  let text = '';
  u8(bytes, at + length - 1);
  if (code === ATTRIBUTE_TUNNEL_PASSWORD) {
    if (length < 3) throw new Truncated();
    text += u8(bytes, at) !== 0 && u8(bytes, at) <= 0x1f ? `Tag[${u8(bytes, at)}] ` : 'Tag[Unused] ';
    at += 1;
    length -= 1;
    text += `Salt ${u16(bytes, at)} `;
    at += 2;
    length -= 2;
  } else if (TAGGED_STRING_ATTRIBUTES.has(code)) {
    if (u8(bytes, at) <= 0x1f) {
      if (length < 1) throw new Truncated();
      text += u8(bytes, at) !== 0 ? `Tag[${u8(bytes, at)}] ` : 'Tag[Unused] ';
      at += 1;
      length -= 1;
    }
  } else if (code === ATTRIBUTE_EGRESS_VLAN_NAME) {
    if (length < 1) throw new Truncated();
    text += `${lookup(RFC4675_TAGGED, u8(bytes, at), 'Unknown tag')} (0x${hex2(u8(bytes, at))}) `;
    at += 1;
    length -= 1;
  } else if (code === ATTRIBUTE_EAP_MESSAGE) {
    if (length < 1) throw new Truncated();
    return eapText(bytes, at, length);
  }
  for (let i = 0; i < length && u8(bytes, at) !== 0; i++, at++) {
    const byte = u8(bytes, at);
    text += byte >= 0x20 && byte <= 0x7e ? String.fromCharCode(byte) : '.';
  }
  return text;
}

function vendorAttribute(bytes: readonly number[], start: number, size: number): string {
  let at = start;
  let length = size;
  if (length < 4) throw new Truncated();
  const vendor = u32(bytes, at);
  at += 4;
  length -= 4;
  let text = `Vendor: ${lookup(SMI_VENDORS, vendor, 'Unknown')} (${vendor})`;
  while (length >= 2) {
    const vendorType = u8(bytes, at);
    let vendorLength = u8(bytes, at + 1);
    if (vendorLength < 2) return `${text}\n\t    Vendor Attribute: ${vendorType}, Length: ${vendorLength} (bogus, must be >= 2)`;
    if (vendorLength > length) return `${text}\n\t    Vendor Attribute: ${vendorType}, Length: ${vendorLength} (bogus, goes past end of vendor-specific attribute)`;
    at += 2;
    vendorLength -= 2;
    length -= 2;
    u8(bytes, at + vendorLength - 1);
    text += `\n\t    Vendor Attribute: ${vendorType}, Length: ${vendorLength}, Value: `;
    for (let i = 0; i < vendorLength; i++, at++) {
      const byte = u8(bytes, at);
      text += byte >= 0x20 && byte <= 0x7e ? String.fromCharCode(byte) : '.';
    }
    length -= vendorLength;
  }
  return text;
}

function timeoutText(value: number): string {
  if (value < 60) return `${String(value).padStart(2, '0')} secs`;
  if (value < 3600) return `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')} min`;
  return `${String(Math.floor(value / 3600)).padStart(2, '0')}:${String(Math.floor((value % 3600) / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')} hours`;
}

function numberAttribute(code: number, bytes: readonly number[], at: number, length: number): string {
  if (length !== 4) return `ERROR: length ${length} != 4`;
  const row = RADIUS_ATTRIBUTES[code];
  if (row.size !== 0 && row.table !== null) {
    const table = SUBTYPE_TABLES[row.table];
    let text = '';
    let value: number;
    if (code === ATTRIBUTE_TUNNEL_TYPE || code === ATTRIBUTE_TUNNEL_MEDIUM) {
      text += u8(bytes, at) === 0 ? 'Tag[Unused] ' : `Tag[${u8(bytes, at)}] `;
      value = u24(bytes, at + 1);
    } else value = u32(bytes, at);
    return value <= row.size - 1 + row.first && value >= row.first ? `${text}${table[value] ?? '(null)'}` : `${text}#${value}`;
  }
  const value = u32(bytes, at);
  switch (code) {
    case ATTRIBUTE_FRAMED_IPX:
      return value === 0xfffffffe ? 'NAS Select' : String(value);
    case ATTRIBUTE_FRAMED_ATALK_LINK:
      return value !== 0 ? String(value) : 'Unnumbered';
    case ATTRIBUTE_FRAMED_ATALK_NETWORK:
      return value !== 0 ? String(value) : 'NAS assigned';
    case ATTRIBUTE_TUNNEL_PREFERENCE:
      return `${u8(bytes, at) !== 0 ? `Tag[${u8(bytes, at)}] ` : 'Tag[Unused] '}${u24(bytes, at + 1)}`;
    case ATTRIBUTE_EGRESS_VLAN_ID:
      return `${lookup(RFC4675_TAGGED, u8(bytes, at), 'Unknown tag')} (0x${hex2(u8(bytes, at))}) ${u24(bytes, at + 1)}`;
    default:
      return TIMEOUT_ATTRIBUTES.has(code) ? timeoutText(value) : String(value);
  }
}

function addressAttribute(code: number, bytes: readonly number[], at: number, length: number, name: AddressName): string {
  if (length !== 4) return `ERROR: length ${length} != 4`;
  if (code === ATTRIBUTE_FRAMED_IP_ADDRESS || code === ATTRIBUTE_LOGIN_IP_HOST) {
    const value = u32(bytes, at);
    if (value === 0xffffffff) return 'User Selected';
    if (value === 0xfffffffe) return 'NAS Select';
  }
  return dottedQuad(bytes, at, name);
}

function address6Attribute(bytes: readonly number[], at: number, length: number): string {
  if (length !== 16) return `ERROR: length ${length} != 16`;
  u8(bytes, at + 15);
  return ipv6Text(bytes, at);
}

function netmask6Attribute(bytes: readonly number[], at: number, length: number): string {
  if (length < 2 || length > 18) return `ERROR: length ${length} not in range (2..18)`;
  u8(bytes, at + length - 1);
  const prefix = u8(bytes, at + 1);
  if (prefix > 128) return `ERROR: netmask ${prefix} not in range (0..128)`;
  const padded = new Array<number>(16).fill(0);
  for (let i = 0; i < length - 2; i++) padded[i] = bytes[at + 2 + i];
  return `${ipv6Text(padded, 0)}/${prefix}${prefix > 8 * (length - 2) ? ' (inconsistent prefix length)' : ''}`;
}

function mip6HomeLinkPrefix(bytes: readonly number[], at: number, length: number): string {
  if (length !== 17) return `ERROR: length ${length} != 17`;
  u8(bytes, at + length - 1);
  const prefix = u8(bytes, at);
  if (prefix > 128) return `ERROR: netmask ${prefix} not in range (0..128)`;
  return `${ipv6Text(bytes, at + 1)}/${prefix}`;
}

function operatorName(bytes: readonly number[], at: number, length: number): string {
  u8(bytes, at + length - 1);
  if (length < 2) return `ERROR: length ${length} < 2`;
  return `[${lookup(OPERATOR_NAME_VECTOR, u8(bytes, at), `unknown namespace ${u8(bytes, at)}`)}] ${printableRun(bytes, at + 1, length - 1)}`;
}

function locationInformation(bytes: readonly number[], at: number, length: number): string {
  u8(bytes, at + length - 1);
  if (length < 21) return `ERROR: length ${length} < 21`;
  const code = u8(bytes, at + 2);
  const entity = u8(bytes, at + 3);
  return `index ${u16(bytes, at)}, code ${lookup(LOCATION_INFORMATION_CODE_VECTOR, code, `Unknown (${code})`)}, entity ${lookup(LOCATION_INFORMATION_ENTITY_VECTOR, entity, `Unknown (${entity})`)}, `
    + `sighting time ${ntpTimestampText(bytes, at + 4)}, time to live ${ntpTimestampText(bytes, at + 12)}, method "${printableRun(bytes, at + 20, length - 20)}"`;
}

function locationData(bytes: readonly number[], at: number, length: number): string {
  u8(bytes, at + length - 1);
  if (length < 3) return `ERROR: length ${length} < 3`;
  return `index ${u16(bytes, at)}, location${hexAndAsciiLines(bytes.slice(at + 2, at + length), '\n\t    ')}`;
}

function basicLocationPolicyRules(bytes: readonly number[], at: number, length: number): string {
  u8(bytes, at + length - 1);
  if (length < 10) return `ERROR: length ${length} < 10`;
  let text = `flags [${bitTokens(tokenList(BLPR_BM), u16(bytes, at))}], retention expires ${ntpTimestampText(bytes, at + 2)}`;
  if (length > 10) text += `, note well "${printableRun(bytes, at + 10, length - 10)}"`;
  return text;
}

function timeAttribute(bytes: readonly number[], at: number, length: number): string {
  if (length !== 4) return `ERROR: length ${length} != 4`;
  const date = new Date(u32(bytes, at) * 1000);
  return `${DAYS[date.getUTCDay()]} ${MONTHS[date.getUTCMonth()]} ${String(date.getUTCDate()).padStart(2, ' ')} ${String(date.getUTCHours()).padStart(2, '0')}:${String(date.getUTCMinutes()).padStart(2, '0')}:${String(date.getUTCSeconds()).padStart(2, '0')} ${date.getUTCFullYear()}`;
}

function vector64(bytes: readonly number[], at: number, length: number): string {
  if (length !== 8) return `ERROR: length ${length} != 8`;
  let value = 0n;
  for (let i = 0; i < 8; i++) value = (value << 8n) | BigInt(u8(bytes, at + i));
  return `[${MIP6_FEATURES.filter(([bit]) => (value & bit) !== 0n).map(([, label]) => label).join(', ')}]`;
}

function hexRun(bytes: readonly number[], at: number, length: number): string {
  let text = '';
  for (let i = 0; i < length; i++) text += u8(bytes, at + i).toString(16).toUpperCase().padStart(2, '0');
  return text;
}

function strangeAttribute(code: number, bytes: readonly number[], at: number, length: number): string {
  switch (code) {
    case ATTRIBUTE_ARAP_PASSWORD:
      if (length !== 16) return `ERROR: length ${length} != 16`;
      return `User_challenge (${hexRun(bytes, at, 8)}) User_resp(${hexRun(bytes, at + 8, 8)})`;
    case ATTRIBUTE_ARAP_FEATURES:
      if (length !== 14) return `ERROR: length ${length} != 14`;
      return `${u8(bytes, at) !== 0 ? 'User can change password' : 'User cannot change password'}, Min password length: ${u8(bytes, at + 1)}, created at: ${hexRun(bytes, at + 2, 4)}, expires in: ${hexRun(bytes, at + 6, 4)}, Current Time: ${hexRun(bytes, at + 10, 4)}`;
    case ATTRIBUTE_ARAP_CHALLENGE_RESPONSE:
      if (length < 8) return `ERROR: length ${length} != 8`;
      return hexRun(bytes, at, 8);
    case ATTRIBUTE_ERROR_CAUSE: {
      if (length !== 4) return `Error: length ${length} != 4`;
      const cause = u32(bytes, at);
      return `Error cause ${cause}: ${lookup(ERRORCAUSETYPE, cause, `Error-Cause ${cause} not known`)}`;
    }
    default:
      return '';
  }
}

function attributeValue(printer: string, code: number, bytes: readonly number[], at: number, length: number, name: AddressName): string {
  switch (printer) {
    case 'print_attr_string': return stringAttribute(code, bytes, at, length);
    case 'print_attr_num': return numberAttribute(code, bytes, at, length);
    case 'print_vendor_attr': return vendorAttribute(bytes, at, length);
    case 'print_attr_address': return addressAttribute(code, bytes, at, length, name);
    case 'print_attr_address6': return address6Attribute(bytes, at, length);
    case 'print_attr_netmask6': return netmask6Attribute(bytes, at, length);
    case 'print_attr_mip6_home_link_prefix': return mip6HomeLinkPrefix(bytes, at, length);
    case 'print_attr_operator_name': return operatorName(bytes, at, length);
    case 'print_attr_location_information': return locationInformation(bytes, at, length);
    case 'print_attr_location_data': return locationData(bytes, at, length);
    case 'print_basic_location_policy_rules': return basicLocationPolicyRules(bytes, at, length);
    case 'print_attr_time': return timeAttribute(bytes, at, length);
    case 'print_attr_vector64': return vector64(bytes, at, length);
    case 'print_attr_strange': return strangeAttribute(code, bytes, at, length);
    default: return '';
  }
}

function attributesText(bytes: readonly number[], start: number, total: number, verbose: number, name: AddressName): string {
  let text = '';
  let at = start;
  let left = total;
  while (left > 0) {
    if (left < 2 || at + 2 > bytes.length) { text += ` ${TRUNCATED}`; break; }
    const type = u8(bytes, at);
    const length = u8(bytes, at + 1);
    const row = type !== 0 && type < RADIUS_ATTRIBUTES.length ? RADIUS_ATTRIBUTES[type] : null;
    text += `\n\t  ${row?.name ?? 'Unknown'} Attribute (${type}), length: ${length}`;
    if (length < 2) return `${text} (bogus, must be >= 2)`;
    if (length > left) return `${text} (bogus, goes past end of packet)`;
    text += ', Value: ';
    if (type < RADIUS_ATTRIBUTES.length && length > 2 && RADIUS_ATTRIBUTES[type].printer !== null) {
      try {
        text += attributeValue(RADIUS_ATTRIBUTES[type].printer, type, bytes, at + 2, length - 2, name);
      } catch (error) {
        if (!(error instanceof Truncated)) throw error;
        text += ` ${TRUNCATED}`;
      }
    }
    if (verbose > 1) text += hexPrintLines(bytes.slice(at + 2, at + length), '\n\t    ');
    left -= length;
    at += length;
  }
  return text;
}

export function radiusText(bytes: readonly number[], length: number, verbose: number, name: AddressName): string {
  try {
    u8(bytes, MINIMUM_LENGTH - 1);
    let size = u16(bytes, 2);
    if (size < MINIMUM_LENGTH) return TRUNCATED;
    if (size > length) size = length;
    const code = u8(bytes, 0);
    const commandName = lookup(RADIUS_COMMAND_VALUES, code, 'Unknown Command');
    if (verbose < 1) return `RADIUS, ${commandName} (${code}), id: 0x${hex2(u8(bytes, 1))} length: ${size}`;
    let text = `RADIUS, length: ${size}\n\t${commandName} (${code}), id: 0x${hex2(u8(bytes, 1))}, Authenticator: ${bytes.slice(4, 20).map(hex2).join('')}`;
    if (size > MINIMUM_LENGTH) text += attributesText(bytes, MINIMUM_LENGTH, size - MINIMUM_LENGTH, verbose, name);
    return text;
  } catch (error) {
    if (!(error instanceof Truncated)) throw error;
    return TRUNCATED;
  }
}

export const RADIUS_PORTS: readonly number[] = [1645, 1812, 1646, 1813, 1700, 3799];
