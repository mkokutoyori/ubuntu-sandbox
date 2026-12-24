import type { SpecifierHost } from '../UnitSpecifiers';
import type { ConditionHost } from '../conditions/ConditionHost';
import { conditionsHold } from '../conditions/ConditionTests';
import { ConditionReader, type UnitCondition } from '../conditions/UnitCondition';
import type { AnalyzeOutcome } from './AnalyzeListings';

const SAMPLE_UNIT = 'test.service';

export function verifyConditions(lines: readonly string[], host: ConditionHost, specifiers: SpecifierHost): AnalyzeOutcome {
  const stderr: string[] = [];
  const reader = new ConditionReader(SAMPLE_UNIT, specifiers);
  for (const line of lines) {
    const [, name, value] = /^([A-Za-z0-9]+)\s*=\s*(.*)$/s.exec(line) ?? [];
    if (name === undefined || !reader.assign(name, value, (message) => stderr.push(`(cmdline): ${message}`))) {
      return { output: '', stderr: [...stderr, `Cannot parse "${line}".`].join('\n'), exitCode: 1 };
    }
  }
  const { conditions, asserts } = reader.read();
  const verdict = (label: string, list: readonly UnitCondition[]): boolean => {
    const holds = conditionsHold(list, host, (_level, message) => stderr.push(`${SAMPLE_UNIT}: ${message}`));
    if (list.length > 0) stderr.push(`${label} ${holds ? 'succeeded' : 'failed'}.`);
    return holds;
  };
  const asserted = verdict('Asserts', asserts);
  const met = verdict('Conditions', conditions);
  return { output: '', stderr: stderr.join('\n'), exitCode: asserted && met ? 0 : 1 };
}
