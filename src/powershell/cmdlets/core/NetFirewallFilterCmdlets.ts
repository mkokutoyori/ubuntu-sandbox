import type { ICmdlet } from '../ICmdlet';
import type { CmdletContext } from '../CmdletContext';
import type { PSValue } from '@/powershell/runtime/PSEnvironment';
import { psValueToString } from '@/powershell/runtime/PSExpansion';
import { parseFirewallProtocol, type NetFirewallRuleEntry } from '@/network/devices/windows/netFirewallRule';
import { remoteCimRefusal } from '../cimCommon';
import { firewallRuleNameOf, planFirewallRuleChange, requireNetwork, withInstanceId } from './NetworkCmdlets';

type FilterObject = Record<string, PSValue>;

const UNMODELLED = ['GPOSession', 'ThrottleLimit', 'AsJob'] as const;
const NOT_CARRIED: ReadonlyMap<string, string> = new Map(UNMODELLED.map((name) => [name.toLowerCase(), name]));
const PERSISTENT_STORE = 'persistentstore';

const asList = (value: string): PSValue => {
  const parts = value.split(',');
  return parts.length === 1 ? parts[0] : parts;
};

const addressFilterOf = (rule: NetFirewallRuleEntry): FilterObject => withInstanceId(rule, {
  LocalAddress: asList(rule.localAddress),
  RemoteAddress: asList(rule.remoteAddress),
});

const portFilterOf = (rule: NetFirewallRuleEntry): FilterObject => withInstanceId(rule, {
  Protocol: rule.protocol,
  LocalPort: asList(rule.localPort),
  RemotePort: asList(rule.remotePort),
  IcmpType: asList(rule.icmpType ?? 'Any'),
  DynamicTarget: 'Any',
});

function refusal(ctx: CmdletContext, cmdlet: string): string | null {
  const remote = remoteCimRefusal(ctx, cmdlet);
  if (remote !== null) return remote;
  for (const [key, name] of NOT_CARRIED) {
    if (ctx.named[key] !== undefined) return `${cmdlet} : The -${name} parameter is not implemented in this simulator: CIM jobs and group policy sessions are not modelled.`;
  }
  const store = ctx.named['policystore'];
  if (store !== undefined && psValueToString(store).toLowerCase() !== PERSISTENT_STORE) {
    return `${cmdlet} : The -PolicyStore parameter accepts only PersistentStore in this simulator.`;
  }
  return null;
}

function objectsGiven(ctx: CmdletContext, parameter: string): PSValue[] | null {
  const given = ctx.named[parameter.toLowerCase()] ?? ctx.pipeInput;
  if (given === null || given === undefined) return null;
  return Array.isArray(given) ? given : [given];
}

function rulesBehind(ctx: CmdletContext, objects: readonly PSValue[]): NetFirewallRuleEntry[] {
  const names = objects.map(firewallRuleNameOf);
  return requireNetwork(ctx).getFirewallRules().filter((rule) => names.includes(rule.name));
}

abstract class GetFirewallFilterCmdlet implements ICmdlet {
  abstract readonly name: string;
  abstract readonly displayName: string;
  abstract readonly description: string;
  readonly aliases = [] as const;
  readonly closedParameterSet = true as const;
  readonly parameters: readonly string[] = ['All', 'AssociatedNetFirewallRule', 'PolicyStore', 'CimSession', ...UNMODELLED];
  protected abstract view(rule: NetFirewallRuleEntry): FilterObject;
  protected keeps(_ctx: CmdletContext, _rule: NetFirewallRuleEntry): boolean { return true; }

  execute(ctx: CmdletContext): PSValue {
    const refused = refusal(ctx, this.displayName);
    if (refused !== null) { ctx.emitError(refused); return null; }
    const associated = objectsGiven(ctx, 'AssociatedNetFirewallRule');
    const rules = associated === null ? requireNetwork(ctx).getFirewallRules() : rulesBehind(ctx, associated);
    return rules.filter((rule) => this.keeps(ctx, rule)).map((rule) => this.view(rule));
  }
}

