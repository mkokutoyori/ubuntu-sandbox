import type { PSProviders } from '@/powershell/providers/PSProviders';
import { configFilePath, policyValue, userConfigPath, type PolicyScope, type PowerShellPolicySource } from '@/powershell/policySettings';
import { UnauthorizedAccessError } from '@/powershell/runtime/semantics/DotNetIoMessages';

export type ExecutionPolicy =
  | 'AllSigned' | 'Bypass' | 'Default' | 'RemoteSigned'
  | 'Restricted' | 'Undefined' | 'Unrestricted';

export type ExecutionPolicyScope =
  | 'MachinePolicy' | 'UserPolicy' | 'Process' | 'CurrentUser' | 'LocalMachine';

export const EXECUTION_POLICIES: readonly ExecutionPolicy[] = [
  'AllSigned', 'Bypass', 'Default', 'RemoteSigned',
  'Restricted', 'Undefined', 'Unrestricted',
];

export const EXECUTION_POLICY_SCOPES: readonly ExecutionPolicyScope[] = [
  'MachinePolicy', 'UserPolicy', 'Process', 'CurrentUser', 'LocalMachine',
];

export const SETTABLE_SCOPES: readonly ExecutionPolicyScope[] = [
  'Process', 'CurrentUser', 'LocalMachine',
];

export const PROCESS_POLICY_VARIABLE = 'PSExecutionPolicyPreference';

const CONFIG_SETTING = 'Microsoft.PowerShell:ExecutionPolicy';

export const SHIPPED_POWERSHELL_CONFIG = `${JSON.stringify({
  [CONFIG_SETTING]: 'RemoteSigned',
  WindowsPowerShellCompatibilityModuleDenyList: ['PSScheduledJob', 'BestPractices', 'UpdateServices'],
}, null, 2)}\n`;

const GROUP_POLICY_SCOPE: Partial<Record<ExecutionPolicyScope, PolicyScope>> = { MachinePolicy: 'machine', UserPolicy: 'user' };
const CONFIG_FILE_SCOPE: Partial<Record<ExecutionPolicyScope, PolicyScope>> = { LocalMachine: 'machine', CurrentUser: 'user' };

export function matchExecutionPolicy(raw: string): ExecutionPolicy | null {
  const lower = raw.trim().toLowerCase();
  return EXECUTION_POLICIES.find(p => p.toLowerCase() === lower) ?? null;
}

export function matchExecutionPolicyScope(raw: string): ExecutionPolicyScope | null {
  const lower = raw.trim().toLowerCase();
  return EXECUTION_POLICY_SCOPES.find(s => s.toLowerCase() === lower) ?? null;
}

function policySource(providers: PSProviders): PowerShellPolicySource {
  const { filesystem, registry, environment } = providers;
  return {
    registry: { getItemPropertyValues: (path) => registry?.getItemPropertyValues?.(path) ?? null },
    readFile: (path) => filesystem?.exists(path) ? filesystem.readFile(path) : null,
    userConfigPath: userConfigPath(environment?.get('USERPROFILE') ?? 'C:\\Users\\User'),
  };
}

