import { moduleOfCommand } from '@/network/devices/windows/PowerShellModuleExports';
import { declaredAs } from '../PSExpansion';
import type { PSValue } from '../PSEnvironment';
import { describeObjectType } from './ObjectType';

const CIM_INSTANCE = 'Microsoft.Management.Infrastructure.CimInstance';
const UNTYPED = 'System.Management.Automation.PSCustomObject';

const CIM_MODULES: ReadonlySet<string> = new Set([
  'NetAdapter', 'NetSecurity', 'NetTCPIP', 'NetConnection', 'SmbShare', 'Storage', 'DnsClient', 'ScheduledTasks', 'DhcpServer',
  'DnsServer', 'PrintManagement', 'VpnClient', 'CimCmdlets', 'ConfigDefender',
]);

const NOT_CIM: ReadonlySet<string> = new Set(['resolve-dnsname', 'test-netconnection', 'get-netipconfiguration', 'invoke-cimmethod']);

const DIRECTORY_NOUNS: Readonly<Record<string, string>> = {
  aduser: 'ADUser', adgroup: 'ADGroup', adcomputer: 'ADComputer', adorganizationalunit: 'ADOrganizationalUnit', addomain: 'ADDomain',
  adforest: 'ADForest', addomaincontroller: 'ADDomainController', adobject: 'ADObject', adgroupmember: 'ADPrincipal', adaccount: 'ADAccount',
};

const AUTOMATION = 'System.Management.Automation';
const COMMANDS = 'Microsoft.PowerShell.Commands';

const COMMAND_KINDS: Readonly<Record<string, string>> = {
  alias: 'AliasInfo', function: 'FunctionInfo', cmdlet: 'CmdletInfo', application: 'ApplicationInfo', externalscript: 'ExternalScriptInfo',
};

type OutputType = (record: Record<string, PSValue>) => string | null;

const commandInfoType: OutputType = (record) => `${AUTOMATION}.${COMMAND_KINDS[String(record['CommandType'] ?? '').toLowerCase()] ?? 'CommandInfo'}`;

const always = (typeName: string): OutputType => () => typeName;
const environmentEntry: OutputType = (record) => ('Key' in record && 'Value' in record ? 'System.Collections.DictionaryEntry' : null);

const OUTPUT_TYPES: Readonly<Record<string, OutputType>> = {
  'get-command': commandInfoType,
  'get-alias': always(`${AUTOMATION}.AliasInfo`),
  'get-variable': always(`${AUTOMATION}.PSVariable`),
  'get-psdrive': always(`${AUTOMATION}.PSDriveInfo`),
  'new-psdrive': always(`${AUTOMATION}.PSDriveInfo`),
  'get-psprovider': always(`${AUTOMATION}.ProviderInfo`),
  'get-location': always(`${AUTOMATION}.PathInfo`),
  'resolve-path': always(`${AUTOMATION}.PathInfo`),
  'get-host': always(`${AUTOMATION}.Internal.Host.InternalHost`),
  'new-pssessionoption': always(`${AUTOMATION}.Remoting.PSSessionOption`),
  'get-history': always(`${COMMANDS}.HistoryInfo`),
  'get-computerinfo': always(`${COMMANDS}.ComputerInfo`),
  'get-filehash': always(`${COMMANDS}.FileHashInfo`),
  'get-localgroupmember': always(`${COMMANDS}.LocalPrincipal`),
  'measure-object': (record) => `${COMMANDS}.${'Lines' in record ? 'Text' : 'Generic'}MeasureInfo`,
  'test-connection': (record) => `${COMMANDS}.TestConnectionCommand+${'Hop' in record ? 'TraceStatus' : 'PingStatus'}`,
  'get-timezone': always('System.TimeZoneInfo'),
  'get-culture': always('System.Globalization.CultureInfo'),
  'get-winevent': (record) => ('LogMode' in record ? 'System.Diagnostics.Eventing.Reader.EventLogConfiguration' : null),
  'get-item': environmentEntry,
  'get-childitem': environmentEntry,
  'get-windowsfeature': always('Microsoft.Windows.ServerManager.Commands.Feature'),
  'resolve-dnsname': always('Microsoft.DnsClient.Commands.DnsRecord'),
};

function outputTypeOf(cmdlet: string): OutputType | null {
  const name = cmdlet.toLowerCase();
  const own = OUTPUT_TYPES[name];
  if (own !== undefined) return own;
  const module = moduleOfCommand(name);
  if (module === 'ActiveDirectory') {
    const type = DIRECTORY_NOUNS[name.slice(name.indexOf('-') + 1)];
    return type === undefined ? null : always(`Microsoft.ActiveDirectory.Management.${type}`);
  }
  return module !== null && CIM_MODULES.has(module) && !NOT_CIM.has(name) ? always(CIM_INSTANCE) : null;
}

function declareOne(value: PSValue, typeOf: OutputType): void {
  if (value === null || typeof value !== 'object' || !Object.isExtensible(value)) return;
  if (describeObjectType(value)?.fullName !== UNTYPED) return;
  const record = value as Record<string, PSValue>;
  const typeName = typeOf(record);
  if (typeName !== null) declaredAs(record, typeName);
}

export function declareOutputType(cmdlet: string, output: PSValue): void {
  const typeOf = outputTypeOf(cmdlet);
  if (typeOf === null) return;
  for (const value of Array.isArray(output) ? output : [output]) declareOne(value, typeOf);
}
