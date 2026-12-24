import { bitTokens } from './TcpdumpTokens';

type Printed = { text: string; hexdump: boolean };

const SUBTYPES_8021: Readonly<Record<number, string>> = { 1: "Port VLAN Id", 2: "Port and Protocol VLAN ID", 3: "VLAN name", 4: "Protocol Identity", 7: "Link aggregation", 8: "Congestion Notification", 9: "ETS Configuration", 10: "ETS Recommendation", 11: "Priority Flow Control Configuration", 12: "Application Priority", 13: "EVB", 14: "CDCP" };
const SUBTYPES_8023: Readonly<Record<number, string>> = { 1: "MAC/PHY configuration/status", 2: "Power via MDI", 3: "Link aggregation", 4: "Max frame size" };
const PORT_PROTOCOL_FLAGS: ReadonlyArray<readonly [number, string]> = [
  [0x2, "supported"],
  [0x4, "enabled"],
];
const AUTONEGOTIATION: ReadonlyArray<readonly [number, string]> = [
  [0x1, "supported"],
  [0x2, "enabled"],
];
const PMD_CAPABILITIES: ReadonlyArray<readonly [number, string]> = [
  [0x4000, "10BASE-T hdx"],
  [0x2000, "10BASE-T fdx"],
  [0x1000, "100BASE-T4"],
  [0x800, "100BASE-TX hdx"],
  [0x400, "100BASE-TX fdx"],
  [0x200, "100BASE-T2 hdx"],
  [0x100, "100BASE-T2 fdx"],
  [0x80, "Pause for fdx links"],
  [0x40, "Asym PAUSE for fdx"],
  [0x20, "Sym PAUSE for fdx"],
  [0x10, "Asym and Sym PAUSE for fdx"],
  [0x8, "1000BASE-{X LX SX CX} hdx"],
  [0x4, "1000BASE-{X LX SX CX} fdx"],
  [0x2, "1000BASE-T hdx"],
  [0x1, "1000BASE-T fdx"],
];
const MDI_SUPPORT: ReadonlyArray<readonly [number, string]> = [
  [0x1, "PSE"],
  [0x2, "supported"],
  [0x4, "enabled"],
  [0x8, "can be controlled"],
];
const MDI_POWER_PAIRS: Readonly<Record<number, string>> = { 1: "signal", 2: "spare" };
const MDI_POWER_CLASSES: Readonly<Record<number, string>> = { 1: "class0", 2: "class1", 3: "class2", 4: "class3", 5: "class4" };
const AGGREGATION: ReadonlyArray<readonly [number, string]> = [
  [0x1, "supported"],
  [0x2, "enabled"],
];
const EVB_MODES: Readonly<Record<number, string>> = { 0: "Not Supported", 1: "EVB Bridge", 2: "EVB Station", 3: "Reserved for future Standardization" };
const MAU_TYPES: Readonly<Record<number, string>> = { 0: "Unknown", 1: "AUI", 2: "10BASE_5", 3: "FOIRL", 4: "10BASE2", 5: "10BASET duplex mode unknown", 6: "10BASEFP", 7: "10BASEFB", 8: "10BASEFL duplex mode unknown", 9: "10BROAD36", 10: "10BASET hdx", 11: "10BASET fdx", 12: "10BASEFL hdx", 13: "10BASEFL fdx", 14: "100BASET4", 15: "100BASETX hdx", 16: "100BASETX fdx", 17: "100BASEFX hdx", 18: "100BASEFX fdx", 19: "100BASET2 hdx", 20: "100BASET2 fdx", 21: "1000BASEX hdx", 22: "1000BASEX fdx", 23: "1000BASELX hdx", 24: "1000BASELX fdx", 25: "1000BASESX hdx", 26: "1000BASESX fdx", 27: "1000BASECX hdx", 28: "1000BASECX fdx", 29: "1000BASET hdx", 30: "1000BASET fdx", 31: "10GBASEX", 32: "10GBASELX4", 33: "10GBASER", 34: "10GBASEER", 35: "10GBASELR", 36: "10GBASESR", 37: "10GBASEW", 38: "10GBASEEW", 39: "10GBASELW", 40: "10GBASESW" };
const BITS = 8;

function hex(value: number, width: number): string {
  return value.toString(16).padStart(width, "0");
}

function u16(bytes: readonly number[], at: number): number {
  return (bytes[at] << 8) | bytes[at + 1];
}

