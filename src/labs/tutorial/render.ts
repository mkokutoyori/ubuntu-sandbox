import type { StepKind, TutorialPart, TutorialRecord, TutorialRun } from './engine';
import { ORACLE_HOME_VERSION_LINE } from '@/database/oracle/commands/OracleRelease';

export interface RenderOptions {
  readonly fenceLanguages?: boolean;
}

const FENCE_LANGUAGE: Readonly<Record<StepKind, string>> = { shell: 'console', sql: 'sqlplus', rman: 'rman', powershell: 'powershell', fortios: 'fortios', ios: 'ios' };

const RMAN_BANNER_OPENING = /^Recovery Manager: Release/;
const BANNER = [RMAN_BANNER_OPENING, /^Copyright \(c\)/];
const ANSI = /\x1b\[[0-9;]*m/g;

function isBannerLine(line: string, previous: string | undefined): boolean {
  const trimmed = line.trim();
  return BANNER.some((pattern) => pattern.test(trimmed)) || (trimmed === ORACLE_HOME_VERSION_LINE && RMAN_BANNER_OPENING.test(previous?.trim() ?? ''));
}

function squeeze(text: string, keepBanner = false): string[] {
  const lines = text.replace(ANSI, '').split('\n');
  const kept = keepBanner ? lines : lines.filter((line, index) => !isBannerLine(line, lines[index - 1]));
  const squeezed: string[] = [];
  for (const line of kept) {
    if (line.trim() === '' && (squeezed.length === 0 || squeezed[squeezed.length - 1].trim() === '')) continue;
    squeezed.push(line.replace(/\s+$/, ''));
  }
  while (squeezed.length > 0 && squeezed[squeezed.length - 1] === '') squeezed.pop();
  return squeezed;
}

function cut(lines: string[], head?: number, tail?: number): string[] {
  if (head === undefined || tail === undefined || lines.length <= head + tail) return lines;
  return [...lines.slice(0, head), `[... ${lines.length - head - tail} lignes omises ...]`, ...lines.slice(lines.length - tail)];
}

const VARIABLE_NAME = '[A-Z][A-Z0-9_]*';

function substitute(text: string, variables: Readonly<Record<string, string>>): string {
  return text.replace(new RegExp(`\\$(${VARIABLE_NAME})`, 'g'), (whole, name: string) => variables[name] ?? whole);
}

function shellLines(record: TutorialRecord, part: TutorialPart, variables: Readonly<Record<string, string>>): string[] {
  const input = substitute(part.command, variables).split('\n').map((line, index) => (index === 0 ? `${part.prompt ?? ''}${line}` : line));
  return [...input, ...cut(squeeze(part.output, record.step.keepBanner), record.step.head, record.step.tail)];
}

function networkConsoleLines(record: TutorialRecord): string[] {
  return record.parts.flatMap((part) => [`${part.prompt ?? ''}${part.command}`, ...squeeze(part.output, record.step.keepBanner)]);
}

export function renderStep(record: TutorialRecord, variables: Readonly<Record<string, string>>, options: RenderOptions = {}): string {
  const opening = options.fenceLanguages === true ? `\`\`\`${FENCE_LANGUAGE[record.step.kind]}` : '```';
  if (record.step.kind === 'fortios' || record.step.kind === 'ios') {
    return [opening, ...cut(networkConsoleLines(record), record.step.head, record.step.tail), '```'].join('\n');
  }
  if (record.step.kind === 'shell' || record.step.kind === 'powershell') {
    return [opening, ...record.parts.flatMap((part) => shellLines(record, part, variables)), '```'].join('\n');
  }
  const transcript = record.parts.flatMap((part) => [`${part.prompt ?? ''}${substitute(part.command, variables)}`, ...cut(part.output === '' ? [] : part.output.split('\n'), record.step.head, record.step.tail)]);
  return [opening, ...squeeze(transcript.join('\n'), record.step.keepBanner), '```'].join('\n');
}

export function renderTutorial(template: string, run: TutorialRun, options: RenderOptions = {}): string {
  const byId = new Map(run.records.map((record) => [record.step.id, record]));
  const withSteps = template.replace(/\{\{step:([a-z0-9-]+)\}\}/g, (_whole, id: string) => {
    const record = byId.get(id);
    if (record === undefined) throw new Error(`template names the step ${id}, which does not exist`);
    return renderStep(record, run.variables, options);
  });
  const withVariables = withSteps.replace(new RegExp(`\\{\\{var:(${VARIABLE_NAME})\\}\\}`, 'g'), (_whole, name: string) => {
    const value = run.variables[name];
    if (value === undefined) throw new Error(`template names the variable ${name}, which no step captured`);
    return value;
  });
  const leftover = /\{\{(?:step|var):[^}]*\}\}/.exec(withVariables);
  if (leftover !== null) throw new Error(`template holds the placeholder ${leftover[0]}, which is not a valid step or variable name`);
  return withVariables;
}
