import { uuidFromSeed } from '../../host/hardware/HardwareIdentity';

export interface CumulativeUpdate {
  readonly kbId: string;
  readonly build: string;
  readonly revision: number;
  readonly releasedOn: string;
}

function monthly(build: string, rows: ReadonlyArray<readonly [string, number, string]>): CumulativeUpdate[] {
  return rows.map(([kbId, revision, releasedOn]) => ({ kbId, build, revision, releasedOn }));
}

export const CUMULATIVE_UPDATES: readonly CumulativeUpdate[] = [
  ...monthly('20348', [
    ['KB5011497', 587, '2022-03-08'],
    ['KB5031364', 2031, '2023-10-10'],
    ['KB5041160', 2655, '2024-08-13'],
    ['KB5055526', 3453, '2025-04-08'],
    ['KB5062572', 3932, '2025-07-08'],
    ['KB5063880', 4052, '2025-08-12'],
    ['KB5066782', 4294, '2025-10-14'],
    ['KB5068787', 4405, '2025-11-11'],
    ['KB5073457', 4648, '2026-01-13'],
  ]),
  ...monthly('22631', [
    ['KB5073455', 6491, '2026-01-13'],
    ['KB5075941', 6649, '2026-02-10'],
  ]),
];

export function cumulativeUpdate(build: string, revision: number): CumulativeUpdate | null {
  return CUMULATIVE_UPDATES.find((update) => update.build === build && update.revision === revision) ?? null;
}

const PRODUCT_TITLES: Readonly<Record<string, string>> = {
  '20348': 'Microsoft server operating system version 21H2',
  '22631': 'Windows 11 Version 23H2',
};

const SECURITY_UPDATES_CATEGORY = '0fa1201d-4330-4fa8-8ae9-b877473b6441';

export function updateByKb(kbId: string): CumulativeUpdate | null {
  return CUMULATIVE_UPDATES.find((update) => update.kbId === kbId.toUpperCase()) ?? null;
}

export function updateTitle(update: CumulativeUpdate): string {
  return `${update.releasedOn.slice(0, 7)} Cumulative Update for ${PRODUCT_TITLES[update.build]} for x64-based Systems (${update.kbId})`;
}

export function updateIdOf(update: CumulativeUpdate): string { return uuidFromSeed(`windows-update:${update.kbId}`); }

export function categoryIdOf(_update: CumulativeUpdate): string { return SECURITY_UPDATES_CATEGORY; }

export function firstReleaseMs(build: string): number {
  return Date.parse((CUMULATIVE_UPDATES.find((update) => update.build === build) ?? CUMULATIVE_UPDATES[0]).releasedOn);
}
