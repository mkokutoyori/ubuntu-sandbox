import type { ICmdlet } from '../ICmdlet';
import type { CmdletContext } from '../CmdletContext';
import type { PSValue } from '@/powershell/runtime/PSEnvironment';
import { PSRuntimeError } from '@/powershell/runtime/PSRuntime';
import { psValueToString, withTypeName } from '@/powershell/runtime/PSExpansion';
import { cimRowToObject } from '@/powershell/runtime/dotnetDateTime';
import { commandNotFoundMessage } from '@/powershell/commandNotFound';
import { wildcardMatches } from '@/powershell/runtime/PSWildcard';
import { asHashtable } from '@/powershell/runtime/PSHashtable';
import { runOnComputer } from './InvokeCommandCmdlet';
import { HOTFIX_TYPE } from '@/network/devices/windows/PSPipeline';

const QUICK_FIX_CLASS = 'Win32_QuickFixEngineering';

function textList(value: PSValue | undefined): string[] {
  return value === undefined || value === null ? [] : (Array.isArray(value) ? value : [value]).map((entry) => psValueToString(entry));
}

export class GetHotFixCmdlet implements ICmdlet {
  readonly name = 'get-hotfix';
  readonly displayName = 'Get-HotFix';
  readonly aliases = [] as const;
  readonly parameters = ['Id', 'Description', 'ComputerName', 'Credential'] as const;

  execute(ctx: CmdletContext): PSValue {
    const rows = ctx.providers.wmi?.instances(QUICK_FIX_CLASS);
    if (!rows) throw new PSRuntimeError(commandNotFoundMessage('Get-HotFix'));
    const ids = textList(ctx.named['id'] ?? ctx.named['hfid'] ?? ctx.positional[0]).map((id) => id.toLowerCase());
    const descriptions = textList(ctx.named['description']);
    if (ids.length > 0 && descriptions.length > 0) {
      throw new PSRuntimeError('Get-HotFix: Parameter set cannot be resolved using the specified named parameters. One or more parameters issued cannot be used together or an insufficient number of parameters were provided.');
    }
    const computers = textList(ctx.named['computername'] ?? ctx.named['cn']);
    const own = (ctx.providers.network?.getHostname?.() ?? '').toLowerCase();
    return (computers.length === 0 ? ['localhost'] : computers).flatMap((computer): PSValue[] => {
      if (!['localhost', '.', '127.0.0.1', own].includes(computer.toLowerCase())) {
        const selection = Object.fromEntries(Object.entries({ Id: ctx.named['id'] ?? ctx.named['hfid'] ?? ctx.positional[0], Description: ctx.named['description'] })
          .filter((entry): entry is [string, PSValue] => entry[1] !== undefined));
        const answer = runOnComputer(ctx, { computerName: computer, throughRpc: true }, 'param($selection) Get-HotFix @selection', [asHashtable(selection)]);
        if ('results' in answer) return [...answer.results];
        ctx.emitError(/denied/i.test(answer.error)
          ? 'Get-HotFix: Access is denied. (0x80070005 (E_ACCESSDENIED))'
          : 'Get-HotFix: The RPC server is unavailable. (0x800706BA)');
        return [];
      }
      const kept = rows
        .filter((row) => ids.length === 0 || ids.includes(row.HotFixID.toLowerCase()))
        .filter((row) => descriptions.length === 0 || descriptions.some((wanted) => wildcardMatches(wanted, row.Description)));
      if (kept.length === 0 && ids.length > 0) {
        ctx.emitError(`Get-HotFix: Cannot find the requested hotfix on the '${computer}' computer. Verify the input and run the command again.`);
      }
      return kept.map((row) => withTypeName({
        PSComputerName: row.CSName, ...cimRowToObject(row, ctx.providers),
      }, HOTFIX_TYPE));
    });
  }
}
