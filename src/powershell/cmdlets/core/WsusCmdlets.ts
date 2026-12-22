import type { ICmdlet } from '../ICmdlet';
import type { CmdletContext } from '../CmdletContext';
import { PSRuntimeError } from '@/powershell/runtime/PSRuntime';
import type { PSValue } from '@/powershell/runtime/PSEnvironment';
import type { IWsusProvider, IWindowsUpdateProvider, WsusComputerInfo, WsusUpdateInfo } from '@/powershell/providers/PSProviders';
import { psValueToString } from '@/powershell/runtime/PSExpansion';
import { ZonedDate } from '@/network/core/time/ZonedDate';
import { withMethods } from '@/powershell/runtime/objectMethods';
import { commandNotFoundMessage } from '@/powershell/commandNotFound';

const KB_ID = '__kbId__';

function requireWsus(ctx: CmdletContext, cmdletName: string): IWsusProvider {
  if (!ctx.providers.wsus) throw new PSRuntimeError(commandNotFoundMessage(cmdletName));
  return ctx.providers.wsus;
}

function requireWindowsUpdate(ctx: CmdletContext, cmdletName: string): IWindowsUpdateProvider {
  if (!ctx.providers.windowsUpdate) throw new PSRuntimeError(commandNotFoundMessage(cmdletName));
  return ctx.providers.windowsUpdate;
}

function wsusUpdateObject(update: WsusUpdateInfo): Record<string, PSValue> {
  const row: Record<string, PSValue> = {
    Title: update.title,
    Classification: update.classification,
    'Installed/Not Applicable Percentage': update.installedOrNotApplicablePercentage,
    Approved: update.approved,
  };
  Object.defineProperty(row, 'Update', {
    value: { Title: update.title, KnowledgebaseArticles: [update.kbId.replace(/^KB/, '')], UpdateClassificationTitle: update.classification },
    enumerable: false,
  });
  return Object.defineProperty(row, KB_ID, { value: update.id, enumerable: false });
}

function choice(ctx: CmdletContext, cmdlet: string, parameter: string, values: readonly string[]): string | null {
  const given = ctx.named[parameter.toLowerCase()];
  if (given === undefined) return null;
  const match = values.find((value) => value.toLowerCase() === psValueToString(given).toLowerCase());
  if (match !== undefined) return match;
  throw new PSRuntimeError(`${cmdlet}: Cannot bind parameter '${parameter}'. Cannot convert value "${psValueToString(given)}" to type. Specify one of the following enumerator names and try again: ${values.join(', ')}`);
}

const CLASSIFICATIONS: Readonly<Record<string, (update: WsusUpdateInfo) => boolean>> = {
  All: () => true,
  Critical: (update) => update.classification === 'Critical Updates',
  Security: (update) => update.classification === 'Security Updates',
  WSUS: () => false,
};

const APPROVALS: Readonly<Record<string, (update: WsusUpdateInfo) => boolean>> = {
  Approved: (update) => update.approved === 'Install' || update.approved === 'Uninstall',
  Unapproved: (update) => update.approved === 'NotApproved',
  AnyExceptDeclined: (update) => update.approved !== 'Declined',
  Declined: (update) => update.approved === 'Declined',
};

const hasStatus = (update: WsusUpdateInfo): boolean => update.installedOrNotApplicablePercentage !== null;
const someUpToDate = (update: WsusUpdateInfo): boolean => (update.installedOrNotApplicablePercentage ?? 0) > 0;

const STATUSES: Readonly<Record<string, (update: WsusUpdateInfo) => boolean>> = {
  Any: () => true,
  NoStatus: (update) => !hasStatus(update),
  InstalledOrNotApplicable: someUpToDate,
  InstalledOrNotApplicableOrNoStatus: (update) => !hasStatus(update) || someUpToDate(update),
  Failed: () => false,
  Needed: (update) => update.computersNeeding > 0,
  FailedOrNeeded: (update) => update.computersNeeding > 0,
};

export class GetWsusUpdateCmdlet implements ICmdlet {
  readonly name = 'get-wsusupdate';
  readonly aliases = [] as const;
  readonly parameters = ['Classification', 'Approval', 'Status', 'UpdateServer'] as const;
  readonly displayName = 'Get-WsusUpdate';

