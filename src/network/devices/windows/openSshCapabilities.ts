import type { NetFirewallRuleEntry } from './netFirewallRule';
import { firewallRuleKey } from './netFirewallRule';
import { OPENSSH_SERVER_FIREWALL_RULE } from './builtInFirewallRules';
import { WINDOWS_PROGRAMS } from './WinPrograms';
import type { WindowsFileSystem } from './WindowsFileSystem';
import type { WindowsServiceManager } from './WindowsServiceManager';

export const OPENSSH_REGISTRY_KEY = 'HKLM:\\SOFTWARE\\OpenSSH';
export const OPENSSH_PROGRAM_DIRECTORY = 'C:\\Windows\\System32\\OpenSSH';

export const OPENSSH_SERVER_CAPABILITY = 'OpenSSH.Server~~~~0.0.1.0';

export interface OpenSshCapability {
  readonly name: string;
  readonly displayName: string;
  readonly description: string;
  readonly programs: readonly string[];
  readonly service: string;
  readonly firewallRule: NetFirewallRuleEntry | null;
}

export const OPENSSH_CAPABILITIES: readonly OpenSshCapability[] = [
  {
    name: 'OpenSSH.Client~~~~0.0.1.0', displayName: 'OpenSSH Client',
    description: 'The OpenSSH client Feature on Demand enables the use of OpenSSH on a Windows PC.',
    programs: ['scp.exe', 'sftp.exe', 'ssh-add.exe', 'ssh-agent.exe', 'ssh-keygen.exe', 'ssh-keyscan.exe', 'ssh.exe', 'ssh-keysign.exe', 'ssh-pkcs11-helper.exe'],
    service: 'ssh-agent', firewallRule: null,
  },
  {
    name: OPENSSH_SERVER_CAPABILITY, displayName: 'OpenSSH Server',
    description: 'The OpenSSH server Feature on Demand enable the use of OpenSSH on a Windows PC.',
    programs: ['sshd.exe', 'sftp-server.exe', 'ssh-shellhost.exe'],
    service: 'sshd', firewallRule: OPENSSH_SERVER_FIREWALL_RULE,
  },
];

export interface OpenSshHost {
  readonly files: WindowsFileSystem;
  readonly services: WindowsServiceManager;
  readonly firewallRules: Map<string, NetFirewallRuleEntry>;
}

export function openSshCapabilityNamed(name: string): OpenSshCapability | undefined {
  return OPENSSH_CAPABILITIES.find((capability) => capability.name.toLowerCase() === name.toLowerCase());
}

export function openSshInstalled(host: OpenSshHost, capability: OpenSshCapability): boolean {
  return host.services.getService(capability.service) !== undefined;
}

export function installOpenSsh(host: OpenSshHost, capability: OpenSshCapability): void {
  if (openSshInstalled(host, capability)) return;
  for (const program of WINDOWS_PROGRAMS) {
    if (program.directory === OPENSSH_PROGRAM_DIRECTORY && capability.programs.includes(program.file)) host.files.installProgram(program);
  }
  host.services.reinstateService(capability.service);
  const rule = capability.firewallRule;
  if (rule !== null && !host.firewallRules.has(firewallRuleKey(rule.name))) host.firewallRules.set(firewallRuleKey(rule.name), { ...rule });
}

export function removeOpenSsh(host: OpenSshHost, capability: OpenSshCapability): void {
  if (!openSshInstalled(host, capability)) return;
  host.services.withdrawService(capability.service);
  for (const file of capability.programs) host.files.deleteFile(`${OPENSSH_PROGRAM_DIRECTORY}\\${file}`);
  if (capability.firewallRule !== null) host.firewallRules.delete(firewallRuleKey(capability.firewallRule.name));
}