export class GetNetFirewallAddressFilterCmdlet extends GetFirewallFilterCmdlet {
  readonly name = 'get-netfirewalladdressfilter';
  readonly displayName = 'Get-NetFirewallAddressFilter';
  readonly description = 'Retrieves address filters from the target computer.';
  protected view(rule: NetFirewallRuleEntry): FilterObject { return addressFilterOf(rule); }
}

export class GetNetFirewallPortFilterCmdlet extends GetFirewallFilterCmdlet {
  readonly name = 'get-netfirewallportfilter';
  readonly displayName = 'Get-NetFirewallPortFilter';
  readonly description = 'Retrieves port filters from the target computer.';
  readonly parameters: readonly string[] = ['All', 'AssociatedNetFirewallRule', 'Protocol', 'PolicyStore', 'CimSession', ...UNMODELLED];
  protected view(rule: NetFirewallRuleEntry): FilterObject { return portFilterOf(rule); }

  protected keeps(ctx: CmdletContext, rule: NetFirewallRuleEntry): boolean {
    const wanted = ctx.named['protocol'];
    if (wanted === undefined) return true;
    return (Array.isArray(wanted) ? wanted : [wanted]).some((item) => parseFirewallProtocol(psValueToString(item)) === rule.protocol);
  }
}

abstract class SetFirewallFilterCmdlet implements ICmdlet {
  abstract readonly name: string;
  abstract readonly displayName: string;
  abstract readonly description: string;
  readonly aliases = [] as const;
  readonly closedParameterSet = true as const;
  abstract readonly parameters: readonly string[];
  protected abstract readonly changes: readonly string[];
  protected abstract view(rule: NetFirewallRuleEntry): FilterObject;

  execute(ctx: CmdletContext): PSValue {
    const refused = refusal(ctx, this.displayName);
    if (refused !== null) { ctx.emitError(refused); return null; }
    const objects = objectsGiven(ctx, 'InputObject');
    const net = requireNetwork(ctx);
    const targets = objects === null ? net.getFirewallRules() : rulesBehind(ctx, objects);
    const changed: PSValue[] = [];
    for (const rule of targets) {
      if (ctx.named['whatif'] === true) {
        ctx.emit(`What if: Performing the operation "Modify" on target "${rule.displayName}".`);
        continue;
      }
      const plan = planFirewallRuleChange(ctx, rule, this.changes);
      if (!plan.ok) { ctx.emitError(`${this.displayName} : ${plan.message}`); return null; }
      const { name: _name, builtIn: _builtIn, ...patch } = plan.rule;
      net.updateFirewallRule(rule.name, patch);
      changed.push(this.view({ ...rule, ...patch }));
    }
    return ctx.named['passthru'] === true ? changed : null;
  }
}

export class SetNetFirewallAddressFilterCmdlet extends SetFirewallFilterCmdlet {
  readonly name = 'set-netfirewalladdressfilter';
  readonly displayName = 'Set-NetFirewallAddressFilter';
  readonly description = 'Modifies address filters on the target computer.';
  readonly parameters = ['InputObject', 'LocalAddress', 'RemoteAddress', 'PolicyStore', 'CimSession', 'PassThru', 'WhatIf', 'Confirm', ...UNMODELLED];
  protected readonly changes = ['localaddress', 'remoteaddress'];
  protected view(rule: NetFirewallRuleEntry): FilterObject { return addressFilterOf(rule); }
}

export class SetNetFirewallPortFilterCmdlet extends SetFirewallFilterCmdlet {
  readonly name = 'set-netfirewallportfilter';
  readonly displayName = 'Set-NetFirewallPortFilter';
  readonly description = 'Modifies port filters on the target computer.';
  readonly parameters = ['InputObject', 'Protocol', 'LocalPort', 'RemotePort', 'IcmpType', 'PolicyStore', 'CimSession', 'PassThru', 'WhatIf', 'Confirm', ...UNMODELLED];
  protected readonly changes = ['protocol', 'localport', 'remoteport', 'icmptype'];
  protected view(rule: NetFirewallRuleEntry): FilterObject { return portFilterOf(rule); }
}
