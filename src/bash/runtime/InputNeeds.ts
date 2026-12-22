import { builtinCall } from './BuiltinOptions';
import { signalNumber } from './Signals';

export interface InputNeeds {
  readonly enough: (available: string) => boolean;
  readonly limitMs: number | null;
  readonly expiredStatus: number;
  readonly byCharacter: boolean;
}

export interface BuiltinInputNeeds extends InputNeeds {
  readonly descriptor: number;
}

export const EVERYTHING: InputNeeds = { enough: () => false, limitMs: null, expiredStatus: 0, byCharacter: false };
export const ANYTHING: InputNeeds = { ...EVERYTHING, enough: () => true };

export function holdsRecords(text: string, delimiter: string, count: number, continued = false): boolean {
  let found = 0;
  for (let index = 0; index < text.length; index++) {
    if (continued && text[index] === '\\') index++;
    else if (text[index] === delimiter && ++found >= count) return true;
  }
  return count === 0;
}

const delimiterOf = (argument: string | undefined): string => (argument === undefined ? '\n' : argument === '' ? '\0' : argument[0]);

export function builtinInputNeeds(name: 'read' | 'mapfile' | 'readarray', args: readonly string[]): BuiltinInputNeeds {
  const call = builtinCall(name, args);
  const delimiter = delimiterOf(call.argumentOf('d'));
  const descriptor = Number(call.argumentOf('u') ?? 0);
  if (name !== 'read') {
    const lines = Number(call.argumentOf('n') ?? 0);
    const wanted = lines + Number(call.argumentOf('s') ?? 0);
    return { ...EVERYTHING, byCharacter: true, descriptor, enough: (text) => lines > 0 && holdsRecords(text, delimiter, wanted) };
  }
  const exactly = call.argumentOf('N');
  const limit = exactly ?? call.argumentOf('n');
  const seconds = call.argumentOf('t');
  const ends = (text: string): boolean => holdsRecords(text, delimiter, 1, !call.letters.has('r') && delimiter === '\n');
  return {
    descriptor,
    byCharacter: true,
    limitMs: seconds === undefined ? null : Number(seconds) * 1000,
    expiredStatus: 128 + signalNumber('ALRM'),
    enough: (text) => seconds !== undefined && Number(seconds) === 0
      || (limit !== undefined && text.length >= Number(limit)) || (exactly === undefined && ends(text)),
  };
}