function readConfig(source: PowerShellPolicySource, path: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(source.readFile(path) ?? '{}');
    return parsed !== null && typeof parsed === 'object' ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function groupPolicy(source: PowerShellPolicySource, scope: PolicyScope): unknown {
  const enabled = policyValue(source, 'ScriptExecution', 'EnableScripts', [scope]);
  if (enabled === undefined) return undefined;
  return enabled === false || Number(enabled) === 0 ? 'Restricted' : policyValue(source, 'ScriptExecution', 'ExecutionPolicy', [scope]);
}

function parsedPolicy(raw: unknown): ExecutionPolicy {
  if (raw === undefined || raw === null || raw === '') return 'Undefined';
  const policy = matchExecutionPolicy(String(raw));
  return policy === null || policy === 'Default' || policy === 'Undefined' ? 'Restricted' : policy;
}

export interface ProcessPolicyPort {
  read(): string | null;
  write(value: string | null): void;
}

export function storedPolicy(
  providers: PSProviders, scope: ExecutionPolicyScope, process: ProcessPolicyPort,
): ExecutionPolicy {
  if (scope === 'Process') return parsedPolicy(process.read());
  const source = policySource(providers);
  const group = GROUP_POLICY_SCOPE[scope];
  if (group !== undefined) return parsedPolicy(groupPolicy(source, group));
  return parsedPolicy(readConfig(source, configFilePath(source, CONFIG_FILE_SCOPE[scope]!))[CONFIG_SETTING]);
}

export interface EffectivePolicy {
  policy: ExecutionPolicy;
  scope: ExecutionPolicyScope | null;
}

export function effectiveExecutionPolicy(
  providers: PSProviders, process: ProcessPolicyPort,
): EffectivePolicy {
  if (!providers.registry) return { policy: 'Unrestricted', scope: null };
  for (const scope of EXECUTION_POLICY_SCOPES) {
    const policy = storedPolicy(providers, scope, process);
    if (policy !== 'Undefined') return { policy, scope };
  }
  return { policy: 'Restricted', scope: null };
}

const GROUP_POLICY_ONLY = 'Cannot set execution policy. Execution policies at the MachinePolicy or UserPolicy scopes must be set through Group Policy.';
const ELEVATION_ADVICE = 'To change the execution policy for the default (LocalMachine) scope, start PowerShell with the "Run as administrator" option. '
  + 'To change the execution policy for the current user, run "Set-ExecutionPolicy -Scope CurrentUser".';

const overridden = (effective: ExecutionPolicy): string =>
  'PowerShell updated your execution policy successfully, but the setting is overridden by a policy defined at a more specific scope.  '
  + `Due to the override, your shell will retain its current effective execution policy of ${effective}. `
  + 'Type "Get-ExecutionPolicy -List" to view your execution policy settings. For more information please see "Get-Help Set-ExecutionPolicy".';

function writeConfigPolicy(providers: PSProviders, scope: PolicyScope, policy: ExecutionPolicy): void {
  const { filesystem } = providers;
  if (filesystem === null) return;
  const source = policySource(providers);
  const path = configFilePath(source, scope);
  const config = readConfig(source, path);
  if (policy === 'Undefined') {
    if (!filesystem.exists(path)) return;
    delete config[CONFIG_SETTING];
  } else {
    config[CONFIG_SETTING] = policy;
  }
  const directory = path.slice(0, path.lastIndexOf('\\'));
  if (!filesystem.exists(directory)) filesystem.createDir(directory);
  filesystem.writeFile(path, JSON.stringify(config));
}

export function writeExecutionPolicy(
  providers: PSProviders, scope: ExecutionPolicyScope,
  requested: ExecutionPolicy, process: ProcessPolicyPort,
): string | null {
  if (!SETTABLE_SCOPES.includes(scope)) return GROUP_POLICY_ONLY;
  const policy = requested === 'Default' ? 'Restricted' : requested;
  if (scope === 'Process') {
    process.write(policy === 'Undefined' ? null : policy);
  } else {
    try {
      writeConfigPolicy(providers, CONFIG_FILE_SCOPE[scope]!, policy);
    } catch (error) {
      if (error instanceof UnauthorizedAccessError) return `${error.message}\n${ELEVATION_ADVICE}`;
      throw error;
    }
  }
  if (policy === 'Undefined') return null;
  const effective = effectiveExecutionPolicy(providers, process).policy;
  return effective === policy ? null : overridden(effective);
}

const FWLINK = 'https://go.microsoft.com/fwlink/?LinkID=135170';

export function scriptRefusal(policy: ExecutionPolicy, path: string): string | null {
  if (policy === 'Restricted') {
    return `File ${path} cannot be loaded because running scripts is disabled on this system. `
      + `For more information, see about_Execution_Policies at ${FWLINK}.`;
  }
  if (policy === 'AllSigned') {
    return `File ${path} cannot be loaded. The file ${path} is not digitally signed. `
      + `You cannot run this script on the current system. `
      + `For more information about running scripts and setting execution policy, `
      + `see about_Execution_Policies at ${FWLINK}.`;
  }
  return null;
}
