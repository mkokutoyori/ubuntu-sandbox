import { PARAMETER_DEFINITIONS } from './parameterDefinitions';

export const KNOWN_PARAMETER_NAMES: ReadonlySet<string> = new Set([
  ...PARAMETER_DEFINITIONS.map(definition => definition.name),
  '_instance_recovery_bloom_filter_size',
  'event',
  'events',
]);
