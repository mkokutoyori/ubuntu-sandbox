import { IPAddress, IPv6Address } from '@/network/core/types';
import type { XtablesReporter } from './XtablesFailure';

export type ResolvedHosts = ReadonlyMap<string, readonly string[]>;

const OCTETS = 4;
const HIGHEST_OCTET = 255;

const unsignedNumber = (text: string): number | null => (/^(0x[0-9a-f]+|\d+)$/i.test(text) ? Number(text) : null);

export function numericIpv4(dotted: string): IPAddress | null {
  const octets = dotted.split('.').map(unsignedNumber);
  if (octets.length > OCTETS || octets.some((octet) => octet === null || octet > HIGHEST_OCTET)) return null;
  return new IPAddress([...octets, 0, 0, 0].slice(0, OCTETS).join('.'));
}

const splitOperand = (operand: string): readonly [string, string | null] => {
  const slash = operand.lastIndexOf('/');
  return slash < 0 ? [operand, null] : [operand.slice(0, slash), operand.slice(slash + 1)];
};

export class XtablesAddresses {
  constructor(private readonly family: 4 | 6) {}

  namesIn(operand: string): string[] {
    return operand.split(',').map((item) => splitOperand(item.trim())[0]).filter((name) => this.literal(name) === null);
  }

  parse(operand: string, hosts: ResolvedHosts, report: XtablesReporter): string[] {
    return operand.split(',').flatMap((item) => {
      const [name, maskText] = splitOperand(item.replace(/^\s+/, ''));
      const bits = this.maskBits(maskText, report);
      const literal = this.literal(name);
      const addresses = literal === null ? hosts.get(name) ?? [] : [literal];
      if (addresses.length === 0) throw report.parameter(`host/network \`${name}' not found`);
      return addresses.map((address) => this.canonical(address, bits));
    });
  }

  private literal(name: string): string | null {
    return (this.family === 4 ? numericIpv4(name) : IPv6Address.tryParse(name))?.toString() ?? null;
  }

  private maskBits(text: string | null, report: XtablesReporter): number {
    const widest = this.family === 4 ? 32 : 128;
    if (text === null) return widest;
    const dotted = this.family === 4 && text.split('.').length === OCTETS ? numericIpv4(text) : null;
    const bits = dotted === null ? unsignedNumber(text) : this.contiguousBits(dotted, report);
    if (bits === null || bits > widest) throw report.parameter(`invalid mask \`${text}' specified`);
    return bits;
  }

  private contiguousBits(mask: IPAddress, report: XtablesReporter): number {
    const bits = mask.toUint32().toString(2).padStart(32, '0');
    const ones = bits.indexOf('0') < 0 ? bits.length : bits.indexOf('0');
    if (bits.includes('1', ones)) throw report.parameter(`the non-contiguous mask \`${mask}' is not supported by this simulator`);
    return ones;
  }

  private canonical(address: string, bits: number): string {
    if (this.family === 4) {
      if (bits === 32) return address;
      const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
      return `${IPAddress.fromUint32((new IPAddress(address).toUint32() & mask) >>> 0)}/${bits}`;
    }
    return bits === 128 ? address : `${new IPv6Address(address).getNetworkPrefix(bits)}/${bits}`;
  }
}
