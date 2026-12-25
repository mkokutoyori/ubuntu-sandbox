import { IPAddress, IP_PROTO_ICMP, IP_PROTO_TCP, IP_PROTO_UDP, SubnetMask } from '../../../core/types';
import { PortNumber } from '../../../core/ports/PortNumber';
import {
  ANY_ADDRESS, ANY_SELECTOR, XFRM_STATE_FLAGS,
  type XfrmLimits, type XfrmMode, type XfrmSelector, type XfrmStateFlag,
} from './XfrmTypes';

export type XfrmProtocol = 'esp' | 'ah' | 'comp' | 'route2' | 'hao' | 'ipsec-any';

const XFRM_PROTOCOLS: readonly XfrmProtocol[] = Object.freeze(['esp', 'ah', 'comp', 'route2', 'hao', 'ipsec-any']);
const U32_MAX = 0xffffffff;
const FAILURE = 255;
const PORTED_PROTOCOLS: ReadonlySet<number> = new Set([0, IP_PROTO_TCP, IP_PROTO_UDP, 132, 33]);
const TYPED_PROTOCOLS: ReadonlySet<number> = new Set([IP_PROTO_ICMP, 58, 135]);

export class XfrmCommandError extends Error {
  constructor(message: string, readonly exitCode: number = FAILURE) { super(message); }
}

export const invalidArgument = (reason: string, word: string): XfrmCommandError =>
  new XfrmCommandError(`Error: argument "${word}" is wrong: ${reason}`);
export const missingArgument = (name: string): XfrmCommandError =>
  new XfrmCommandError(`Error: argument "${name}" is required`);
export const duplicateArgument = (name: string, word: string): XfrmCommandError =>
  new XfrmCommandError(`Error: duplicate "${name}": "${word}" is the second value.`);
export const kernelRefusal = (reason: string): XfrmCommandError => new XfrmCommandError(`RTNETLINK answers: ${reason}`, 2);

export interface XfrmProtocolNames {
  protocolNumber(name: string): number | null;
  protocolName(number: number): string | null;
}

export interface XfrmId {
  readonly source: IPAddress | null;
  readonly sourcePrefix: number;
  readonly destination: IPAddress | null;
  readonly destinationPrefix: number;
  readonly protocol: XfrmProtocol | null;
  readonly spi: number | null;
}

export class XfrmArguments {
  private position = 0;

  constructor(private readonly words: readonly string[]) {}

  get remaining(): boolean { return this.position < this.words.length; }
  peek(): string | undefined { return this.words[this.position]; }

  take(): string {
    if (!this.remaining) throw new XfrmCommandError('Command line is not complete. Try option "help"');
    return this.words[this.position++];
  }

  takeOr(missing: string): string {
    if (!this.remaining) throw missingArgument(missing);
    return this.words[this.position++];
  }

  number(reason: string, maximum = U32_MAX): number {
    const word = this.take();
    const value = parseUnsigned(word);
    if (value === null || value > maximum) throw invalidArgument(reason, word);
    return value;
  }

  mode(): XfrmMode {
    const word = this.take();
    if (word !== '' && 'transport'.startsWith(word)) return 'transport';
    if (word !== '' && 'tunnel'.startsWith(word)) return 'tunnel';
    if (word !== '' && ['ro', 'in_trigger', 'beet'].some(mode => mode.startsWith(word))) throw kernelRefusal('Protocol not supported');
    throw invalidArgument('MODE value is invalid', word);
  }

  prefix(): { readonly address: IPAddress; readonly bits: number } {
    const word = this.take();
    if (['default', 'any', 'all'].includes(word)) return { address: ANY_ADDRESS, bits: 0 };
    const [text, length, ...rest] = word.split('/');
    if (text.includes(':')) throw kernelRefusal('Address family not supported by protocol');
    const address = IPAddress.tryParse(text);
    const bits = length === undefined ? 32 : prefixBits(length);
    if (address === null || bits === null || rest.length > 0) {
      throw new XfrmCommandError(`Error: any valid prefix is expected rather than "${word}".`, 1);
    }
    return { address, bits };
  }

  id(loose: boolean): XfrmId {
    let source: { readonly address: IPAddress; readonly bits: number } | null = null;
    let destination: { readonly address: IPAddress; readonly bits: number } | null = null;
    let protocol: XfrmProtocol | null = null;
    let spi: number | null = null;
    let known = true;
    while (known && this.remaining) {
      switch (this.peek()) {
        case 'src': this.take(); source = this.prefix(); break;
        case 'dst': this.take(); destination = this.prefix(); break;
        case 'proto': this.take(); protocol = this.xfrmProtocol(); break;
        case 'spi': this.take(); spi = this.number('SPI value is invalid'); break;
        default: known = false;
      }
    }
    if (!loose && protocol === null) throw missingArgument('XFRM-PROTO');
    if (spi !== null && protocol === 'comp' && spi >= 0x10000) {
      throw new XfrmCommandError('SPI value is too large with XFRM-PROTO value "comp"', 1);
    }
    return {
      source: source?.address ?? null, sourcePrefix: source?.bits ?? 0,
      destination: destination?.address ?? null, destinationPrefix: destination?.bits ?? 0, protocol, spi,
    };
  }

  xfrmProtocol(): XfrmProtocol {
    const word = this.take();
    const protocol = XFRM_PROTOCOLS.find(candidate => candidate === word);
    if (protocol === undefined) throw invalidArgument('XFRM-PROTO value is invalid', word);
    return protocol;
  }

