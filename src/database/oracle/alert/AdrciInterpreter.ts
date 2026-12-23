import { DIA_ERRORS, ORACLE_CONFIG, oracleError } from '../OracleConfig';
import { likeRegExp } from '../functions/likePattern';
import { adrciAlertLines, type AlertLogEntry } from './AlertLog';

export interface AdrciRepository {
  listDirectory(path: string): string[] | null;
  alertEntries(home: string): ReadonlyArray<Pick<AlertLogEntry, 'wallIso' | 'offset' | 'text'>>;
}

export interface AdrciReply {
  readonly lines: string[];
  readonly exit: boolean;
}

const DEFAULT_TAIL = 10;
const PRODUCTS = ['rdbms', 'clients', 'tnslsnr'];
const RULE = '*************************************************************************';

const HELP = [
  '', ' HELP [topic]', '   Available Topics:',
  ...['CREATE REPORT', 'ECHO', 'ESTIMATE', 'EXIT', 'HELP', 'HOST', 'IPS', 'PURGE', 'RUN', 'SELECT', 'SET BASE', 'SET BROWSER', 'SET CONTROL',
    'SET ECHO', 'SET EDITOR', 'SET HOMES | HOME | HOMEPATH', 'SET TERMOUT', 'SHOW ALERT', 'SHOW BASE', 'SHOW CONTROL', 'SHOW HM_RUN',
    'SHOW HOMES | HOME | HOMEPATH', 'SHOW INCDIR', 'SHOW INCIDENT', 'SHOW LOG', 'SHOW PROBLEM', 'SHOW REPORT', 'SHOW TRACEFILE', 'SPOOL'].map(topic => `        ${topic}`),
  '', ' There are other commands intended to be used directly by Oracle, type', ' "HELP EXTENDED" to see the list', '',
];

export const ADRCI_USAGE = [
  'Syntax:',
  '   adrci [-help] | [script=script_filename] ',
  '         | [exec = "one_command [;one_command;...]"]',
  '',
  'Options      Description                     (Default)',
  '-----------------------------------------------------------------',
  'script       script file name                (None)           ',
  'help         help on the command options     (None)           ',
  'exec         exec a set of commands          (None)           ',
  '-----------------------------------------------------------------',
];

export function adrciCommands(text: string): string[] {
  return text.split(/;(?=(?:[^']*'[^']*')*[^']*$)/).map(command => command.trim()).filter(command => command.length > 0);
}

export class AdrciInterpreter {
  private selected: string[] | null = null;

  constructor(private readonly repository: AdrciRepository) {}

  run(command: string): AdrciReply {
    const words = command.trim().split(/\s+/);
    const verb = words[0].toLowerCase();
    if (verb === 'exit' || verb === 'quit') return { lines: [], exit: true };
    return { lines: this.answer(command.trim(), verb, words.slice(1)), exit: false };
  }

  private answer(command: string, verb: string, rest: string[]): string[] {
    if (verb === 'help' && rest.length === 0) return HELP;
    if (verb === 'echo' && rest.length === 1) return [rest[0]];
    if (verb === 'set') return this.set(rest);
    if (verb === 'show') return rest.length === 0 ? failure(DIA_ERRORS.DIA_48417) : this.show(command, rest);
    return this.syntaxError(command);
  }

  private syntaxError(command: string): string[] {
    return failure(oracleError(DIA_ERRORS.DIA_48415, command, String(command.length)));
  }

  private homes(): string[] {
    const diag = `${ORACLE_CONFIG.BASE}/diag`;
    const present = (path: string): string[] => (this.repository.listDirectory(path) ?? []).filter(name => name !== '.' && name !== '..');
    return PRODUCTS.flatMap(product => present(`${diag}/${product}`).flatMap(owner => present(`${diag}/${product}/${owner}`)
      .filter(instance => this.repository.listDirectory(`${diag}/${product}/${owner}/${instance}/trace`) !== null)
      .map(instance => `diag/${product}/${owner}/${instance}`)));
  }

  private current(): string[] {
    return this.selected ?? this.homes();
  }

  private set(rest: string[]): string[] {
    const what = (rest[0] ?? '').toLowerCase();
    const value = rest.slice(1).join(' ');
    if (value === '' || !['home', 'homes', 'homepath', 'base'].includes(what)) return failure(DIA_ERRORS.DIA_48470);
    if (what === 'base') return value.replace(/\/$/, '') === ORACLE_CONFIG.BASE ? [] : failure(oracleError(DIA_ERRORS.DIA_48447, value));
    const chosen = new Set<string>();
    for (const wanted of value.split(',').map(path => path.trim())) {
      const matched = this.homes().filter(home => `/${home}/`.includes(`/${wanted.replace(`${ORACLE_CONFIG.BASE}/`, '').replace(/^\/|\/$/g, '')}/`));
      if (matched.length === 0) return failure(oracleError(DIA_ERRORS.DIA_48447, wanted));
      matched.forEach(home => chosen.add(home));
    }
    this.selected = this.homes().filter(home => chosen.has(home));
    return [];
  }

  private show(command: string, rest: string[]): string[] {
    const what = rest[0].toLowerCase();
    if (['home', 'homes', 'homepath'].includes(what)) return ['ADR Homes: ', ...this.current()];
    if (what === 'base') return [`ADR base is "${ORACLE_CONFIG.BASE}"`];
    if (what === 'incident' || what === 'problem') return this.current().flatMap(home => [...heading(home), '0 rows fetched', '']);
    if (what === 'tracefile') return this.traceFiles(rest.slice(1));
    if (what === 'alert') return this.alert(command, command.replace(/^\S+\s+\S+\s*/, ''));
    return this.syntaxError(command);
  }

  private traceFiles(patterns: string[]): string[] {
    const wanted = patterns.map(pattern => likeRegExp(pattern));
    return this.current().flatMap(home => (this.repository.listDirectory(`${ORACLE_CONFIG.BASE}/${home}/trace`) ?? [])
      .filter(name => /\.(trc|log)$/.test(name) && (wanted.length === 0 || wanted.some(pattern => pattern.test(name))))
      .map(name => `     ${home}/trace/${name}`));
  }

  private alert(command: string, options: string): string[] {
    const parsed = /^(?:-tail(?:\s+(?<tail>\d+))?|(?:-p\s+["']?message_text\s+like\s+'(?<like>[^']*)'["']?)?\s*(?:-term)?)$/i.exec(options);
    if (parsed === null) return this.syntaxError(command);
    const homes = this.current();
    if (/^-tail/i.test(options)) {
      if (homes.length !== 1) return failure(DIA_ERRORS.DIA_48449);
      const last = Number(parsed.groups?.tail ?? DEFAULT_TAIL);
      return last === 0 ? [] : adrciAlertLines(this.repository.alertEntries(homes[0]).slice(-last));
    }
    if (homes.length !== 1) return ['', 'Choose the home from which to view the alert log:', '', ...homes.map((home, index) => `${index + 1}: ${home}`), 'Q: to quit', ''];
    const wanted = likeRegExp(parsed.groups?.like ?? '%');
    const shown = this.repository.alertEntries(homes[0]).filter(entry => wanted.test(entry.text));
    return [...heading(homes[0]), ...(shown.length === 0 ? ['', 'No readable alert log in selected home'] : adrciAlertLines(shown))];
  }
}

function failure(message: string): string[] {
  return [message, ''];
}

function heading(home: string): string[] {
  return ['', `ADR Home = ${ORACLE_CONFIG.BASE}/${home}:`, RULE];
}
