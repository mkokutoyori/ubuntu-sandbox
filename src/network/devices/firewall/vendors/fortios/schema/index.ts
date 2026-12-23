import { pathKey, type FortiTableSpec } from './types';
import {
  FIREWALL_ADDRESS, FIREWALL_ADDRESS6, FIREWALL_ADDRGRP, FIREWALL_ADDRGRP6,
  FIREWALL_SCHEDULE_RECURRING,
  FIREWALL_SCHEDULE_ONETIME, FIREWALL_SCHEDULE_GROUP,
  FIREWALL_SERVICE_CATEGORY, FIREWALL_SERVICE_CUSTOM, FIREWALL_SERVICE_GROUP,
} from './firewallObjects';
import { FIREWALL_POLICY } from './firewallPolicy';
import { ACCESS_PROXY, ACCESS_PROXY_VIRTUAL_HOST } from './firewallAccessProxy';
import { FIREWALL_SHAPING_POLICY } from './firewallShaping';
import {
  FIREWALL_LOCAL_IN_POLICY, FIREWALL_LOCAL_IN_POLICY6,
} from './firewallLocalIn';
import { FIREWALL_DOS_POLICY, FIREWALL_DOS_POLICY6 } from './firewallDos';
import {
  FIREWALL_CENTRAL_SNAT_MAP, FIREWALL_IPPOOL, FIREWALL_VIP, FIREWALL_VIPGRP, LDB_MONITOR,
} from './firewallNat';
import { SYSTEM_SPECS } from './system';
import { AUTOMATION_SPECS } from './automation';
import { SYSTEM_MISC_SPECS } from './systemMisc';
import { IPMACBINDING_SPECS } from './ipMacBinding';
import { FIREWALL_MISC_SPECS } from './firewallMisc';
import { FIREWALL_INTERNET_SERVICE_CUSTOM } from './internetServiceCustom';
import { FIREWALL_SNIFFER } from './sniffer';
import { FIREWALL_MULTICAST_ADDRESS, FIREWALL_MULTICAST_POLICY } from './multicastPolicy';
import { FIREWALL_INTERFACE_POLICY } from './interfacePolicy';
import { ABSENT_SETTING_SPECS } from './absentSettings';
import { ABSENT_TABLE_SPECS } from './absentTables';
import { ABSENT_GENERATED_SPECS } from './absentGenerated';
import { ABSENT_PROFILE_SPECS } from './absentProfiles';
import { ABSENT_FABRIC_SPECS } from './absentFabric';
import { ABSENT_NESTED_SPECS } from './absentNested';
import { ABSENT_MORE_SPECS } from './absentMore';
import { ABSENT_SWITCH_SPECS } from './absentSwitch';
import { ATTACHED_CHILDREN } from './absentChildren';
import { ATTACHED_CHILDREN_GENERATED } from './absentChildren2';
import { CAPTURED_CHILDREN } from './capturedChildren';
import { ABSENT_BRANCH_SPECS } from './absentBranches';
import { ABSENT_BRANCH2_SPECS } from './absentBranches2';
import { ABSENT_MGMT_SPECS } from './absentMgmt';
import { FIREWALL_IP_TRANSLATION, FIREWALL_IPPOOL6, FIREWALL_VIP6 } from './natAddressing';
import { FIREWALL_WILDCARD_FQDN_CUSTOM, FIREWALL_WILDCARD_FQDN_GROUP } from './wildcardFqdn';
import { ROUTER_SPECS } from './router';
import { LOG_SPECS } from './log';
import { VDOM_SPECS } from './vdom';
import { UTM_SPECS } from './utm';
import { USER_SPECS } from './user';
import { ADMIN_SPECS } from './admin';
import { VPN_SPECS } from './vpn';
import { SDWAN_SPECS } from './sdwan';
import { HA_SPECS } from './ha';
import { NAT64_SPECS } from './nat64';
import { WEB_PROXY_SPECS } from './webProxy';
import { ROUTER_DYNAMIC_SPECS } from './routerDynamic';
import { SNMP_SPECS } from './snmp';
import { applyVisibility } from './visibility';
import { applyTableVerbs } from './tableVerbs';

