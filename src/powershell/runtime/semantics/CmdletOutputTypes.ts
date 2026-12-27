import { moduleOfCommand } from '@/network/devices/windows/PowerShellModuleExports';
import { declaredAs } from '../PSExpansion';
import type { PSValue } from '../PSEnvironment';
import { describeObjectType } from './ObjectType';

const CIM_INSTANCE = 'Microsoft.Management.Infrastructure.CimInstance';
const UNTYPED = 'System.Management.Automation.PSCustomObject';

const CIM_MODULES: ReadonlySet<string> = new Set([
  'NetAdapter', 'NetSecurity', 'NetTCPIP', 'NetConnection', 'SmbShare', 'Storage', 'DnsClient', 'ScheduledTasks', 'DhcpServer',
  'DnsServer', 'PrintManagement', 'VpnClient', 'CimCmdlets',
]);

const NOT_CIM: ReadonlySet<string> = new Set(['resolve-dnsname', 'test-netconnection', 'get-netipconfiguration', 'invoke-cimmethod']);

const DIRECTORY_NOUNS: Readonly<Record<string, string>> = {
  aduser: 'ADUser', adgroup: 'ADGroup', adcomputer: 'ADComputer', adorganizationalunit: 'ADOrganizationalUnit', addomain: 'ADDomain',
  adforest: 'ADForest', addomaincontroller: 'ADDomainController', adobject: 'ADObject', adgroupmember: 'ADPrincipal', adaccount: 'ADAccount',
};

function outputTypeOf(cmdlet: string): string | null {
  const name = cmdlet.toLowerCase();
  const module = moduleOfCommand(name);
  if (module === 'ActiveDirectory') {
    const type = DIRECTORY_NOUNS[name.slice(name.indexOf('-') + 1)];
    return type === undefined ? null : `Microsoft.ActiveDirectory.Management.${type}`;
  }
  return module !== null && CIM_MODULES.has(module) && !NOT_CIM.has(name) ? CIM_INSTANCE : null;
}

function declareOne(value: PSValue, typeName: string): void {
  if (value === null || typeof value !== 'object' || !Object.isExtensible(value)) return;
  if (describeObjectType(value)?.fullName === UNTYPED) declaredAs(value as Record<string, PSValue>, typeName);
}

export function declareOutputType(cmdlet: string, output: PSValue): void {
  const typeName = outputTypeOf(cmdlet);
  if (typeName === null) return;
  for (const value of Array.isArray(output) ? output : [output]) declareOne(value, typeName);
}
