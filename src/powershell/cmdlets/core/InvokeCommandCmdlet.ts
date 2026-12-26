import type { ICmdlet } from '../ICmdlet';
import type { CmdletContext } from '../CmdletContext';
import type { PSValue } from '@/powershell/runtime/PSEnvironment';
import type { RemoteScript, RemoteStreamItem } from '@/powershell/runtime/PSRuntime';
import type { RemoteConnectionRequest, RemoteRunspace } from '@/powershell/providers/PSProviders';
import { NULL_OR_EMPTY_COLLECTION } from '@/powershell/runtime/semantics/PSParameterBinder';
import { psValueToString } from '@/powershell/runtime/PSExpansion';
import { PSRuntimeError } from '@/powershell/runtime/PSRuntimeError';
import { markRemoteOrigin } from '@/powershell/remoting/WireValue';
import {
  connectionRequests, isSessionObject, namedCredential, remotingOf, reportConnectionFailure, sessionEntryOf, sessionNotOpen,
} from './RemotingCmdlets';
import { jobInfoToPS } from './jobInfo';
import { newErrorRecord } from '@/powershell/runtime/semantics/PSStreams';

const USING_VARIABLE = /([$@])\{?using:(\w+)\}?/gi;
const listOf = (value: PSValue | undefined): PSValue[] => (value === undefined || value === null ? [] : Array.isArray(value) ? value : [value]);

export function remoteScript(ctx: CmdletContext, source: string, args: readonly PSValue[], input: readonly PSValue[]): RemoteScript {
  const variables: Record<string, PSValue> = {};
  const script = source.replace(USING_VARIABLE, (_whole, sigil: string, name: string) => {
    const value = ctx.env.get(name);
    if (!ctx.env.has(name)) {
      throw new PSRuntimeError(`The value of the using variable '$using:${name}' cannot be retrieved because it has not been set in the local session.`);
    }
    variables[`__using_${name}`] = value;
    return `${sigil}__using_${name}`;
  });
  return { script, arguments: args, input, variables };
}

function replayRemoteError(ctx: CmdletContext, item: RemoteStreamItem, computerName: string): void {
  const record = item.value as Record<string, PSValue>;
  const category = record.CategoryInfo as Record<string, PSValue> | undefined;
  if (category !== undefined && item.text !== undefined) category.Activity = item.text.slice(0, Math.max(0, item.text.indexOf(':')));
  record.OriginInfo = { PSComputerName: computerName };
  ctx.emitErrorRecord(record);
}

export function deliverRemoteItems(
  ctx: CmdletContext, items: readonly RemoteStreamItem[], runspace: RemoteRunspace, showComputerName: boolean,
): PSValue[] {
  const { computerName, instanceId } = runspace;
  const output: PSValue[] = [];
  for (const item of items) {
    const message = (): string => psValueToString((item.value as Record<string, PSValue> | null)?.Message ?? '');
    if (item.kind === 'output') output.push(markRemoteOrigin(item.value, { computerName, runspaceId: instanceId, showComputerName }));
    else if (item.kind === 'error') replayRemoteError(ctx, item, computerName);
    else if (item.kind === 'warning') ctx.emitWarning(message());
    else if (item.kind === 'verbose') ctx.emitVerbose(message());
    else if (item.kind === 'debug') ctx.emitDebug(message());
    else if (listOf((item.value as Record<string, PSValue>).Tags).includes('PSHOST')) ctx.emitHostMessage(message());
    else ctx.emitInformation((item.value as Record<string, PSValue>).MessageData ?? message(), listOf((item.value as Record<string, PSValue>).Tags).map(psValueToString));
  }
  return output;
}

export function runOnComputer(
  ctx: CmdletContext, request: RemoteConnectionRequest, script: string, args: readonly PSValue[],
): { readonly results: readonly PSValue[] } | { readonly error: string } {
  const credential = namedCredential(ctx, 'credential');
  const opened = ctx.providers.remoting?.openRunspace({ ...request, ...(credential === undefined ? {} : { credential }) });
  if (opened === undefined) return { error: 'The RPC server is unavailable.' };
  if ('error' in opened) return opened;
  const results = runInRunspace(ctx, opened, { script, arguments: [...args], input: [], variables: {} }, false);
  opened.close();
  return { results };
}

export function runInRunspace(ctx: CmdletContext, runspace: RemoteRunspace, script: RemoteScript, showComputerName: boolean): PSValue[] {
  const answer = runspace.invoke(script);
  if ('error' in answer) {
    const record = newErrorRecord({
      message: `[${runspace.computerName}] ${answer.error}`, exceptionType: 'System.Management.Automation.Remoting.PSRemotingTransportException',
      fullyQualifiedErrorId: 'JobFailure', category: 'OperationStopped', activity: '', targetObject: runspace.computerName,
    });
    record.OriginInfo = { PSComputerName: runspace.computerName };
    ctx.emitErrorRecord(record);
    return [];
  }
  return deliverRemoteItems(ctx, answer, runspace, showComputerName);
}