  selector(names: XfrmProtocolNames, hasDevice: (name: string) => boolean): XfrmSelector {
    let selector: XfrmSelector = ANY_SELECTOR;
    let upperTaken = false;
    let known = true;
    while (known && this.remaining) {
      switch (this.peek()) {
        case 'src': {
          this.take();
          const { address, bits } = this.prefix();
          selector = { ...selector, source: address, sourcePrefix: bits };
          break;
        }
        case 'dst': {
          this.take();
          const { address, bits } = this.prefix();
          selector = { ...selector, destination: address, destinationPrefix: bits };
          break;
        }
        case 'dev': {
          this.take();
          const device = this.take();
          if (device !== 'none' && !hasDevice(device)) throw invalidArgument('DEV value is invalid', device);
          selector = { ...selector, device: device === 'none' ? null : device };
          break;
        }
        default: {
          const before = this.position;
          if (!upperTaken) selector = this.upperLayer(selector, names);
          upperTaken = true;
          known = this.position > before;
        }
      }
    }
    return selector;
  }

  private upperLayer(base: XfrmSelector, names: XfrmProtocolNames): XfrmSelector {
    let selector = base;
    let kind: 'port' | 'type' | null = null;
    let known = true;
    const port = (reason: string): number | null => {
      const value = this.number(reason, 0xffff);
      return value === 0 ? null : new PortNumber(value).value;
    };
    while (known && this.remaining) {
      switch (this.peek()) {
        case 'proto': {
          this.take();
          const word = this.take();
          const number = word === 'any' ? 0 : names.protocolNumber(word) ?? parseUnsigned(word);
          if (number === null || number > 255) throw invalidArgument('PROTO value is invalid', word);
          selector = { ...selector, protocol: number };
          break;
        }
        case 'sport': this.take(); kind = 'port'; selector = { ...selector, sourcePort: port('value after "sport" is invalid') }; break;
        case 'dport': this.take(); kind = 'port'; selector = { ...selector, destinationPort: port('value after "dport" is invalid') }; break;
        case 'type': this.take(); kind = 'type'; selector = { ...selector, sourcePort: this.number('value after "type" is invalid', 255) }; break;
        case 'code': this.take(); kind = 'type'; selector = { ...selector, destinationPort: this.number('value after "code" is invalid', 255) }; break;
        case 'key': throw kernelRefusal('Operation not supported');
        default: known = false;
      }
    }
    const shown = names.protocolName(selector.protocol) ?? String(selector.protocol);
    if (kind === 'port' && !PORTED_PROTOCOLS.has(selector.protocol)) {
      throw new XfrmCommandError(`"sport" and "dport" are invalid with PROTO value "${shown}"`, 1);
    }
    if (kind === 'type' && !TYPED_PROTOCOLS.has(selector.protocol)) {
      throw new XfrmCommandError(`"type" and "code" are invalid with PROTO value "${shown}"`, 1);
    }
    return selector;
  }

  limit(limits: XfrmLimits): XfrmLimits {
    const word = this.take();
    const field = LIMIT_FIELDS[word];
    if (field === undefined) throw invalidArgument('LIMIT value is invalid', word);
    return { ...limits, [field]: this.number(`value after "${word}" is invalid`, Number.MAX_SAFE_INTEGER) };
  }

  stateFlags(): ReadonlySet<XfrmStateFlag> {
    const flags = new Set<XfrmStateFlag>();
    const word = this.peek();
    if (word !== undefined && word.length > 2 && word.startsWith('0x')) {
      const mask = this.number('FLAG value is invalid', 0xff);
      XFRM_STATE_FLAGS.forEach((flag, index) => { if ((mask & (1 << index)) !== 0) flags.add(flag); });
      return flags;
    }
    for (;;) {
      const flag = XFRM_STATE_FLAGS.find(candidate => candidate === this.peek());
      if (flag === undefined) return flags;
      this.take();
      flags.add(flag);
    }
  }
}

const LIMIT_FIELDS: Readonly<Record<string, keyof XfrmLimits | undefined>> = Object.freeze({
  'time-soft': 'softAddSeconds', 'time-hard': 'hardAddSeconds', 'time-use-soft': 'softUseSeconds', 'time-use-hard': 'hardUseSeconds',
  'byte-soft': 'softBytes', 'byte-hard': 'hardBytes', 'packet-soft': 'softPackets', 'packet-hard': 'hardPackets',
});

export function parseUnsigned(word: string): number | null {
  if (/^0x[0-9a-f]+$/i.test(word)) return Number.parseInt(word, 16);
  if (/^0[0-7]+$/.test(word)) return Number.parseInt(word, 8);
  return /^\d+$/.test(word) ? Number.parseInt(word, 10) : null;
}

function prefixBits(text: string): number | null {
  if (/^\d+$/.test(text)) return Number(text) <= 32 ? Number(text) : null;
  try {
    return new SubnetMask(text).toCIDR();
  } catch {
    return null;
  }
}

export function keyMaterial(word: string): string {
  if (word.length > 2 && word.startsWith('0x')) {
    const digits = word.slice(2);
    if (!/^[0-9a-f]+$/i.test(digits)) throw invalidArgument('ALGO-KEYMAT value is invalid', word);
    return (digits.length % 2 === 1 ? `0${digits}` : digits).toLowerCase();
  }
  return [...new TextEncoder().encode(word)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
