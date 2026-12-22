import { CronSchedule, type ScheduleField } from './CronSchedule';

export interface CrontabEntry {
  schedule: CronSchedule;
  user?: string;
  command: string;
  env: Record<string, string>;
  rawLine: string;
}

/**
 * Une ligne refusée, avec ce que Vixie cron en dirait : `bad minute`,
 * `bad day-of-week`, `bad command`. Le parseur relevait déjà les lignes
 * fautives ; il dit maintenant pourquoi, ce qui est ce qu'il faut pour
 * que `crontab` refuse d'installer en le motivant.
 */
export interface CrontabError {
  line: number;
  raw: string;
  reason: `bad ${ScheduleField}` | 'bad command';
}

export interface ParsedCrontab {
  env: Record<string, string>;
  entries: CrontabEntry[];
  errors: CrontabError[];
}

const ENV_ASSIGNMENT = /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/;

function stripQuotes(value: string): string {
  const v = value.trim();
  if (v.length >= 2 && ((v[0] === '"' && v[v.length - 1] === '"') || (v[0] === "'" && v[v.length - 1] === "'"))) {
    return v.slice(1, -1);
  }
  return v;
}

function isMacro(token: string): boolean {
  return token.startsWith('@');
}

function takeFields(text: string, count: number): { fields: string[]; rest: string } {
  const fields: string[] = [];
  let rest = text;
  while (fields.length < count && rest !== '') {
    const [, field, tail] = /^(\S+)\s*([\s\S]*)$/.exec(rest) as RegExpExecArray;
    fields.push(field);
    rest = tail;
  }
  return { fields, rest };
}

export function parseCrontab(content: string, opts: { withUser: boolean }): ParsedCrontab {
  const env: Record<string, string> = {};
  const entries: CrontabEntry[] = [];
  const errors: CrontabError[] = [];

  const lines = content.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;

    const envMatch = ENV_ASSIGNMENT.exec(line);
    if (envMatch) {
      env[envMatch[1]] = stripQuotes(envMatch[2]);
      continue;
    }

    const macro = isMacro(line);
    const { fields: schedule, rest: afterSchedule } = takeFields(line, macro ? 1 : 5);
    const parsed = CronSchedule.parseDetailed(schedule.join(' '));

    if (!(parsed instanceof CronSchedule)) {
      errors.push({ line: i + 1, raw, reason: `bad ${parsed}` });
      continue;
    }

    let user: string | undefined;
    let command = afterSchedule;
    if (opts.withUser) {
      const taken = takeFields(afterSchedule, 1);
      user = taken.fields[0];
      command = taken.rest;
      if (!user) { errors.push({ line: i + 1, raw, reason: 'bad command' }); continue; }
    }

    if (command === '') { errors.push({ line: i + 1, raw, reason: 'bad command' }); continue; }

    entries.push({ schedule: parsed, user, command, env: { ...env }, rawLine: line });
  }

  return { env, entries, errors };
}

/**
 * Le refus, tel que le vrai `crontab` l'imprime : une ligne par faute,
 * puis le verdict. Un tableau vide veut dire « installable ».
 *
 * Cette fonction existe parce que `crontab -` et `crontab -e` doivent
 * refuser la même chose. Ils ont divergé : le tube validait, l'éditeur
 * installait sans regarder, si bien qu'ouvrir l'éditeur suffisait à
 * contourner le contrôle.
 *
 * `source` est ce que le vrai met entre guillemets — le nom du fichier
 * donné, `-` pour le tube, et le chemin du fichier temporaire pour
 * l'éditeur.
 */
export function validateCrontabContent(content: string, source: string): string[] {
  const errors = parseCrontab(content, { withUser: false }).errors;
  if (errors.length === 0) return [];
  const lines = errors.map((e) => `"${source}":${e.line}: ${e.reason}`);
  lines.push("errors in crontab file, can't install.");
  return lines;
}