function u32(bytes: readonly number[], at: number): number {
  return ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0;
}

function padded(value: number, width: number): string {
  return String(value).padEnd(width, " ");
}

function bitRow(value: number): string {
  return Array.from({ length: BITS }, (_, bit) => padded((value >> bit) & 1, 2)).join(" ") + " ";
}

function eightValues(bytes: readonly number[], at: number): string {
  return Array.from({ length: BITS }, (_, index) => padded(bytes[at + index], 3)).join(" ");
}

function priorityAssignment(bytes: readonly number[], at: number): string {
  const nibbles = Array.from({ length: 4 }, (_, index) => [bytes[at + index] >> 4, bytes[at + index] & 0x0f]).flat();
  return `\n\t    Priority Assignment Table\n\t     Priority : 0   1   2   3   4   5   6   7\n\t     Value    : ${nibbles.map((value) => padded(value, 3)).join(" ")}`;
}

function bandwidth(bytes: readonly number[], at: number): string {
  return `\n\t    TC Bandwidth Table\n\t     TC%   : 0   1   2   3   4   5   6   7\n\t     Value : ${eightValues(bytes, at)}`;
}

function assignment(bytes: readonly number[], at: number): string {
  return `\n\t    TSA Assignment Table\n\t     Traffic Class: 0   1   2   3   4   5   6   7\n\t     Value        : ${eightValues(bytes, at)}`;
}

export function private8021(value: readonly number[], printable: (bytes: readonly number[]) => string): Printed {
  let text = "";
  if (value.length < 4) return { text, hexdump: false };
  const subtype = value[3];
  text += `\n\t  ${SUBTYPES_8021[subtype] ?? "unknown"} Subtype (${subtype})`;
  const done = (): Printed => ({ text, hexdump: false });
  switch (subtype) {
    case 1:
      if (value.length < 6) return done();
      return { text: `${text}\n\t    port vlan id (PVID): ${u16(value, 4)}`, hexdump: false };
    case 2:
      if (value.length < 7) return done();
      return { text: `${text}\n\t    port and protocol vlan id (PPVID): ${u16(value, 5)}, flags [${bitTokens(PORT_PROTOCOL_FLAGS, value[4], "none")}] (0x${hex(value[4], 2)})`, hexdump: false };
    case 3: {
      if (value.length < 6) return done();
      text += `\n\t    vlan id (VID): ${u16(value, 4)}`;
      if (value.length < 7) return done();
      const nameLength = value[6];
      if (value.length < 7 + nameLength) return done();
      return { text: `${text}\n\t    vlan name: ${printable(value.slice(7, 7 + nameLength))}`, hexdump: false };
    }
    case 4: {
      if (value.length < 5) return done();
      const length = value[4];
      if (value.length < 5 + length) return done();
      return { text: `${text}\n\t    protocol identity: ${printable(value.slice(5, 5 + length))}`, hexdump: false };
    }
    case 7:
      if (value.length < 9) return done();
      return { text: `${text}\n\t    aggregation status [${bitTokens(AGGREGATION, value[4], "none")}], aggregation port ID ${u32(value, 5)}`, hexdump: false };
    case 8:
      if (value.length < 6) return done();
      text += `\n\t    Pre-Priority CNPV Indicator\n\t     Priority : 0  1  2  3  4  5  6  7\n\t     Value    : ${bitRow(value[4])}`;
      return { text: `${text}\n\t    Pre-Priority Ready Indicator\n\t     Priority : 0  1  2  3  4  5  6  7\n\t     Value    : ${bitRow(value[5])}`, hexdump: false };
    case 9:
      if (value.length < 25) return done();
      text += `\n\t    Willing:${value[4] >> 7}, CBS:${(value[4] >> 6) & 0x02}, RES:${(value[4] >> 3) & 0x07}, Max TCs:${value[4] & 0x07}`;
      return { text: `${text}${priorityAssignment(value, 5)}${bandwidth(value, 9)}${assignment(value, 17)}`, hexdump: false };
    case 10:
      if (value.length < 25) return done();
      text += `\n\t    RES: ${value[4]}`;
      return { text: `${text}${priorityAssignment(value, 5)}${bandwidth(value, 9)}${assignment(value, 17)}`, hexdump: false };
    case 11:
      if (value.length < 6) return done();
      text += `\n\t    Willing: ${value[4] >> 7}, MBC: ${(value[4] >> 6) & 0x01}, RES: ${(value[4] >> 4) & 0x03}, PFC cap:${value[4] & 0x0f} `;
      return { text: `${text}\n\t    PFC Enable\n\t     Priority : 0  1  2  3  4  5  6  7\n\t     Value    : ${bitRow(value[5])}`, hexdump: false };
    case 12: {
      if (value.length < 5) return done();
      text += `\n\t    RES: ${value[4]}`;
      if (value.length <= 5) return done();
      const size = value.length - 5;
      if (size % 3 !== 0) return done();
      text += "\n\t    Application Priority Table";
      for (let index = 0; index < size; index += 3) {
        const entry = value[index + 5];
        text += `\n\t      Priority: ${entry >> 5}, RES: ${(entry >> 3) & 0x03}, Sel: ${entry & 0x07}, Protocol ID: ${u16(value, index + 6)}`;
      }
      return done();
    }
    case 13: {
      if (value.length < 9) return done();
      text += `\n\t    EVB Bridge Status\n\t      RES: ${value[4] >> 3}, BGID: ${(value[4] >> 2) & 0x01}, RRCAP: ${(value[4] >> 1) & 0x01}, RRCTR: ${value[4] & 0x01}`;
      text += `\n\t    EVB Station Status\n\t      RES: ${value[5] >> 4}, SGID: ${(value[5] >> 3) & 0x01}, RRREQ: ${(value[5] >> 2) & 0x01},RRSTAT: ${value[5] & 0x03}`;
      text += `\n\t    R: ${value[6] >> 5}, RTE: ${value[6] & 0x1f}, `;
      text += `EVB Mode: ${EVB_MODES[value[7] >> 6] ?? "unknown"} [${value[7] >> 6}]`;
      text += `\n\t    ROL: ${(value[7] >> 5) & 0x01}, RWD: ${value[7] & 0x1f}, `;
      return { text: `${text}RES: ${value[8] >> 6}, ROL: ${(value[8] >> 5) & 0x01}, RKA: ${value[8] & 0x1f}`, hexdump: false };
    }
    case 14: {
      if (value.length < 8) return done();
      text += `\n\t    Role: ${value[4] >> 7}, RES: ${(value[4] >> 4) & 0x07}, Scomp: ${(value[4] >> 3) & 0x01} ChnCap: ${u16(value, 6) & 0x0fff}`;
      const size = value.length - 8;
      if (size % 3 !== 0) return done();
      for (let index = 0; index < size; index += 3) {
        const entry = (value[index + 8] << 16) | u16(value, index + 9);
        text += `\n\t    SCID: ${entry >> 12}, SVID: ${entry & 0x000fff}`;
      }
      return done();
    }
    default:
      return { text, hexdump: true };
  }
}

