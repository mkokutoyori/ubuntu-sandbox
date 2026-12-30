import type { ModeHierarchy } from '../../../network/devices/shells/CLIStateMachine';
import type { PromptMap } from '../../../network/devices/shells/PromptBuilder';

export const ASA_MODES: ModeHierarchy = Object.freeze({
  exec: { parent: null },
  privileged: { parent: 'exec' },
  config: { parent: 'privileged' },
  'config-if': { parent: 'config', clearOnExit: ['selectedInterface'] },
  'config-subif': { parent: 'config', clearOnExit: ['selectedInterface'] },
  'config-object': { parent: 'config', clearOnExit: ['selectedObject'] },
  'config-group': { parent: 'config', clearOnExit: ['selectedGroup'] },
  'config-dns-server-group': { parent: 'config', clearOnExit: ['selectedDnsServerGroup'] },
  'config-service-object': { parent: 'config', clearOnExit: ['selectedObject'] },
  'config-service-group': { parent: 'config', clearOnExit: ['selectedGroup'] },
  'config-protocol-group': { parent: 'config', clearOnExit: ['selectedGroup'] },
  'config-icmp-group': { parent: 'config', clearOnExit: ['selectedGroup'] },
  'config-time-range': { parent: 'config', clearOnExit: ['selectedTimeRange'] },
  'config-router-ospf': { parent: 'config' },
  'config-router-eigrp': { parent: 'config' },
  'config-router-rip': { parent: 'config' },
  'config-router-bgp': { parent: 'config' },
  'config-router-bgp-af': { parent: 'config-router-bgp' },
  'config-cmap': { parent: 'config' },
  'config-pmap': { parent: 'config' },
  'config-pmap-c': { parent: 'config-pmap' },
  'config-pmap-p': { parent: 'config-pmap' },
  'config-ikev1-policy': { parent: 'config' },
  'config-ikev2-policy': { parent: 'config' },
  'config-ipsec-proposal': { parent: 'config' },
  'config-ipsec-profile': { parent: 'config' },
  'config-tunnel-general': { parent: 'config' },
  'config-tunnel-ipsec': { parent: 'config' },
  'config-group-policy': { parent: 'config' },
});

export const ASA_PROMPTS: PromptMap = Object.freeze({
  exec: '{host}>',
  privileged: '{host}#',
  config: '{host}(config)#',
  'config-if': '{host}(config-if)#',
  'config-subif': '{host}(config-subif)#',
  'config-object': '{host}(config-network-object)#',
  'config-group': '{host}(config-network-object-group)#',
  'config-dns-server-group': '{host}(config-dns-server-group)#',
  'config-service-object': '{host}(config-service-object)#',
  'config-service-group': '{host}(config-service-object-group)#',
  'config-protocol-group': '{host}(config-protocol-object-group)#',
  'config-icmp-group': '{host}(config-icmp-object-group)#',
  'config-time-range': '{host}(config-time-range)#',
  'config-router-ospf': '{host}(config-router)#',
  'config-router-eigrp': '{host}(config-router)#',
  'config-router-rip': '{host}(config-router)#',
  'config-router-bgp': '{host}(config-router)#',
  'config-router-bgp-af': '{host}(config-router-af)#',
  'config-cmap': '{host}(config-cmap)#',
  'config-pmap': '{host}(config-pmap)#',
  'config-pmap-c': '{host}(config-pmap-c)#',
  'config-pmap-p': '{host}(config-pmap-p)#',
  'config-ikev1-policy': '{host}(config-ikev1-policy)#',
  'config-ikev2-policy': '{host}(config-ikev2-policy)#',
  'config-ipsec-proposal': '{host}(config-ipsec-proposal)#',
  'config-ipsec-profile': '{host}(config-ipsec-profile)#',
  'config-tunnel-general': '{host}(config-tunnel-general)#',
  'config-tunnel-ipsec': '{host}(config-tunnel-ipsec)#',
  'config-group-policy': '{host}(config-group-policy)#',
});

export const ASA_TOP_LEVEL = 'exec';
export const ASA_EXEC_LEVEL = 'privileged';

export const ASA_ENABLED_MODES: readonly string[] = Object.freeze(Object.keys(ASA_MODES).filter((mode) => mode !== 'exec'));
export const ASA_ALL_MODES: readonly string[] = Object.freeze(Object.keys(ASA_MODES));