export class InvokeCommandCmdlet implements ICmdlet {
  readonly name = 'invoke-command';
  readonly displayName = 'Invoke-Command';
  readonly parameters = [
    'ComputerName', 'Session', 'ScriptBlock', 'FilePath', 'ArgumentList', 'InputObject', 'Credential', 'UseSSL', 'Port',
    'SessionOption', 'HideComputerName', 'ThrottleLimit', 'NoNewScope', 'AsJob', 'JobName',
  ] as const;
  readonly switchParameters = ['UseSSL', 'HideComputerName', 'NoNewScope', 'AsJob'] as const;
  readonly parameterValues = { FilePath: 'path' } as const;
  readonly aliases = ['icm'] as const;

  execute(ctx: CmdletContext): PSValue {
    const positional = [...ctx.positional];
    const isBlock = (value: PSValue | undefined): boolean =>
      typeof value === 'object' && value !== null && (value as Record<string, PSValue>).type === 'ScriptBlock';
    const target = ctx.named['session'] ?? ctx.named['computername']
      ?? (positional.length > 0 && !isBlock(positional[0]) ? positional.shift() : undefined);
    const block = ctx.named['scriptblock'] ?? positional.find(isBlock);
    const args = listOf(ctx.named['argumentlist']);
    const input = listOf(ctx.named['inputobject'] ?? ctx.pipeInput);
    const targets = listOf(target);
    for (const [key, parameter] of [['session', 'Session'], ['computername', 'ComputerName']] as const) {
      const given = ctx.named[key];
      if (given === null || (Array.isArray(given) && (given.length === 0 || given.some(entry => entry === null || entry === undefined)))) {
        throw new PSRuntimeError(`Cannot validate argument on parameter '${parameter}'. ${NULL_OR_EMPTY_COLLECTION}`, 'System.Management.Automation.ParameterBindingValidationException');
      }
    }

    if (targets.length === 0) return block === undefined ? null : ctx.invokeBlock(block as never, null, {}, args);
    const source = this.scriptSource(ctx, block);
    if (source === null) return null;
    const script = remoteScript(ctx, source, args, input);
    const jobs = ctx.named['asjob'] === true ? ctx.providers.jobs : null;
    jobs?.beginRecording();
    const results = targets.every(isSessionObject)
      ? this.throughSessions(ctx, targets as Array<Record<string, PSValue>>, script)
      : this.throughConnections(ctx, targets.map(psValueToString), script);
    if (jobs !== null && jobs !== undefined) {
      const jobName = ctx.named['jobname'] === undefined ? undefined : psValueToString(ctx.named['jobname']);
      return jobInfoToPS(jobs.startJob(jobName, results, jobs.endRecording(), {
        typeName: 'RemoteJob', location: targets.map(entry => psValueToString((entry as Record<string, PSValue>).ComputerName ?? entry)).join(','), command: source,
      }));
    }
    return results.length === 1 ? results[0] : results;
  }

  private scriptSource(ctx: CmdletContext, block: PSValue | undefined): string | null {
    const path = ctx.named['filepath'];
    if (path === undefined) return block === undefined ? null : psValueToString(block);
    const text = psValueToString(path);
    if (!/\.ps1$/i.test(text)) {
      throw new PSRuntimeError('The value of the FilePath parameter must be a PowerShell script file. '
        + 'Enter the path to a file with a .ps1 file name extension and try the command again.', 'System.ArgumentException');
    }
    const fs = ctx.providers.filesystem;
    const absolute = fs?.normalizePath(ctx.runtime.locations.resolve(text) ?? text, fs.getCwd()) ?? text;
    if (fs === null || fs === undefined || !fs.exists(absolute)) {
      throw new PSRuntimeError(`Cannot find path '${absolute}' because it does not exist.`, 'System.Management.Automation.ItemNotFoundException');
    }
    return fs.readFile(absolute);
  }

  private throughSessions(ctx: CmdletContext, sessions: ReadonlyArray<Record<string, PSValue>>, script: RemoteScript): PSValue[] {
    return sessions.flatMap((session) => {
      const entry = sessionEntryOf(ctx, session);
      if (entry === null || !entry.runspace.isOpen()) {
        ctx.emitFailure({
          message: sessionNotOpen(session), exceptionType: 'System.Management.Automation.Runspaces.InvalidRunspaceStateException',
          errorId: 'PSSessionStateBroken', category: 'OpenError', target: psValueToString(session.ComputerName),
        });
        return [];
      }
      return runInRunspace(ctx, entry.runspace, script, this.showsName(ctx));
    });
  }

  private throughConnections(ctx: CmdletContext, names: readonly string[], script: RemoteScript): PSValue[] {
    const remoting = remotingOf(ctx);
    return connectionRequests(ctx, names).flatMap((request) => {
      const outcome = remoting.openRunspace(request);
      if ('error' in outcome) {
        reportConnectionFailure(ctx, request.computerName, outcome.error, '');
        return [];
      }
      const results = runInRunspace(ctx, outcome, script, this.showsName(ctx));
      outcome.close();
      return results;
    });
  }

  private showsName(ctx: CmdletContext): boolean { return ctx.named['hidecomputername'] !== true; }
}
