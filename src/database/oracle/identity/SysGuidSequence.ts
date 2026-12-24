import { IPAddress } from '@/network/core/types';

const COUNTER_MODULUS = 2 ** 48;
const COUNTER_OFFSET = 2 ** 32;
const INSTANCE_MARK = 'E063';

const hex = (value: number, digits: number): string => value.toString(16).toUpperCase().padStart(digits, '0');

function littleEndianAddress(address: string): string {
  return new IPAddress(address).toString().split('.').map(octet => hex(Number(octet), 2)).reverse().join('');
}

export class SysGuidSequence {
  private counter: number | null = null;
  private readonly tail = Math.floor(Math.random() * 0x10000);

  constructor(
    private readonly processId: number,
    private readonly hostAddress: () => string,
    private readonly nowMicros: () => number,
  ) {}

  next(): string {
    this.counter = this.counter === null
      ? (Math.floor(this.nowMicros()) % COUNTER_MODULUS + COUNTER_OFFSET) % COUNTER_MODULUS
      : (this.counter + 1) % COUNTER_MODULUS;
    return `${hex(this.counter, 12)}${hex(this.processId & 0xffff, 4)}${INSTANCE_MARK}${littleEndianAddress(this.hostAddress())}${hex(this.tail, 4)}`;
  }
}
