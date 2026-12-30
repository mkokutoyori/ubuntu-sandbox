import { GawkFailure } from './GawkMemory';
import type { GawkInterpreter } from './GawkInterpreter';
import { numberOf, type Scalar } from './GawkValues';

export type NativeFunction = (machine: GawkInterpreter, args: readonly Scalar[]) => Scalar;
export type Extension = Readonly<Record<string, NativeFunction>>;

const WITHOUT_FILE = /^(|-|\/dev\/.*)$/;

function editInPlace(): Extension {
  let active = false;
  return {
    'inplace::begin': (machine, args) => {
      if (active) throw new GawkFailure('inplace: inplace::begin: in-place editing already active');
      if (args.length !== 2) throw new GawkFailure(`inplace: inplace::begin: expects 2 arguments but called with ${args.length}`);
      const name = machine.memory.textOf(args[0]);
      if (WITHOUT_FILE.test(name)) {
        machine.warn(`inplace: inplace::begin: disabling in-place editing for invalid FILENAME \`${name}'`);
        return -1;
      }
      const found = machine.host.read(name);
      if ('problem' in found) {
        machine.warn(found.problem === 'Is a directory' ? `inplace: inplace::begin: \`${name}' is not a regular file` : `inplace: inplace::begin: Cannot stat \`${name}' (${found.problem})`);
        return -1;
      }
      active = true;
      machine.sink.redirected = [];
      return 0;
    },
    'inplace::end': (machine, args) => {
      if (args.length !== 2) throw new GawkFailure(`inplace: inplace::end: expects 2 arguments but called with ${args.length}`);
      const [name, suffix] = args.map((argument) => machine.memory.textOf(argument));
      if (!active) {
        if (!WITHOUT_FILE.test(name)) machine.warn('inplace: inplace::end: in-place editing not active');
        return 0;
      }
      active = false;
      const edited = machine.sink.redirected?.join('') ?? '';
      machine.sink.redirected = null;
      const problem = machine.host.replace(name, edited, suffix === '' ? null : `${name}${suffix}`);
      if (problem !== null) throw new GawkFailure(`inplace: inplace::end: rename(\`${name}.gawk.XXXXXX', \`${name}') failed (${problem})`);
      return 0;
    },
  };
}

const characterCodes = (): Extension => ({
  ord: (machine, args) => machine.memory.textOf(args[0] ?? '').codePointAt(0) ?? -1,
  chr: (_machine, args) => String.fromCharCode(Math.trunc(numberOf(args[0] ?? 0)) & 0xff),
});

const wholeFiles = (): Extension => ({
  readfile: (machine, args) => {
    const found = machine.host.read(machine.memory.textOf(args[0] ?? ''));
    if ('text' in found) return found.text;
    machine.recordError(found.problem);
    return '';
  },
});

const EXTENSIONS: Readonly<Record<string, () => Extension>> = { inplace: editInPlace, ordchr: characterCodes, readfile: wholeFiles };

export function extensionNamed(library: string): Extension | null {
  const name = library.slice(library.lastIndexOf('/') + 1).replace(/\.so$/, '');
  return Object.prototype.hasOwnProperty.call(EXTENSIONS, name) ? EXTENSIONS[name]() : null;
}
