import type { CiscoSecurityConfig } from '@/network/devices/router/security/CiscoSecurityConfig';
import type { ServicePolicyPolicer } from './ServicePolicyPolicer';

type PolicyStore = Pick<CiscoSecurityConfig, 'policyMaps' | 'classMaps'>;

export function servicePolicyInputLines(store: PolicyStore, policer: ServicePolicyPolicer, attachment: string, policyName: string): string[] {
  const lines = [`  Service-policy input: ${policyName}`];
  for (const policyClass of store.policyMaps.get(policyName)?.classes ?? []) {
    const map = policyClass.kind === 'class-default' ? undefined : store.classMaps.get(policyClass.className);
    lines.push('', `    Class-map: ${policyClass.className} (${map?.matchAll ? 'match-all' : 'match-any'})`);
    const counters = policer.counters(attachment, policyName, policyClass.className);
    const police = policyClass.actions.find((action) => action.kind === 'police');
    if (police === undefined) continue;
    lines.push(`      police ${police.args.join(' ')}`,
      `        conformed ${counters?.conformedPackets ?? 0} packets, ${counters?.conformedBytes ?? 0} bytes`,
      `        exceeded ${counters?.exceededPackets ?? 0} packets, ${counters?.exceededBytes ?? 0} bytes`);
  }
  return lines;
}
