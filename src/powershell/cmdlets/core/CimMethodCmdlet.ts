import type { ICmdlet } from '../ICmdlet';
import type { CmdletContext } from '../CmdletContext';
import type { PSValue } from '@/powershell/runtime/PSEnvironment';
import { psValueToString } from '@/powershell/runtime/PSExpansion';
import { selectWhere, WqlInvalidQuery, WMI_INVALID_QUERY } from '@/network/devices/windows/WqlWhere';
import { fail, missingParameter } from '../cimCommon';
import { cimClassOf, cimInstancesOf } from './SystemMgmtCmdlets';

type CimRow = Record<string, PSValue>;
type CimMethod = (ctx: CmdletContext, instance: CimRow, argument: (name: string) => PSValue | undefined) => number;

const INVALID_METHOD = 'Invalid method ';
const INVALID_PARAMETERS = 'Invalid method Parameter(s) ';

const METHODS: Readonly<Record<string, Readonly<Record<string, CimMethod>>>> = {
  win32_networkadapterconfiguration: {
    settcpipnetbios: (ctx, instance, argument) => {
      const option = Number(psValueToString(argument('TcpipNetbiosOptions') ?? ''));
      if (![0, 1, 2].includes(option) || argument('TcpipNetbiosOptions') === undefined) throw new RangeError(INVALID_PARAMETERS);
      return ctx.providers.network?.setTcpipNetbios(psValueToString(instance.SettingID), option) ?? 1;
    },
  },
};

const QUERY = /^\s*select\s+\*\s+from\s+(\w+)(?:\s+where\s+(.+))?\s*$/i;

export class InvokeCimMethodCmdlet implements ICmdlet {
  readonly name = 'invoke-cimmethod';
  readonly displayName = 'Invoke-CimMethod';
  readonly aliases = ['icim'] as const;
  readonly description = 'Invokes a method of a CIM class.';
  readonly parameters = ['InputObject', 'ClassName', 'Query', 'MethodName', 'Arguments', 'ComputerName', 'WhatIf', 'Confirm'] as const;
  readonly closedParameterSet = true as const;

  execute(ctx: CmdletContext): PSValue {
    const methodName = ctx.named['methodname'] ?? ctx.positional[ctx.pipeInput === null || ctx.pipeInput === undefined ? 1 : 0];
    if (methodName === undefined) return missingParameter(ctx, this.displayName, 'MethodName');
    const targets = this.targetsOf(ctx);
    if (targets === null) return null;
    const given = (ctx.named['arguments'] ?? null) as CimRow | null;
    const argument = (name: string): PSValue | undefined => {
      const key = Object.keys(given ?? {}).find((candidate) => candidate.toLowerCase() === name.toLowerCase());
      return key === undefined ? undefined : given![key];
    };
    const results: CimRow[] = [];
    for (const { className, instance } of targets) {
      const method = METHODS[className]?.[psValueToString(methodName).toLowerCase()];
      if (method === undefined) { fail(ctx, this.displayName, INVALID_METHOD); continue; }
      if (ctx.named['whatif'] === true) {
        ctx.emit(`What if: Performing the operation "Invoke-CimMethod: ${psValueToString(methodName)}" on target "${psValueToString(instance.Description)}".`);
        continue;
      }
      try {
        results.push({ ReturnValue: method(ctx, instance, argument), PSComputerName: null });
      } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        fail(ctx, this.displayName, error.message);
      }
    }
    return results.length === 0 ? null : results as PSValue;
  }

  private targetsOf(ctx: CmdletContext): Array<{ className: string; instance: CimRow }> | null {
    const input = ctx.named['inputobject'] ?? ctx.pipeInput;
    if (input !== null && input !== undefined) {
      return (Array.isArray(input) ? input : [input]).map((instance) => ({ className: cimClassOf(instance), instance: instance as CimRow }));
    }
    const query = ctx.named['query'];
    const parsed = query === undefined ? null : QUERY.exec(psValueToString(query));
    if (query !== undefined && parsed === null) return fail(ctx, this.displayName, WMI_INVALID_QUERY);
    const className = (parsed?.[1] ?? psValueToString(ctx.named['classname'] ?? ctx.positional[0] ?? '')).toLowerCase();
    if (className === '') return missingParameter(ctx, this.displayName, 'ClassName');
    const found = cimInstancesOf(ctx, className);
    const rows = (found === null ? [] : Array.isArray(found) ? found : [found]) as CimRow[];
    if (parsed?.[2] === undefined) return rows.map((instance) => ({ className, instance }));
    try {
      return selectWhere(rows, parsed[2], [...new Set(rows.flatMap((row) => Object.keys(row)))]).map((instance) => ({ className, instance }));
    } catch (error) {
      if (!(error instanceof WqlInvalidQuery)) throw error;
      return fail(ctx, this.displayName, WMI_INVALID_QUERY);
    }
  }
}
