import { err, ok, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import { formatFailureTime, formatOracleDate, rmanNowMs, rmanWall } from '../core/pureUtils';
import { RMAN_CHANGE_FAILURE_PROMPT, RMAN_ERRORS, RMAN_OPEN_PROMPT, RMAN_REPAIR_PROMPT, rmanMessage, rmanStack } from '../core/RmanMessages';
import {
  REPAIR_STRATEGY, databaseFindings, manualActions, parseFailureSelection, repairOption, repairPlan, selectedFailures,
  type FailureAdvice, type FailureSelection, type RepairOption, type RepairPlan,
} from '../core/dataRecoveryAdvisor';
import { FailureRegistry, type AdviceContent, type DatabaseFailure } from '@/database/oracle/diagnostics/FailureRegistry';
import { diagnosticHome } from '@/database/oracle/OracleConfig';
import type { DeletionPreview } from './DeleteCommand';
import type { IRmanCommand, RmanCommandContext } from './types';

const DESCRIPTION_WIDTH = 64;
const HEADER = ['Failure ID Priority Status    Time Detected Summary', '---------- -------- --------- ------------- -------'];
const NO_FAILURE = ['no failures found that match specification', ''];
const EVERY_FAILURE: FailureSelection = { excluded: [], detail: false };

export class FailureSessionState {
  private readonly ownRegistry = new FailureRegistry();
  listed: FailureSelection | null = null;
  advice: FailureAdvice | null = null;

  registry(cmdCtx: RmanCommandContext): FailureRegistry { return cmdCtx.ctx.getFailureRegistry?.() ?? this.ownRegistry; }

  assess(cmdCtx: RmanCommandContext): readonly DatabaseFailure[] {
    return this.registry(cmdCtx).assess(databaseFindings(cmdCtx.ctx), rmanNowMs(cmdCtx.ctx));
  }
}

const standalone = new FailureSessionState();
const stateOf = (cmdCtx: RmanCommandContext): FailureSessionState => cmdCtx.failures ?? standalone;

function refusal(cmdCtx: RmanCommandContext, verb: string, message: string): Result<string[], RmanError> {
  return err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, verb, formatFailureTime(rmanWall(cmdCtx.ctx))), message));
}

function failureRow(failure: DatabaseFailure, cmdCtx: RmanCommandContext): string {
  const detected = formatOracleDate(rmanWall(cmdCtx.ctx, failure.detectedAt));
  return `${String(failure.id).padEnd(10)} ${failure.priority.padEnd(8)} ${failure.status.padEnd(9)} ${detected.padEnd(13)} ${failure.summary}`;
}

function detailLines(failure: DatabaseFailure, cmdCtx: RmanCommandContext): string[] {
  const impact = failure.impact === undefined || (failure.status === 'CLOSED' && failure.grouping) ? [] : [`  Impact: ${failure.impact}`];
  if (failure.children.length === 0) return impact;
  const children = [...failure.children].sort((a, b) => b.id - a.id);
  return [
    ...impact, `  List of child failures for parent failure ID ${failure.id}`, ...HEADER.map(line => `  ${line}`),
    ...children.flatMap(child => [`  ${failureRow(child, cmdCtx)}`, ...(child.impact === undefined ? [] : [`    Impact: ${child.impact}`])]),
  ];
}

function failureListing(failures: readonly DatabaseFailure[], detail: boolean, cmdCtx: RmanCommandContext): string[] {
  const role = cmdCtx.ctx.getInstanceState?.() === 'NOMOUNT' ? [] : ['Database Role: PRIMARY', ''];
  if (failures.length === 0) return [...role, ...NO_FAILURE];
  return [
    ...role, 'List of Database Failures', '=========================', '', ...HEADER,
    ...failures.flatMap(failure => [failureRow(failure, cmdCtx), ...(detail || (failure.status === 'CLOSED' && failure.priority !== 'CRITICAL') ? detailLines(failure, cmdCtx) : [])]), '',
  ];
}

export class ListFailureCommand implements IRmanCommand<string[]> {
  readonly name = 'LIST FAILURE';

  execute([words = '']: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    const selection = parseFailureSelection(words);
    if (selection === null) return refusal(cmdCtx, 'list', RMAN_ERRORS.RMAN_07211);
    const state = stateOf(cmdCtx);
    const open = state.assess(cmdCtx);
    state.listed = selection;
    const source = selection.closed === true ? state.registry(cmdCtx).closedFailures() : open;
    return ok(failureListing(selectedFailures(source, selection), selection.detail, cmdCtx));
  }
}

