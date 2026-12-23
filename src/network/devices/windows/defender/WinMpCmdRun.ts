import type { DefenderEngine, MalwareDetection } from './DefenderEngine';

const ACCESS_DENIED = '0x80070005';
const INVALID_COMMAND_LINE = '0x80070667';

export interface MpCmdRunContext {
  readonly engine: DefenderEngine;
  readonly isAdmin: boolean;
  readonly logFolder: string;
  readonly resolvePath: (path: string) => string;
}

export interface MpCmdRunOutcome { readonly output: string; readonly exitCode: number }

const failed = (code: string, folder: string): MpCmdRunOutcome => ({ output: `CmdTool: Failed with hr = ${code}. Check ${folder}\\MpCmdRun.log for more information`, exitCode: 2 });

const SCAN_KINDS = { 0: 'QuickScan', 1: 'QuickScan', 2: 'FullScan', 3: 'CustomScan' } as const;

export function cmdMpCmdRun(ctx: MpCmdRunContext, args: readonly string[]): MpCmdRunOutcome {
  const [verb, ...rest] = args;
  const option = (name: string): string | undefined => {
    const at = rest.findIndex((word) => word.toLowerCase() === name);
    return at < 0 ? undefined : rest[at + 1] ?? '';
  };
  const has = (name: string): boolean => option(name) !== undefined;
  const failure = (code: string): MpCmdRunOutcome => failed(code, ctx.logFolder);
  if (!ctx.isAdmin) return failure(ACCESS_DENIED);
  switch ((verb ?? '').toLowerCase()) {
    case '-checkexclusion': return option('-path') ? checkExclusion(ctx, option('-path')!) : failure(INVALID_COMMAND_LINE);
    case '-restore':
      if (has('-listall')) return listQuarantine(ctx.engine);
      if (!option('-name') && !option('-filepath') && !has('-all')) return failure(INVALID_COMMAND_LINE);
      return restore(ctx, { name: option('-name'), file: option('-filepath'), all: has('-all'), folder: option('-path') });
    case '-scan': {
      const kind = SCAN_KINDS[Number(option('-scantype') ?? 0) as keyof typeof SCAN_KINDS];
      const file = option('-file');
      if (kind === undefined || (kind === 'CustomScan') !== Boolean(file)) return failure(INVALID_COMMAND_LINE);
      ctx.engine.scan(kind, file ? ctx.resolvePath(file) : null);
      return { output: '', exitCode: ctx.engine.detections().some((detection) => ctx.engine.isActive(detection)) ? 2 : 0 };
    }
    case '-signatureupdate': return { output: '', exitCode: ctx.engine.updateDefinitions() === null ? 0 : 2 };
    default: return failure(INVALID_COMMAND_LINE);
  }
}

function checkExclusion(ctx: MpCmdRunContext, given: string): MpCmdRunOutcome {
  const path = ctx.resolvePath(given);
  const device = path.replace(/^[A-Za-z]:/, '\\Device\\HarddiskVolume1');
  const excluded = ctx.engine.excluded(path);
  const exitCode = excluded ? 0 : 1;
  return { output: `${path} [${device}] is ${excluded ? '' : 'not '}excluded. Exit code is ${exitCode}.`, exitCode };
}

function listQuarantine(engine: DefenderEngine): MpCmdRunOutcome {
  const items = engine.quarantined();
  if (items.length === 0) return { output: '', exitCode: 0 };
  const lines = [...new Set(items.map(({ threatId }) => threatId))].flatMap((threatId) => {
    const held = items.filter((item) => item.threatId === threatId);
    return [`ThreatName = ${engine.threatOf(held[0]).name}`, ...held.map((item) => `      file:${item.path} quarantined at ${utcTime(item.changedAtMs)} (UTC)`)];
  });
  return { output: ['The following items are quarantined:', '', ...lines].join('\n'), exitCode: 0 };
}

interface RestoreRequest { readonly name?: string; readonly file?: string; readonly all: boolean; readonly folder?: string }

function restore(ctx: MpCmdRunContext, { name, file, all, folder }: RestoreRequest): MpCmdRunOutcome {
  const { engine } = ctx;
  const matching = engine.quarantined()
    .filter((item) => name === undefined || engine.threatOf(item).name === name)
    .filter((item) => file === undefined || item.path.toLowerCase() === ctx.resolvePath(file).toLowerCase());
  const chosen: MalwareDetection[] = all || file !== undefined ? matching : matching.slice(-1);
  const restored = chosen.map((item) => ({ item, ok: engine.restore(item, folder ? ctx.resolvePath(folder) : null) }));
  const complete = restored.length > 0 && restored.every(({ ok }) => ok);
  return { output: '', exitCode: complete ? 0 : 2 };
}

function utcTime(atMs: number): string {
  const at = new Date(atMs);
  const hour = at.getUTCHours();
  const clock = [hour % 12 || 12, ...[at.getUTCMinutes(), at.getUTCSeconds()].map((part) => String(part).padStart(2, '0'))].join(':');
  return `${at.getUTCMonth() + 1}/${at.getUTCDate()}/${at.getUTCFullYear()} ${clock} ${hour < 12 ? 'AM' : 'PM'}`;
}
