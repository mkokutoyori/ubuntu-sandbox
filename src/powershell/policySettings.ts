import { readRegistryValue, type RegistryValueReader } from '@/network/devices/windows/registryValue';
import { POWERSHELL_HOME } from '@/powershell/runtime/PSEnvironment';

export interface PowerShellPolicySource {
  readonly registry: RegistryValueReader;
  readFile(path: string): string | null;
  readonly userConfigPath: string;
}

const CONFIG_FILE = 'powershell.config.json';

export const SYSTEM_CONFIG_PATH = `${POWERSHELL_HOME}\\${CONFIG_FILE}`;

export function userConfigPath(userProfile: string): string {
  return `${userProfile}\\Documents\\PowerShell\\${CONFIG_FILE}`;
}

export function configFilePath(source: PowerShellPolicySource, scope: PolicyScope): string {
  return scope === 'machine' ? SYSTEM_CONFIG_PATH : source.userConfigPath;
}

type PolicySection = 'ScriptBlockLogging' | 'Transcription' | 'ModuleLogging' | 'ScriptExecution';

export type PolicyScope = 'machine' | 'user';

const BOTH_SCOPES: readonly PolicyScope[] = ['machine', 'user'];
const POLICY_HIVE: Record<PolicyScope, string> = { machine: 'HKLM', user: 'HKCU' };

const SECTION_SETTINGS: Record<PolicySection, readonly string[]> = {
  ScriptBlockLogging: ['EnableScriptBlockLogging', 'EnableScriptBlockInvocationLogging'],
  Transcription: ['EnableTranscripting', 'EnableInvocationHeader', 'OutputDirectory'],
  ModuleLogging: ['EnableModuleLogging', 'ModuleNames'],
  ScriptExecution: ['EnableScripts', 'ExecutionPolicy'],
};

const CORE_POLICY_ROOT = 'SOFTWARE\\Policies\\Microsoft\\PowerShellCore';
const WINDOWS_POWERSHELL_POLICY_ROOT = 'SOFTWARE\\Policies\\Microsoft\\Windows\\PowerShell';

function policyKey(root: string, section: PolicySection): string {
  return section === 'ScriptExecution' ? root : `${root}\\${section}`;
}

const FALLBACK_VALUE = 'UseWindowsPowerShellPolicySetting';

function hasAnySetting(values: Record<string, unknown>, section: PolicySection): boolean {
  const present = new Set(Object.keys(values).map((name) => name.toLowerCase()));
  return SECTION_SETTINGS[section].some((name) => present.has(name.toLowerCase()));
}

interface RegistryPolicy {
  readonly path: string;
  readonly values: Record<string, unknown>;
}

export function registryPolicyAt(source: PowerShellPolicySource, section: PolicySection, scopes = BOTH_SCOPES): RegistryPolicy | null {
  for (const hive of scopes.map((scope) => POLICY_HIVE[scope])) {
    const corePath = `${hive}\\${policyKey(CORE_POLICY_ROOT, section)}`;
    const core = source.registry.getItemPropertyValues(corePath);
    if (core === null || core === undefined) continue;
    const useWindowsPolicy = Number(readRegistryValue(source.registry, corePath, FALLBACK_VALUE)) === 1;
    const path = useWindowsPolicy ? `${hive}\\${policyKey(WINDOWS_POWERSHELL_POLICY_ROOT, section)}` : corePath;
    const values = useWindowsPolicy ? source.registry.getItemPropertyValues(path) : core;
    if (values !== null && values !== undefined && hasAnySetting(values, section)) return { path, values };
  }
  return null;
}

function configFilePolicy(source: PowerShellPolicySource, section: PolicySection, scopes: readonly PolicyScope[]): Record<string, unknown> | null {
  for (const path of scopes.map((scope) => configFilePath(source, scope))) {
    const text = source.readFile(path);
    if (text === null) continue;
    try {
      const policies = (JSON.parse(text) as { PowerShellPolicies?: Record<string, unknown> }).PowerShellPolicies;
      const entry = policies === undefined ? undefined : Object.entries(policies).find(([name]) => name.toLowerCase() === section.toLowerCase())?.[1];
      if (entry !== null && typeof entry === 'object' && hasAnySetting(entry as Record<string, unknown>, section)) return entry as Record<string, unknown>;
    } catch {
      continue;
    }
  }
  return null;
}

export function policyValue(source: PowerShellPolicySource, section: PolicySection, name: string, scopes = BOTH_SCOPES): unknown {
  const policy = registryPolicyAt(source, section, scopes)?.values ?? configFilePolicy(source, section, scopes);
  if (policy === null) return undefined;
  const wanted = name.toLowerCase();
  for (const [key, value] of Object.entries(policy)) {
    if (key.toLowerCase() === wanted) return value;
  }
  return undefined;
}
