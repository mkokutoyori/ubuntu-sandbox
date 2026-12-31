import { HIGHEST_DEBUG_LEVEL, type AsaDebugTopic } from '@/network/devices/firewall/vendors/asa/debug/AsaDebugTopics';
import type { CommandSpec } from '../../CommandTable';
import { asaSpec, number } from './asaCommandSpec';
import { ASA_ENABLED_MODES } from './asaModes';

export interface AsaDebugHost {
  debug(topic: AsaDebugTopic, level: string | undefined): string;
  debugAll(): string;
  undebug(words: string): string;
  showDebug(words: string): string;
}

const TOPICS: readonly (readonly [AsaDebugTopic, string])[] = [
  ['arp', 'ARP including NP operations'], ['crypto ikev1', 'IKEv1 messages and negotiations'], ['dhcprelay event', 'DHCP Relay events'],
  ['dhcprelay packet', 'DHCP Relay packets'], ['icmp trace', 'ICMP echo messages'],
];
const FAMILIES = [['crypto', 'Crypto information'], ['dhcprelay', 'DHCP Relay information'], ['icmp', 'ICMP information']] as const;

export const ASA_DEBUG_LEGENDS: readonly (readonly [readonly string[], string])[] = [
  [['debug'], 'Enable debugging'], [['undebug'], 'Disable debugging'],
  ...['debug', 'undebug'].flatMap((verb) => FAMILIES.map(([word, description]) => [[verb, word], description] as const)),
];

export function asaDebugFamily(host: () => AsaDebugHost): CommandSpec[] {
  const level = number('level', 'Debug level', [1, HIGHEST_DEBUG_LEVEL], true);
  return [
    ...TOPICS.flatMap(([topic, description]) => {
      const words = topic.split(' ');
      const id = words.join('-');
      return [
        asaSpec(`debug-${id}`, ['debug', ...words, level], description, ASA_ENABLED_MODES, (args) => host().debug(topic, args.level), () => host().undebug(topic)),
        asaSpec(`undebug-${id}`, ['undebug', ...words, level], description, ASA_ENABLED_MODES, () => host().undebug(topic)),
        asaSpec(`show-debug-${id}`, ['show', 'debug', ...words], description, ASA_ENABLED_MODES, () => host().showDebug(topic)),
      ];
    }),
    ...FAMILIES.map(([word, description]) => asaSpec(`show-debug-${word}`, ['show', 'debug', word], description, ASA_ENABLED_MODES, () => host().showDebug(word))),
    asaSpec('debug-all', ['debug', 'all'], 'All debugging', ASA_ENABLED_MODES, () => host().debugAll(), () => host().undebug('')),
    asaSpec('undebug-all', ['undebug', 'all'], 'All debugging', ASA_ENABLED_MODES, () => host().undebug('')),
    asaSpec('show-debug', ['show', 'debug'], 'Display the debugging configuration', ASA_ENABLED_MODES, () => host().showDebug('')),
  ];
}
