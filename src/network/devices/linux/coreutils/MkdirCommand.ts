import { strerror } from '@/network/core/Errno';
import { applyMode, compileMode } from '../ChmodMode';
import { getoptDiagnostic, shortOptions, type LongOption } from '../commands/Getopt';
import { actorOf, blockingComponent, displayedComponent, type ShellContext } from '../LinuxFileCommands';
import { Streams, docsResult, quoteLocale, quoteShell, usageFailure, type CoreutilsRun } from './CoreutilsKit';

const LONG_OPTIONS: readonly LongOption[] = [
  { name: 'mode', letter: 'm', takesArgument: true },
  { name: 'parents', letter: 'p', takesArgument: false },
  { name: 'verbose', letter: 'v', takesArgument: false },
  { name: 'context', letter: 'Z', takesArgument: true },
  { name: 'help', letter: 'H', takesArgument: false },
  { name: 'version', letter: 'V', takesArgument: false },
];

const INTERMEDIATE_BITS = 0o300;

export function mkdirOperands(args: readonly string[]): string[] {
  const operands: string[] = [];
  for (const item of shortOptions(args, 'm:pvZ', LONG_OPTIONS)) if (item.kind === 'operand') operands.push(item.value);
  return operands;
}

export function runMkdir(ctx: ShellContext, args: readonly string[]): CoreutilsRun {
  let parents = false;
  let verbose = false;
  let modeText: string | null = null;
  const operands: string[] = [];
  for (const item of shortOptions(args, 'm:pvZ', LONG_OPTIONS)) {
    if (item.kind === 'operand') { operands.push(item.value); continue; }
    if (item.kind !== 'option') return usageFailure('mkdir', getoptDiagnostic('mkdir', item));
    switch (item.letter) {
      case 'H': return docsResult('mkdir', 'help');
      case 'V': return docsResult('mkdir', 'version');
      case 'p': parents = true; break;
      case 'v': verbose = true; break;
      case 'm': modeText = item.argument ?? ''; break;
      default: break;
    }
  }
  if (operands.length === 0) return usageFailure('mkdir', 'mkdir: missing operand');
  const streams = new Streams();
  const defaultMode = 0o777 & ~ctx.umask;
  let finalMode = defaultMode;
  if (modeText !== null) {
    const spec = compileMode(modeText);
    if (spec === null) {
      streams.diagnostic(`mkdir: invalid mode ${quoteLocale(modeText)}`);
      streams.exitCode = 1;
      return streams.result();
    }
    finalMode = applyMode(spec, 0o777, true, ctx.umask);
  }
  const actor = actorOf(ctx);
  const say = (shown: string): void => {
    if (verbose) streams.stdout(`mkdir: created directory ${quoteShell(shown)}\n`);
  };
  const fail = (shown: string, reason: string): void => {
    streams.diagnostic(`mkdir: cannot create directory ${quoteLocale(shown)}: ${reason}`);
    streams.exitCode = 1;
  };
  for (const operand of operands) {
    const path = ctx.vfs.path(operand, ctx.cwd, actor);
    const absPath = path.value;
    if (absPath.startsWith('/proc/') && !path.exists()) { fail(operand, 'No such file or directory'); continue; }
    if (parents) {
      if (path.isDirectory()) continue;
      const blocker = blockingComponent(ctx, path, operand);
      if (blocker !== null) {
        if (blocker.last && blocker.isLink && ctx.vfs.symlinkLoops(blocker.entry.value)) {
          streams.diagnostic(`mkdir: cannot stat ${quoteLocale(operand)}: ${strerror('ELOOP')}`);
          streams.exitCode = 1;
        } else fail(blocker.shown, blocker.reason);
        continue;
      }
      const missing: string[] = [];
      for (let probe = absPath; probe !== '/' && !ctx.vfs.exists(probe); probe = probe.slice(0, probe.lastIndexOf('/')) || '/') missing.unshift(probe);
      if (!ctx.vfs.path(missing[0], '/', actor).acceptsCreation('mkdir')) {
        fail(displayedComponent(operand, absPath, missing, missing[0]), 'Permission denied');
        continue;
      }
      let blocked = false;
      for (const component of missing) {
        const last = component === absPath;
        if (ctx.vfs.exists(component)) continue;
        const frozen = ctx.vfs.mayCreate(component);
        if (frozen !== null) { fail(operand, strerror(frozen)); blocked = true; break; }
        ctx.vfs.mkdir(component, last ? finalMode : defaultMode | INTERMEDIATE_BITS, ctx.uid, ctx.gid);
        say(displayedComponent(operand, absPath, missing, component));
      }
      if (blocked) continue;
      continue;
    }
    if (path.entry().lexists()) { fail(operand, 'File exists'); continue; }
    const unreachable = path.traversalRefusal();
    if (unreachable !== null) { fail(operand, unreachable); continue; }
    const frozen = ctx.vfs.mayCreate(absPath);
    if (frozen !== null) { fail(operand, strerror(frozen)); continue; }
    if (!path.acceptsCreation('mkdir')) { fail(operand, 'Permission denied'); continue; }
    if (!ctx.vfs.mkdir(absPath, finalMode, ctx.uid, ctx.gid)) {
      fail(operand, strerror(ctx.vfs.freeInodes() === 0 ? 'ENOSPC' : ctx.vfs.writeErrno));
      continue;
    }
    say(operand);
  }
  return streams.result();
}
