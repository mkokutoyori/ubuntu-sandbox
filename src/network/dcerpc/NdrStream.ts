import { concatBytes } from '@/crypto/encoding';
import { bytesToGuid, guidToBytes } from '@/network/devices/windows/server/ad/ldap/LdapWireSyntax';

const UUID_LENGTH = 16;

export class NdrError extends Error {}

export class NdrWriter {
  private readonly parts: Uint8Array[] = [];
  private written = 0;

  bytes(value: Uint8Array): this {
    this.parts.push(value);
    this.written += value.length;
    return this;
  }

  u8(value: number): this { return this.bytes(Uint8Array.of(value)); }

  u16(value: number): this { return this.bytes(Uint8Array.of(value & 0xff, (value >>> 8) & 0xff)); }

  u32(value: number): this { return this.u16(value & 0xffff).u16(value >>> 16); }

  uuid(value: string): this {
    const wire = guidToBytes(value);
    if (wire === null) throw new NdrError(`not a UUID: ${value}`);
    return this.bytes(wire);
  }

  align(boundary: number): this {
    return this.bytes(new Uint8Array((boundary - (this.written % boundary)) % boundary));
  }

  finish(): Uint8Array { return concatBytes(this.parts); }
}

export class NdrReader {
  private offset = 0;

  constructor(private readonly data: Uint8Array) {}

  bytes(length: number): Uint8Array {
    if (this.offset + length > this.data.length) throw new NdrError('truncated NDR data');
    this.offset += length;
    return this.data.slice(this.offset - length, this.offset);
  }

  u8(): number { return this.bytes(1)[0]; }

  u16(): number { const [low, high] = this.bytes(2); return low | (high << 8); }

  u32(): number { const low = this.u16(); return low + this.u16() * 0x10000; }

  uuid(): string { return bytesToGuid(this.bytes(UUID_LENGTH)) ?? ''; }

  align(boundary: number): void { this.bytes((boundary - (this.offset % boundary)) % boundary); }

  rest(): Uint8Array { return this.bytes(this.data.length - this.offset); }
}
