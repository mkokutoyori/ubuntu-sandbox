import { strtolWhole } from '@/network/core/CRuntime';
import { expectAddress, expectPrefix, type AddressFamily, type InetPrefix } from './InetPrefix';
import { invalidArgument, IprouteError, missingArgument, onOffExpected } from './IprouteFailure';

const U32_MAX = 0xffffffff;
const INT_MAX = 0x7fffffff;
const INTERFACE_NAME_LIMIT = 15;

export const abbreviates = (word: string, full: string): boolean => full.startsWith(word);

export function chosen<T extends string>(word: string, candidates: readonly T[]): T | undefined {
  return candidates.find((candidate) => abbreviates(word, candidate));
}

export const isInterfaceName = (name: string): boolean => name !== '' && !/[/\s]/.test(name);

export class IprouteArguments {
  protected position = 0;

  constructor(protected readonly words: readonly string[]) {}

  get remaining(): boolean { return this.position < this.words.length; }
  peek(): string | undefined { return this.words[this.position]; }
  rest(): string[] { return this.words.slice(this.position); }

  take(): string {
    if (!this.remaining) throw new IprouteError('Command line is not complete. Try option "help"');
    return this.words[this.position++];
  }

  takeOr(missing: string): string {
    if (!this.remaining) throw missingArgument(missing);
    return this.words[this.position++];
  }

  number(reason: string, maximum = U32_MAX, minimum = 0): number {
    const word = this.take();
    const value = strtolWhole(word, 0);
    if (value === null || value < minimum || value > maximum) throw invalidArgument(reason, word);
    return value;
  }

  integer(reason: string): number { return this.number(reason, INT_MAX, -INT_MAX - 1); }

  address(family: AddressFamily): InetPrefix { return expectAddress(this.take(), family); }
  inetPrefix(family: AddressFamily): InetPrefix { return expectPrefix(this.take(), family); }

  onOff(name: string): boolean {
    const word = this.take();
    if (word !== 'on' && word !== 'off') throw onOffExpected(name, word);
    return word === 'on';
  }

  interfaceName(reason: string): string {
    const word = this.take();
    if (!isInterfaceName(word) || word.length > INTERFACE_NAME_LIMIT) throw invalidArgument(reason, word);
    return word;
  }
}
