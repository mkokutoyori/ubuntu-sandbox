export const ASA_DEBUG_TOPICS = ['arp', 'crypto ikev1', 'dhcprelay event', 'dhcprelay packet', 'icmp trace'] as const;

export type AsaDebugTopic = typeof ASA_DEBUG_TOPICS[number];

export const DEFAULT_DEBUG_LEVEL = 1;
export const HIGHEST_DEBUG_LEVEL = 255;
export const DECODE_LEVEL = 127;

export const enabledLine = (topic: AsaDebugTopic, level: number): string => `debug ${topic} enabled at level ${level}`;

export const topicsUnder = (words: string): readonly AsaDebugTopic[] => ASA_DEBUG_TOPICS.filter((topic) => words === '' || topic === words || topic.startsWith(`${words} `));
