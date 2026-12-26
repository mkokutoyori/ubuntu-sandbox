import { fail, type OpenSslHost, type OpenSslResult } from './OpenSslHost';
import { printErrors, type QueuedError } from './OpenSslErrorQueue';
import { engineNotFound } from './OpenSslLibraryContext';
import { parseCommandLine } from './OpenSslOptions';
import { ENGINE_OPTIONS } from './UtilityOptionTables';
import { ownEntry } from './ownEntry';

interface ControlCommand { readonly name: string; readonly description: string; readonly input: 'STRING' | 'NUMERIC' | 'NO_INPUT' }
interface Engine { readonly title: string; readonly available: boolean; readonly controls: readonly ControlCommand[] }

const INDENT = '     ';
const LINE_WIDTH = 78;
const MOST_FAILURES = 127;

const ENGINES: Readonly<Record<string, Engine>> = {
  dynamic: {
    title: 'Dynamic engine loading support', available: false,
    controls: [
      { name: 'SO_PATH', description: 'Specifies the path to the new ENGINE shared library', input: 'STRING' },
      { name: 'NO_VCHECK', description: 'Specifies to continue even if version checking fails (boolean)', input: 'NUMERIC' },
      { name: 'ID', description: 'Specifies an ENGINE id name for loading', input: 'STRING' },
      { name: 'LIST_ADD', description: 'Whether to add a loaded ENGINE to the internal list (0=no,1=yes,2=mandatory)', input: 'NUMERIC' },
      { name: 'DIR_LOAD', description: "Specifies whether to load from 'DIR_ADD' directories (0=no,1=yes,2=mandatory)", input: 'NUMERIC' },
      { name: 'DIR_ADD', description: 'Adds a directory from which ENGINEs can be loaded', input: 'STRING' },
      { name: 'LOAD', description: 'Load up the ENGINE specified by other settings', input: 'NO_INPUT' },
    ],
  },
  padlock: { title: 'VIA PadLock (no-RNG, no-ACE)', available: false, controls: [] },
  loader_attic: { title: "'file:' loader", available: true, controls: [] },
};

function controlListing(controls: readonly ControlCommand[], verbosity: number): string {
  if (controls.length === 0) return '';
  if (verbosity === 1) {
    let text = INDENT;
    let width = INDENT.length;
    controls.forEach(({ name }, index) => {
      const separator = index === 0 ? '' : ', ';
      if (index > 0 && width + separator.length + name.length > LINE_WIDTH) { text += `${separator}\n${INDENT}`; width = INDENT.length; } else { text += separator; width += separator.length; }
      text += name;
      width += name.length;
    });
    return `${text}\n`;
  }
  return controls.map(({ name, description, input }) =>
    `${INDENT}${name}: ${description}\n${verbosity >= 3 ? `${INDENT}${INDENT}(input flags): ${input}\n` : ''}`).join('');
}

const unknownControl = (routine: string, line: number): QueuedError =>
  ({ code: 0x13000089, library: 'engine routines', routine, reason: 'invalid cmd name', file: '../crypto/engine/eng_ctrl.c', line });

export function runEngine(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const named = argv.findIndex((word) => word.startsWith('-'));
  const leading = named < 0 ? argv : argv.slice(0, named);
  const parsed = parseCommandLine(ENGINE_OPTIONS, argv.slice(leading.length));
  if (parsed.ok === false) return parsed.result;
  const { line } = parsed;
  if (line.rest.some((word) => word.startsWith('-'))) return fail('engine: Cannot mix flags and engine names.\nengine: Use -help for summary.');
  const ids = [...leading, ...line.rest];
  const verbosity = ['v', 'vv', 'vvv', 'vvvv'].reduce((most, flag, index) => (line.has(flag) ? index + 1 : most), 0);
  let output = '';
  const errors: QueuedError[] = [];
  let failures = 0;
  for (const id of ids.length === 0 ? ['dynamic'] : ids) {
    const engine = ownEntry(ENGINES, id);
    if (engine === undefined) {
      errors.push(...engineNotFound(id));
      failures = Math.min(failures + 1, MOST_FAILURES);
      continue;
    }
    output += `(${id}) ${engine.title}\n`;
    for (const command of line.values('pre')) {
      const [name] = command.split(':');
      const accepted = engine.controls.some((control) => control.name === name);
      output += accepted ? `[Success]: ${command}\n`
        : `[Failure]: ${command}\n${printErrors(host, [unknownControl('int_ctrl_helper', 90), unknownControl('ENGINE_ctrl_cmd_string', 258)])}\n`;
    }
    if (line.has('c') && id === 'loader_attic') output += ' [STORE(file)]\n';
    if (line.has('t') || line.has('tt')) {
      output += `${INDENT}[ ${engine.available ? 'available' : 'unavailable'} ]\n`;
      if (engine.available) {
        output += line.values('post').map((command) => `[Failure]: ${command}\n${printErrors(host, [unknownControl('ENGINE_ctrl_cmd_string', 258)])}\n`).join('');
      }
    }
    output += verbosity === 0 ? '' : controlListing(engine.controls, verbosity);
  }
  return { output, stderr: errors.length === 0 ? '' : printErrors(host, errors), exitCode: failures };
}
