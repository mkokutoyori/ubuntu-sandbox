export const IPROUTE_EXIT_FAILURE = 1;
export const IPROUTE_KERNEL_REFUSED = 2;
export const IPROUTE_EXIT_MINUS_ONE = 255;

export class IprouteError extends Error {
  constructor(message: string, readonly exitCode: number = IPROUTE_EXIT_MINUS_ONE) { super(message); }
}

export const invalidArgument = (reason: string, word: string): IprouteError =>
  new IprouteError(`Error: argument "${word}" is wrong: ${reason}`);
export const missingArgument = (name: string): IprouteError =>
  new IprouteError(`Error: argument "${name}" is required`);
export const duplicateArgument = (name: string, word: string): IprouteError =>
  new IprouteError(`Error: duplicate "${name}": "${word}" is the second value.`);
export const duplicateOrGarbage = (name: string, word: string): IprouteError =>
  new IprouteError(`Error: either "${name}" is duplicate, or "${word}" is a garbage.`);
export const unknownDevice = (name: string): IprouteError =>
  new IprouteError(`Cannot find device "${name}"`, IPROUTE_EXIT_FAILURE);
export const kernelRefusal = (reason: string): IprouteError =>
  new IprouteError(`RTNETLINK answers: ${reason}`, IPROUTE_KERNEL_REFUSED);
export const kernelExplanation = (sentence: string): IprouteError =>
  new IprouteError(`Error: ${sentence}.`, IPROUTE_KERNEL_REFUSED);
export const failure = (message: string): IprouteError => new IprouteError(message, IPROUTE_EXIT_FAILURE);

export function onOffExpected(name: string, word: string): IprouteError {
  return failure(`Error: argument of "${name}" must be "on" or "off", not "${word}"`);
}

function statusOfRefusal(refusal: string): number {
  if (refusal.startsWith('Error: argument ')) return IPROUTE_EXIT_MINUS_ONE;
  return /^(?:RTNETLINK answers|Error): /.test(refusal) ? IPROUTE_KERNEL_REFUSED : IPROUTE_EXIT_FAILURE;
}

export function accepted(refusal: string): string {
  if (refusal !== '') throw new IprouteError(refusal, statusOfRefusal(refusal));
  return '';
}
