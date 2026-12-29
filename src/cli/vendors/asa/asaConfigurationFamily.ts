import type { CommandSpec } from '../../CommandTable';
import type { EnumValue } from '../../ArgumentTypes';
import { ASA_ENABLED_MODES } from './asaModes';

export interface AsaConfigurationHost {
  showConfiguration(which: 'running' | 'startup', section: readonly string[]): string;
  writeMemory(): string;
  writeErase(): string;
  clearConfigure(section: readonly string[]): string;
}

const words = (text: string | undefined): readonly string[] => (text ?? '').trim().split(/\s+/).filter(Boolean);

export const ASA_CONFIGURATION_SECTIONS: readonly EnumValue[] = Object.freeze([
  { keyword: 'aaa', description: 'Show aaa configuration information' },
  { keyword: 'access-group', description: 'Show access group information' },
  { keyword: 'access-list', description: 'Show access control elements' },
  { keyword: 'dns', description: 'Show DNS configuration' },
  { keyword: 'hostname', description: 'Show system hostname' },
  { keyword: 'interface', description: 'Show interface configuration' },
  { keyword: 'logging', description: 'Show logging configuration' },
  { keyword: 'nat', description: 'Show NAT configuration' },
  { keyword: 'object', description: 'Show objects' },
  { keyword: 'object-group', description: 'Show object groups' },
  { keyword: 'route', description: 'Show static routes' },
  { keyword: 'same-security-traffic', description: 'Show same-security-traffic configuration' },
  { keyword: 'ssh', description: 'Show ssh configuration' },
  { keyword: 'telnet', description: 'Show telnet configuration' },
  { keyword: 'time-range', description: 'Show time range entries' },
  { keyword: 'username', description: 'Show user information' },
]);

const CLEARABLE: readonly EnumValue[] = Object.freeze([
  { keyword: 'access-group', description: 'Clear access group configuration' },
  { keyword: 'access-list', description: 'Clear access control elements' },
  { keyword: 'all', description: 'Clear all configuration' },
  { keyword: 'nat', description: 'Clear NAT configuration' },
  { keyword: 'object', description: 'Clear objects' },
  { keyword: 'object-group', description: 'Clear object groups' },
  { keyword: 'route', description: 'Clear static routes' },
  { keyword: 'time-range', description: 'Clear time range entries' },
]);

export function asaConfigurationFamily(host: () => AsaConfigurationHost): CommandSpec[] {
  const section = { name: 'section', type: 'REST', optional: true, description: 'Configuration section', alternatives: ASA_CONFIGURATION_SECTIONS, formsAreExhaustive: true, leadingOnly: true } as const;
  return [
    {
      id: 'show-running-config', path: ['show', 'running-config', section], description: 'Current operating configuration',
      modes: ASA_ENABLED_MODES, minPrivilege: 15, run: (_session, args) => host().showConfiguration('running', words(args.section)),
    },
    {
      id: 'show-startup-config', path: ['show', 'startup-config'], description: 'Contents of startup configuration',
      modes: ASA_ENABLED_MODES, minPrivilege: 15, run: () => host().showConfiguration('startup', []),
    },
    {
      id: 'write-memory', path: ['write', 'memory'], description: 'Save active configuration to the flash',
      modes: ASA_ENABLED_MODES, minPrivilege: 15, run: () => host().writeMemory(),
    },
    {
      id: 'write-terminal', path: ['write', 'terminal'], description: 'Display the current active configuration',
      modes: ASA_ENABLED_MODES, minPrivilege: 15, run: () => host().showConfiguration('running', []),
    },
    {
      id: 'write-erase', path: ['write', 'erase'], description: 'Clear flash memory configuration',
      modes: ASA_ENABLED_MODES, minPrivilege: 15, run: () => host().writeErase(),
    },
    {
      id: 'copy-running-startup', path: ['copy', 'running-config', 'startup-config'], description: 'Save the running configuration',
      modes: ASA_ENABLED_MODES, minPrivilege: 15, run: () => host().writeMemory(),
    },
    {
      id: 'clear-configure', path: ['clear', 'configure', { name: 'section', type: 'REST', description: 'Configuration to clear', alternatives: CLEARABLE, formsAreExhaustive: true, leadingOnly: true }],
      description: 'Clear the configuration of a command', modes: ['config'], minPrivilege: 15,
      run: (_session, args) => host().clearConfigure(words(args.section)),
    },
  ] as unknown as CommandSpec[];
}
