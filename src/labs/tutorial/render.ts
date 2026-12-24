import { TUTORIAL_VARIABLE_NAME, isNetworkConsole, substituteVariables, type StepKind, type TutorialPart, type TutorialRecord, type TutorialRun } from './engine';
import { stripAnsi } from '@/terminal/core/OutputFormatter';
import { ORACLE_HOME_VERSION_LINE } from '@/database/oracle/commands/OracleRelease';

export interface RenderOptions {
  readonly fenceLanguages?: boolean;
}

const FENCE_LANGUAGE: Readonly<Record<StepKind, string>> = { shell: 'console', sql: 'sqlplus', rman: 'rman', powershell: 'powershell', fortios: 'fortios', ios: 'ios', vrp: 'vrp' };

const RMAN_BANNER_OPENING = /^Recovery Manager: Release/;
const BANNER = [RMAN_BANNER_OPENING, /^Copyright \(c\)/];

function isBannerLine(line: string, previous: string | undefined): boolean {
  const trimmed = line.trim();
  return BANNER.some((pattern) => pattern.test(trimmed)) || (trimmed === ORACLE_HOME_VERSION_LINE && RMAN_BANNER_OPENING.test(previous?.trim() ?? ''));
}

function withoutBanner(text: string, keepBanner = false): string[] {
  const lines = text.split('\n');
  return keepBanner ? lines : lines.filter((line, index) => !isBannerLine(line, lines[index - 1]));
}

function squeeze(text: string, keepBanner = false): string[] {
  const kept = withoutBanner(stripAnsi(text), keepBanner);
  const squeezed: string[] = [];
  for (const line of kept) {
    if (line.trim() === '' && (squeezed.length === 0 || squeezed[squeezed.length - 1].trim() === '')) continue;
    squeezed.push(line.replace(/\s+$/, ''));
  }
  while (squeezed.length > 0 && squeezed[squeezed.length - 1] === '') squeezed.pop();
  return squeezed;
}

function omission(count: number): string {
  return count === 1 ? '[... 1 ligne omise ...]' : `[... ${count} lignes omises ...]`;
}

function cut(lines: string[], head?: number, tail?: number, shows: readonly RegExp[] = [], typed: ReadonlySet<number> = new Set()): string[] {
  if (head === undefined || tail === undefined || lines.length <= head + tail) return lines;
  const kept: string[] = [];
  let omitted = 0;
  lines.forEach((line, index) => {
    const visible = typed.has(index) || index < head || index >= lines.length - tail || shows.some((pattern) => pattern.test(line));
    if (!visible) { omitted += 1; return; }
    if (omitted > 0) kept.push(omission(omitted));
    omitted = 0;
    kept.push(line);
  });
  if (omitted > 0) kept.push(omission(omitted));
  return kept;
}

function shellLines(record: TutorialRecord, part: TutorialPart, variables: Readonly<Record<string, string>>): string[] {
  const input = substituteVariables(part.command, variables).split('\n').map((line, index) => (index === 0 ? `${part.prompt ?? ''}${line}` : line));
  return [...input, ...cut(squeeze(part.output, record.step.keepBanner), record.step.head, record.step.tail, record.step.shows)];
}

function networkConsole(record: TutorialRecord): string[] {
  const lines: string[] = [];
  const typed = new Set<number>();
  for (const part of record.parts) {
    typed.add(lines.length);
    lines.push(`${part.prompt ?? ''}${part.command}`, ...squeeze(part.output, record.step.keepBanner));
  }
  return cut(lines, record.step.head, record.step.tail, record.step.shows, typed);
}

export function renderStep(record: TutorialRecord, variables: Readonly<Record<string, string>>, options: RenderOptions = {}): string {
  const opening = options.fenceLanguages === true ? `\`\`\`${FENCE_LANGUAGE[record.step.kind]}` : '```';
  if (isNetworkConsole(record.step.kind)) {
    return [opening, ...networkConsole(record), '```'].join('\n');
  }
  if (record.step.kind === 'shell' || record.step.kind === 'powershell') {
    return [opening, ...record.parts.flatMap((part) => shellLines(record, part, variables)), '```'].join('\n');
  }
  const transcript = record.parts.flatMap((part) => [`${part.prompt ?? ''}${substituteVariables(part.command, variables)}`, ...cut(part.output === '' ? [] : withoutBanner(part.output, record.step.keepBanner), record.step.head, record.step.tail, record.step.shows)]);
  return [opening, ...squeeze(transcript.join('\n'), record.step.keepBanner), '```'].join('\n');
}

export function renderTutorial(template: string, run: TutorialRun, options: RenderOptions = {}): string {
  const byId = new Map(run.records.map((record) => [record.step.id, record]));
  const withSteps = template.replace(/\{\{step:([a-z0-9-]+)\}\}/g, (_whole, id: string) => {
    const record = byId.get(id);
    if (record === undefined) throw new Error(`template names the step ${id}, which does not exist`);
    return renderStep(record, run.variables, options);
  });
  const withVariables = withSteps.replace(new RegExp(`\\{\\{var:(${TUTORIAL_VARIABLE_NAME})\\}\\}`, 'g'), (_whole, name: string) => {
    const value = run.variables[name];
    if (value === undefined) throw new Error(`template names the variable ${name}, which no step captured`);
    return value;
  });
  const leftover = /\{\{(?:step|var):[^}]*\}\}/.exec(withVariables);
  if (leftover !== null) throw new Error(`template holds the placeholder ${leftover[0]}, which is not a valid step or variable name`);
  return withVariables;
}
