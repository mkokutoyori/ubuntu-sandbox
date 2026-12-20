export interface RmanConfigurationRecord {
  readonly conf: number;
  readonly name: string;
  readonly value: string;
}

export interface RmanConfigurationSection {
  readonly records: ReadonlyArray<RmanConfigurationRecord>;
  readonly slotsUsed: number;
  readonly lastRecid: number;
}

export const EMPTY_RMAN_CONFIGURATION: RmanConfigurationSection = { records: [], slotsUsed: 0, lastRecid: 0 };