export function private8023(value: readonly number[]): Printed {
  let text = "";
  if (value.length < 4) return { text, hexdump: false };
  const subtype = value[3];
  text += `\n\t  ${SUBTYPES_8023[subtype] ?? "unknown"} Subtype (${subtype})`;
  switch (subtype) {
    case 1:
      if (value.length < 9) return { text, hexdump: false };
      text += `\n\t    autonegotiation [${bitTokens(AUTONEGOTIATION, value[4], "none")}] (0x${hex(value[4], 2)})`;
      text += `\n\t    PMD autoneg capability [${bitTokens(PMD_CAPABILITIES, u16(value, 5), "unknown")}] (0x${hex(u16(value, 5), 4)})`;
      return { text: `${text}\n\t    MAU type ${MAU_TYPES[u16(value, 7)] ?? "unknown"} (0x${hex(u16(value, 7), 4)})`, hexdump: false };
    case 2:
      if (value.length < 7) return { text, hexdump: false };
      return { text: `${text}\n\t    MDI power support [${bitTokens(MDI_SUPPORT, value[4], "none")}], power pair ${MDI_POWER_PAIRS[value[5]] ?? "unknown"}, power class ${MDI_POWER_CLASSES[value[6]] ?? "unknown"}`, hexdump: false };
    case 3:
      if (value.length < 9) return { text, hexdump: false };
      return { text: `${text}\n\t    aggregation status [${bitTokens(AGGREGATION, value[4], "none")}], aggregation port ID ${u32(value, 5)}`, hexdump: false };
    case 4:
      if (value.length < 6) return { text, hexdump: false };
      return { text: `${text}\n\t    MTU size ${u16(value, 4)}`, hexdump: false };
    default:
      return { text, hexdump: true };
  }
}