const UNGATED_SCHEMA: readonly FortiTableSpec[] = [
  ...VDOM_SPECS,
  ...SYSTEM_SPECS,
  ...AUTOMATION_SPECS,
  ...SYSTEM_MISC_SPECS,
  ...IPMACBINDING_SPECS,
  ...FIREWALL_MISC_SPECS,
  FIREWALL_INTERNET_SERVICE_CUSTOM,
  FIREWALL_SNIFFER,
  FIREWALL_MULTICAST_ADDRESS,
  FIREWALL_MULTICAST_POLICY,
  FIREWALL_INTERFACE_POLICY,
  ...ABSENT_SETTING_SPECS,
  ...ABSENT_TABLE_SPECS,
  ...ABSENT_GENERATED_SPECS,
  ...ABSENT_PROFILE_SPECS,
  ...ABSENT_FABRIC_SPECS,
  ...ABSENT_NESTED_SPECS,
  ...ABSENT_MORE_SPECS,
  ...ABSENT_SWITCH_SPECS,
  ...ABSENT_BRANCH_SPECS,
  ...ABSENT_BRANCH2_SPECS,
  ...ABSENT_MGMT_SPECS,
  FIREWALL_IP_TRANSLATION,
  FIREWALL_IPPOOL6,
  FIREWALL_VIP6,
  FIREWALL_WILDCARD_FQDN_CUSTOM,
  FIREWALL_WILDCARD_FQDN_GROUP,
  ...SNMP_SPECS,
  ...SDWAN_SPECS,
  ...HA_SPECS,
  ...NAT64_SPECS,
  ...WEB_PROXY_SPECS,
  ...ROUTER_DYNAMIC_SPECS,
  FIREWALL_ADDRESS,
  FIREWALL_ADDRESS6,
  FIREWALL_ADDRGRP,
  FIREWALL_ADDRGRP6,
  FIREWALL_SERVICE_CATEGORY,
  FIREWALL_SERVICE_CUSTOM,
  FIREWALL_SERVICE_GROUP,
  FIREWALL_SCHEDULE_RECURRING,
  FIREWALL_SCHEDULE_ONETIME,
  FIREWALL_SCHEDULE_GROUP,
  FIREWALL_IPPOOL,
  LDB_MONITOR,
  FIREWALL_VIP,
  FIREWALL_VIPGRP,
  ACCESS_PROXY_VIRTUAL_HOST,
  ACCESS_PROXY,
  ...UTM_SPECS,
  ...USER_SPECS,
  ...ADMIN_SPECS,
  ...VPN_SPECS,
  ...ROUTER_SPECS,
  FIREWALL_POLICY,
  FIREWALL_SHAPING_POLICY,
  FIREWALL_LOCAL_IN_POLICY,
  FIREWALL_LOCAL_IN_POLICY6,
  FIREWALL_DOS_POLICY,
  FIREWALL_DOS_POLICY6,
  FIREWALL_CENTRAL_SNAT_MAP,
  ...LOG_SPECS,
];

function attachChildren(specs: readonly FortiTableSpec[]): FortiTableSpec[] {
  return specs.map(spec => {
    const extra = [...(ATTACHED_CHILDREN[pathKey(spec.path)] ?? []), ...(ATTACHED_CHILDREN_GENERATED[pathKey(spec.path)] ?? []), ...(CAPTURED_CHILDREN[pathKey(spec.path)] ?? [])];
    return extra.length === 0 ? spec : { ...spec, children: [...(spec.children ?? []), ...extra] };
  });
}

export const FORTIOS_SCHEMA: readonly FortiTableSpec[] = Object.freeze(applyTableVerbs(applyVisibility(attachChildren(UNGATED_SCHEMA))));

export function schemaIndex(
  specs: readonly FortiTableSpec[] = FORTIOS_SCHEMA,
): ReadonlyMap<string, FortiTableSpec> {
  const map = new Map<string, FortiTableSpec>();
  for (const spec of specs) map.set(pathKey(spec.path), spec);
  return map;
}

export {
  FIREWALL_ADDRESS, FIREWALL_ADDRGRP, FIREWALL_POLICY,
  FIREWALL_SCHEDULE_RECURRING, FIREWALL_SCHEDULE_ONETIME, FIREWALL_SCHEDULE_GROUP,
  FIREWALL_SERVICE_CATEGORY, FIREWALL_SERVICE_CUSTOM, FIREWALL_SERVICE_GROUP,
  FIREWALL_CENTRAL_SNAT_MAP, FIREWALL_IPPOOL, FIREWALL_VIP,
};
export * from './types';