  execute(ctx: CmdletContext): PSValue {
    const wsus = requireWsus(ctx, this.displayName);
    const classification = choice(ctx, this.displayName, 'Classification', Object.keys(CLASSIFICATIONS)) ?? 'All';
    const approval = choice(ctx, this.displayName, 'Approval', Object.keys(APPROVALS)) ?? 'AnyExceptDeclined';
    const status = choice(ctx, this.displayName, 'Status', Object.keys(STATUSES)) ?? 'Any';
    return wsus.listCatalog()
      .filter((update) => CLASSIFICATIONS[classification](update) && APPROVALS[approval](update) && STATUSES[status](update))
      .map(wsusUpdateObject);
  }
}

function targetUpdates(ctx: CmdletContext): string[] {
  const given = ctx.named['update'] ?? ctx.pipeInput;
  return (Array.isArray(given) ? given : [given])
    .flatMap((entry) => (entry as unknown as Record<string, string | undefined> | null)?.[KB_ID] ?? []);
}

function missing(cmdlet: string, parameters: string): string {
  return `${cmdlet}: Cannot process command because of one or more missing mandatory parameters: ${parameters}.`;
}

export class ApproveWsusUpdateCmdlet implements ICmdlet {
  readonly name = 'approve-wsusupdate';
  readonly aliases = [] as const;
  readonly parameters = ['Update', 'TargetGroupName', 'Action'] as const;
  readonly displayName = 'Approve-WsusUpdate';

  execute(ctx: CmdletContext): PSValue {
    const wsus = requireWsus(ctx, this.displayName);
    const action = choice(ctx, this.displayName, 'Action', ['Install', 'Uninstall', 'NotApproved']) as 'Install' | 'Uninstall' | 'NotApproved' | null;
    const group = psValueToString(ctx.named['targetgroupname'] ?? '');
    if (action === null || group === '') {
      ctx.emitError(missing(this.displayName, [action === null ? 'Action' : '', group === '' ? 'TargetGroupName' : ''].filter(Boolean).join(' ')));
      return null;
    }
    for (const kbId of targetUpdates(ctx)) {
      const result = wsus.approveUpdate(kbId, group, action);
      if (!result.ok) { ctx.emitError(`${this.displayName}: ${result.message}`); return null; }
    }
    return null;
  }
}

export class DenyWsusUpdateCmdlet implements ICmdlet {
  readonly name = 'deny-wsusupdate';
  readonly aliases = [] as const;
  readonly parameters = ['Update'] as const;
  readonly displayName = 'Deny-WsusUpdate';

  execute(ctx: CmdletContext): PSValue {
    const wsus = requireWsus(ctx, this.displayName);
    for (const kbId of targetUpdates(ctx)) wsus.declineUpdate(kbId);
    return null;
  }
}

const PRODUCT_TITLE = '__productTitle__';

export class GetWsusProductCmdlet implements ICmdlet {
  readonly name = 'get-wsusproduct';
  readonly aliases = [] as const;
  readonly parameters = ['TitleIncludes', 'UpdateServer'] as const;
  readonly displayName = 'Get-WsusProduct';

  execute(ctx: CmdletContext): PSValue {
    const part = psValueToString(ctx.named['titleincludes'] ?? '').toLowerCase();
    return requireWsus(ctx, this.displayName).listProducts().filter(({ title }) => title.toLowerCase().includes(part)).map(({ title, id }) => {
      const row: Record<string, PSValue> = { Title: title, ID: id };
      Object.defineProperty(row, 'Product', { value: { Title: title, Id: id }, enumerable: false });
      return Object.defineProperty(row, PRODUCT_TITLE, { value: title, enumerable: false });
    });
  }
}

export class SetWsusProductCmdlet implements ICmdlet {
  readonly name = 'set-wsusproduct';
  readonly aliases = [] as const;
  readonly parameters = ['Product', 'Disable'] as const;
  readonly displayName = 'Set-WsusProduct';