function describedOption(descriptions: readonly string[]): string[] {
  const lines: string[] = [];
  for (const word of descriptions.join('; ').split(' ')) {
    const last = lines.at(-1);
    if (last !== undefined && last.length + word.length + 1 <= DESCRIPTION_WIDTH) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  const padding = descriptions.length === 1 ? '  ' : ' ';
  return lines.map((line, index) => `${index === 0 ? '1      ' : '       '}${line}${padding}`);
}

function hasBackupOf(cmdCtx: RmanCommandContext, plan: RepairPlan): boolean {
  const snapshot = cmdCtx.catalog.listAll();
  if (snapshot.ok === false) return false;
  const usable = snapshot.value.sets.filter(set => set.level === 0 && set.pieces.some(piece => piece.status === 'AVAILABLE'));
  if (plan.controlFile) return usable.some(set => set.autobackup === true);
  const needed = [...plan.restored.map(file => file.fileNo), ...plan.blocks.map(entry => entry.fileNo)];
  return needed.every(fileNo => usable.some(set => set.datafiles.some(entry => entry.fileNo === fileNo)));
}

const actionSection = (title: string, actions: readonly string[]): string[] => [
  title, '='.repeat(title.length), ...(actions.length === 0 ? ['no manual actions available'] : actions.map((action, index) => `${index + 1}. ${action}`)), '',
];

export class AdviseFailureCommand implements IRmanCommand<string[]> {
  readonly name = 'ADVISE FAILURE';

  execute([words = '']: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    const state = stateOf(cmdCtx);
    const given = parseFailureSelection(words);
    const unspecified = words.trim() === '';
    if (given === null || (unspecified && state.listed === null)) return refusal(cmdCtx, 'advise', RMAN_ERRORS.RMAN_07211);
    const selection = unspecified ? { ...EVERY_FAILURE, detail: state.listed?.detail === true } : given;
    const failures = selectedFailures(state.assess(cmdCtx), selection);
    const listing = failureListing(failures, selection.detail, cmdCtx);
    state.advice = { options: [] };
    if (failures.length === 0) return ok(listing);

    const { ctx } = cmdCtx;
    const plan = repairPlan(ctx, failures);
    const actions = manualActions(ctx, plan);
    const record = (content: AdviceContent): void => state.registry(cmdCtx).recordAdvice(failures, content, rmanNowMs(ctx));
    const report = (lines: readonly string[]): Result<string[], RmanError> => {
      const print = (shown: readonly string[]): void => cmdCtx.bus.emit({ type: 'PROGRESS_UPDATED', jobId: 'advise-failure', stepName: 'advise', pct: 0, message: shown.join('\n') });
      print(['analyzing automatic repair options; this may take some time']);
      const channel = cmdCtx.pool?.allocate();
      if (channel?.ok === true) cmdCtx.pool?.release(channel.value);
      print(['analyzing automatic repair options complete', '', ...lines]);
      return ok(listing);
    };
    if (!hasBackupOf(cmdCtx, plan)) {
      const mandatory = [...actions, 'Contact Oracle Support Services if the preceding recommendations cannot be used, or if they do not fix the failures selected for repair'];
      record({ actions: mandatory.map(message => ({ message, required: true })) });
      return report([...actionSection('Mandatory Manual Actions', mandatory), ...actionSection('Optional Manual Actions', [])]);
    }
    const sid = ctx.dbName;
    const seed = failures.reduce((total, failure) => (total * 31 + failure.id) % 4_294_967_291, Math.floor(rmanNowMs(ctx) / 1000));
    const option = repairOption(plan, `${diagnosticHome(sid)}/hm/reco_${seed}.hm`, ctx.getInstanceState?.() === 'OPEN');
    state.advice = { options: [option] };
    record({ actions: actions.map(message => ({ message, required: false })), repair: { strategy: REPAIR_STRATEGY, scriptPath: option.scriptPath } });
    ctx.vfs.ensureDirectory?.(`${diagnosticHome(sid)}/hm`);
    ctx.vfs.writeFile(option.scriptPath, new TextEncoder().encode(`${option.script.map(line => `   ${line}`).join('\n')}\n`));
    return report([
      ...actionSection('Mandatory Manual Actions', []), ...actionSection('Optional Manual Actions', actions),
      'Automated Repair Options', '========================', 'Option Repair Description', '------ ------------------',
      ...describedOption(option.descriptions), `  Strategy: ${REPAIR_STRATEGY}`, `  Repair script: ${option.scriptPath}`, '',
    ]);
  }
}

export class RepairFailureCommand implements IRmanCommand<string[]> {
  readonly name = 'REPAIR FAILURE';

  execute([words = '']: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    const chosen = this.chosenOption(words, cmdCtx);
    if (chosen.ok === false) return chosen;
    const presented = this.presentation(chosen.value);
    if (/\bPREVIEW\b/i.test(words)) return ok([...presented, '']);
    const repaired = this.repair(chosen.value, cmdCtx, true);
    return repaired.ok === false ? err({ ...repaired.error, preamble: [...presented, ...(repaired.error.preamble ?? [])] }) : ok([...presented, ...repaired.value]);
  }

  preview([words = '']: string[], cmdCtx: RmanCommandContext): Result<DeletionPreview | null, RmanError> {
    if (/\b(?:PREVIEW|NOPROMPT)\b/i.test(words)) return ok(null);
    const chosen = this.chosenOption(words, cmdCtx);
    if (chosen.ok === false) return ok(null);
    return ok({
      announcesChannels: true, listing: [...this.presentation(chosen.value), ''], prompt: RMAN_REPAIR_PROMPT,
      proceed: () => this.repair(chosen.value, cmdCtx, false), declined: () => ok([]),
    });
  }

  private chosenOption(words: string, cmdCtx: RmanCommandContext): Result<RepairOption, RmanError> {
    const { advice } = stateOf(cmdCtx);
    if (advice === null) return refusal(cmdCtx, 'repair', RMAN_ERRORS.RMAN_06954) as Result<never, RmanError>;
    if (advice.options.length === 0) return refusal(cmdCtx, 'repair', RMAN_ERRORS.RMAN_06953) as Result<never, RmanError>;
    const wanted = /USING ADVISE OPTION\s+(\d+)/i.exec(words)?.[1] ?? '1';
    const option = advice.options[Number(wanted) - 1];
    return option === undefined ? refusal(cmdCtx, 'repair', rmanMessage(RMAN_ERRORS.RMAN_06943, wanted)) as Result<never, RmanError> : ok(option);
  }

  private presentation(option: RepairOption): string[] {
    return [`Strategy: ${REPAIR_STRATEGY}`, `Repair script: ${option.scriptPath}`, '', 'contents of repair script:', ...option.script.map(line => `   ${line}`)];
  }

  private repair(option: RepairOption, cmdCtx: RmanCommandContext, unattended: boolean): Result<string[], RmanError> {
    const print = (...lines: string[]): void => cmdCtx.bus.emit({ type: 'PROGRESS_UPDATED', jobId: 'repair-failure', stepName: 'repair', pct: 0, message: lines.join('\n') });
    print('executing repair script', '');
    const statements = option.script.filter(line => !line.startsWith('#')).map(line => line.replace(/;$/, ''));
    const ran = cmdCtx.runBlock?.(statements) ?? ok([]);
    if (ran.ok === false) return ran;
    if (ran.value.length > 0) print(...ran.value);
    stateOf(cmdCtx).advice = null;
    print('repair failure complete');
    if (!option.offersToOpen) { print(''); return ok([]); }
    const open = (): Result<string[], RmanError> => {
      const opened = cmdCtx.ctx.runSqlStatement?.('ALTER DATABASE OPEN');
      return ok(opened?.ok === false ? [opened.error, ''] : ['database opened', '']);
    };
    if (unattended) {
      const opened = open();
      if (opened.ok) print(...opened.value);
      return ok([]);
    }
    print('');
    cmdCtx.ask?.({ listing: [], prompt: RMAN_OPEN_PROMPT, proceed: open, declined: () => ok([]) });
    return ok([]);
  }
}

export class ChangeFailureCommand implements IRmanCommand<string[]> {
  readonly name = 'CHANGE FAILURE';

  execute(args: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    const asked = this.change(args, cmdCtx);
    if (asked.failures.length === 0) return ok(asked.listing);
    return ok([...asked.listing.slice(0, -1), ...asked.apply()]);
  }

  preview(args: string[], cmdCtx: RmanCommandContext): Result<DeletionPreview | null, RmanError> {
    const asked = this.change(args, cmdCtx);
    if (asked.failures.length === 0) return ok(null);
    return ok({ listing: asked.listing, prompt: RMAN_CHANGE_FAILURE_PROMPT, proceed: () => ok(asked.apply()), declined: () => ok([]) });
  }

  private change([selected = '', change = '']: string[], cmdCtx: RmanCommandContext): { failures: DatabaseFailure[]; listing: string[]; apply: () => string[] } {
    const state = stateOf(cmdCtx);
    const failures = selectedFailures(state.assess(cmdCtx), parseFailureSelection(selected) ?? EVERY_FAILURE);
    const registry = state.registry(cmdCtx);
    const priority = /PRIORITY\s+(HIGH|LOW)/i.exec(change)?.[1]?.toUpperCase() as 'HIGH' | 'LOW' | undefined;
    return {
      failures, listing: failureListing(failures, false, cmdCtx),
      apply: () => {
        const now = rmanNowMs(cmdCtx.ctx);
        const changeable = failures.filter(failure => priority === undefined || failure.priority !== 'CRITICAL');
        for (const failure of changeable) priority === undefined ? registry.close(failure, now) : registry.changePriority(failure, priority, now);
        return [priority === undefined ? `closed ${changeable.length} failures` : `changed ${changeable.length} failures to ${priority} priority`, ''];
      },
    };
  }
}
