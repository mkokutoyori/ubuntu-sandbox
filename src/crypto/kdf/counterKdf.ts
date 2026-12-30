import { concatBytes } from '../encoding';
import type { HashAlgorithm } from '../hash';

export type OneWayFunction = (message: Uint8Array) => Uint8Array;

export function bigEndian32(value: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, value >>> 0);
  return out;
}

function filled(length: number, block: (counter: number) => Uint8Array): Uint8Array {
  const out = new Uint8Array(length);
  for (let written = 0, counter = 1; written < length; counter++) {
    const part = block(counter);
    out.set(part.subarray(0, length - written), written);
    written += part.length;
  }
  return out;
}

export function singleStepKdf(oneWay: OneWayFunction, secret: Uint8Array, info: Uint8Array, length: number): Uint8Array {
  return filled(length, (counter) => oneWay(concatBytes([bigEndian32(counter), secret, info])));
}

export function x963Kdf(hash: HashAlgorithm, secret: Uint8Array, info: Uint8Array, length: number): Uint8Array {
  return filled(length, (counter) => hash.digest(concatBytes([secret, bigEndian32(counter), info])));
}

export function x942Kdf(hash: HashAlgorithm, secret: Uint8Array, otherInfo: (counter: Uint8Array) => Uint8Array, length: number): Uint8Array {
  return filled(length, (counter) => hash.digest(concatBytes([secret, otherInfo(bigEndian32(counter))])));
}

export interface KeyBasedKdfInput {
  readonly label: Uint8Array;
  readonly context: Uint8Array;
  readonly initial: Uint8Array;
  readonly feedback: boolean;
  readonly withLength: boolean;
  readonly withSeparator: boolean;
}

export function keyBasedKdf(pseudoRandom: OneWayFunction, input: KeyBasedKdfInput, length: number): Uint8Array {
  let previous = input.initial;
  return filled(length, (counter) => {
    previous = pseudoRandom(concatBytes([
      input.feedback ? previous : new Uint8Array(0), bigEndian32(counter), input.label, new Uint8Array(input.withSeparator ? 1 : 0), input.context,
      input.withLength ? bigEndian32(length * 8) : new Uint8Array(0),
    ]));
    return previous;
  });
}

export function sshKdf(hash: HashAlgorithm, key: Uint8Array, exchangeHash: Uint8Array, sessionId: Uint8Array, type: string, length: number): Uint8Array {
  let produced = new Uint8Array(0);
  while (produced.length < length) {
    const suffix = produced.length === 0 ? concatBytes([Uint8Array.of(type.charCodeAt(0)), sessionId]) : produced;
    produced = Uint8Array.from(concatBytes([produced, hash.digest(concatBytes([key, exchangeHash, suffix]))]));
  }
  return produced.slice(0, length);
}
