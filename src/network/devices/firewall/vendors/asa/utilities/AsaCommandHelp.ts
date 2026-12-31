import { isArgumentSpec, type ArgumentSpec } from '@/cli/ArgumentTypes';
import type { CommandSpec, CommandStep } from '@/cli/CommandTable';

const INDENT = ' '.repeat(8);
const DESCRIPTION_COLUMN = 16;
const SYNTAX_COLUMN = 32;

const shape = (step: CommandStep): string => {
  if (!isArgumentSpec(step)) return step;
  const choices = step.values?.map(({ keyword }) => keyword) ?? [];
  const shown = choices.length > 0 ? `{${choices.join('|')}}` : `<${step.name}>`;
  return step.optional === true ? `[${choices.length > 0 ? choices.join('|') : shown}]` : shown;
};

const places = (spec: CommandSpec): readonly ArgumentSpec[] => [...spec.path.filter(isArgumentSpec), ...(spec.options ?? []).flatMap(({ argument }) => argument ?? [])];

function usage(spec: CommandSpec): string {
  const options = (spec.options ?? []).map(({ keyword, argument }) => `[${keyword}${argument === undefined ? '' : ` ${shape(argument)}`}]`);
  return `${INDENT}${[...(spec.undo === undefined ? [] : ['[no]']), ...spec.path.map(shape), ...options].join(' ')}`;
}

export function commandHelp(command: string, specs: readonly CommandSpec[]): string {
  const syntax = new Map<string, string>();
  for (const spec of specs) {
    for (const place of places(spec)) {
      const known = [...place.values ?? [], ...place.alternatives ?? []];
      if (place.values === undefined) syntax.set(`<${place.name}>`, place.description ?? place.name);
      for (const { keyword, description } of known) syntax.set(keyword, description ?? '');
    }
  }
  const [widest] = [...specs].sort((left, right) => left.path.length - right.path.length);
  return [
    'USAGE:', '', ...new Set(specs.map(usage)), '', 'DESCRIPTION:', '', `${command.padEnd(DESCRIPTION_COLUMN)}${widest.description}`,
    ...(syntax.size === 0 ? [] : ['', 'SYNTAX:', '', ...[...syntax].map(([word, description]) => `${word.padEnd(SYNTAX_COLUMN)}${description}`.trimEnd())]),
  ].join('\n');
}