  execute(ctx: CmdletContext): PSValue {
    const wsus = requireWsus(ctx, this.displayName);
    for (const product of ([] as PSValue[]).concat(ctx.named['product'] ?? ctx.pipeInput ?? [])) {
      const title = (product as unknown as Record<string, string | undefined>)[PRODUCT_TITLE];
      if (title !== undefined) wsus.selectProduct(title, ctx.named['disable'] !== true);
    }
    return null;
  }
}

export class GetWsusServerCmdlet implements ICmdlet {
  readonly name = 'get-wsusserver';
  readonly aliases = [] as const;
  readonly parameters = [] as const;
  readonly displayName = 'Get-WsusServer';

  execute(ctx: CmdletContext): PSValue {
    const wsus = requireWsus(ctx, this.displayName);
    const groupObject = (name: string): PSValue => ({ Name: name });
    return withMethods({ Name: ctx.providers.network?.getHostname?.() ?? '', PortNumber: wsus.port() }, {
      GetComputerTargetGroups: () => wsus.listGroups().map(groupObject),
      GetSubscription: () => withMethods({}, {
        StartSynchronization: () => { wsus.synchronise(); return null; },
        StartSynchronizationForCategoryOnly: () => null,
        GetSynchronizationStatus: () => 'NotProcessing',
      }),
      CreateComputerTargetGroup: (name) => {
        const result = wsus.createGroup(psValueToString(name));
        if (!result.ok) throw new PSRuntimeError(`MethodInvocationException: Exception calling "CreateComputerTargetGroup" with "1" argument(s): "${result.message}"`);
        return groupObject(psValueToString(name));
      },
    });
  }
}

function computerObject(ctx: CmdletContext, computer: WsusComputerInfo): PSValue {
  const row: Record<string, PSValue> = {
    Computer: computer.computer,
    'IP Address': computer.address,
    'Operating System': computer.operatingSystem,
    'Last Status Report': ZonedDate.in(computer.lastStatusMs, ctx.providers.identity?.timezone) as unknown as PSValue,
  };
  return Object.defineProperty(row, 'ComputerTargetGroup', { value: computer.group, enumerable: false });
}

export class GetWsusComputerCmdlet implements ICmdlet {
  readonly name = 'get-wsuscomputer';
  readonly aliases = [] as const;
  readonly parameters = ['All', 'NameIncludes', 'ComputerTargetGroups', 'UpdateServer'] as const;
  readonly displayName = 'Get-WsusComputer';

  execute(ctx: CmdletContext): PSValue {
    const wsus = requireWsus(ctx, this.displayName);
    const part = psValueToString(ctx.named['nameincludes'] ?? '').toLowerCase();
    const groups = ([] as PSValue[]).concat(ctx.named['computertargetgroups'] ?? []).map((group) => psValueToString(group).toLowerCase());
    return wsus.listComputers()
      .filter((computer) => computer.computer.toLowerCase().includes(part))
      .filter((computer) => groups.length === 0 || groups.includes(computer.group.toLowerCase()))
      .map((computer) => computerObject(ctx, computer));
  }
}

export class SetWUSettingsCmdlet implements ICmdlet {
  readonly name = 'set-wusettings';
  readonly aliases = [] as const;
  readonly parameters = ['WUServer', 'TargetGroup'] as const;
  readonly displayName = 'Set-WUSettings';

  execute(ctx: CmdletContext): PSValue {
    const agent = requireWindowsUpdate(ctx, this.displayName);
    const server = psValueToString(ctx.named['wuserver'] ?? '');
    if (!server) { ctx.emitError(missing(this.displayName, 'WUServer')); return null; }
    agent.pointAtServer(server, ctx.named['targetgroup'] === undefined ? undefined : psValueToString(ctx.named['targetgroup']));
    return null;
  }
}

export class GetWindowsUpdateCmdlet implements ICmdlet {
  readonly name = 'get-windowsupdate';
  readonly aliases = [] as const;
  readonly parameters = [] as const;
  readonly displayName = 'Get-WindowsUpdate';

  execute(ctx: CmdletContext): PSValue {
    const agent = requireWindowsUpdate(ctx, this.displayName);
    try {
      return agent.search('IsInstalled=0').map((update) => ({ KB: update.kbId, Title: update.title }));
    } catch (error) {
      ctx.emitError(`${this.displayName}: ${(error as Error).message}`);
      return null;
    }
  }
}
