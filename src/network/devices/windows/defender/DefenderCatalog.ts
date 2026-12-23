import { EICAR_SIGNATURE } from '@/network/devices/firewall/inspection/ContentInspector';

const DAY_MS = 86_400_000;
const EICAR_MAXIMUM_LENGTH = 128;
export const DEFINITION_KB = 'KB2267602';

export interface MalwareThreat {
  readonly id: number;
  readonly name: string;
  readonly severity: ThreatSeverity;
  readonly categoryId: number;
  readonly category: string;
}

export interface ThreatSeverity { readonly id: number; readonly name: string; readonly setting: string }

export const SEVERE: ThreatSeverity = { id: 5, name: 'Severe', setting: 'SevereThreatDefaultAction' };

export const EICAR_THREAT: MalwareThreat = { id: 2147519003, name: 'Virus:DOS/EICAR_Test_File', severity: SEVERE, categoryId: 42, category: 'Virus' };

export const KNOWN_THREATS: readonly MalwareThreat[] = [EICAR_THREAT];

export function threatIn(content: string): MalwareThreat | null {
  const carriesTestString = content.length <= EICAR_MAXIMUM_LENGTH && content.startsWith(EICAR_SIGNATURE)
    && content.slice(EICAR_SIGNATURE.length).trim() === '';
  return carriesTestString ? EICAR_THREAT : null;
}

export function threatById(id: number): MalwareThreat | null {
  return KNOWN_THREATS.find((threat) => threat.id === id) ?? null;
}

export interface AntimalwareRelease { readonly platform: string; readonly engine: string }

const RELEASES: ReadonlyArray<readonly [month: string, platform: string, engine: string]> = [
  ['2019-11', '4.18.1911.3', '1.1.16600.7'],
  ['2020-01', '4.18.2001.10', '1.1.16700.2'],
  ['2020-03', '4.18.2003.8', '1.1.16900.2'],
  ['2020-04', '4.18.2004.6', '1.1.17000.2'],
  ['2020-05', '4.18.2005.4', '1.1.17100.2'],
  ['2020-06', '4.18.2006.10', '1.1.17200.2'],
  ['2020-07', '4.18.2007.8', '1.1.17300.4'],
  ['2020-08', '4.18.2008.9', '1.1.17400.5'],
  ['2020-09', '4.18.2009.7', '1.1.17500.4'],
  ['2020-10', '4.18.2010.7', '1.1.17600.5'],
  ['2020-11', '4.18.2011.6', '1.1.17700.4'],
  ['2021-01', '4.18.2101.9', '1.1.17800.5'],
  ['2021-02', '4.18.2102.3', '1.1.17900.7'],
  ['2021-03', '4.18.2103.7', '1.1.18000.5'],
  ['2021-04', '4.18.2104.14', '1.1.18100.5'],
  ['2021-05', '4.18.2105.4', '1.1.18200.4'],
  ['2021-06', '4.18.2106.5', '1.1.18300.4'],
  ['2021-07', '4.18.2107.4', '1.1.18400.4'],
  ['2021-08', '4.18.2108.7', '1.1.18500.10'],
  ['2021-09', '4.18.2109.6', '1.1.18600.4'],
  ['2021-10', '4.18.2110.6', '1.1.18700.4'],
  ['2021-11', '4.18.2111.5', '1.1.18800.4'],
  ['2022-01', '4.18.2201.10', '1.1.18900.2'],
  ['2022-02', '4.18.2202.4', '1.1.19000.8'],
  ['2022-05', '4.18.2205.7', '1.1.19300.2'],
  ['2022-07', '4.18.2207.5', '1.1.19500.2'],
  ['2022-08', '4.18.2207.7', '1.1.19600.3'],
  ['2022-09', '4.18.2209.7', '1.1.19700.3'],
  ['2022-10', '4.18.2210.6', '1.1.19800.4'],
  ['2022-11', '4.18.2211.5', '1.1.19900.2'],
  ['2023-01', '4.18.2301.6', '1.1.20000.2'],
  ['2023-02', '4.18.2302.7', '1.1.20100.6'],
  ['2023-03', '4.18.2303.8', '1.1.20200.4'],
  ['2023-04', '4.18.2304.8', '1.1.20300.3'],
  ['2023-07', '4.18.23070.1004', '1.1.23070.1005'],
  ['2023-08', '4.18.23080.2006', '1.1.23080.2005'],
  ['2023-09', '4.18.23090.2008', '1.1.23090.2007'],
  ['2023-10', '4.18.23100.2009', '1.1.23100.2009'],
  ['2023-11', '4.18.23110.3', '1.1.23110.2'],
  ['2024-01', '4.18.24010.12', '1.1.24010.10'],
  ['2024-02', '4.18.24020.7', '1.1.24020.9'],
  ['2024-03', '4.18.24030.9', '1.1.24030.4'],
  ['2024-04', '4.18.24040.4', '1.1.24040.1'],
  ['2024-05', '4.18.24050.7', '1.1.24050.5'],
  ['2024-06', '4.18.24060.7', '1.1.24060.5'],
  ['2024-07', '4.18.24070.5', '1.1.24070.3'],
  ['2024-08', '4.18.24080.9', '1.1.24080.9'],
  ['2024-09', '4.18.24090.11', '1.1.24090.11'],
  ['2025-01', '4.18.25010.11', '1.1.25010.7'],
  ['2025-02', '4.18.25020.1009', '1.1.25020.1007'],
  ['2025-03', '4.18.25030.2', '1.1.25030.1'],
  ['2025-04', '4.18.25040.2', '1.1.25040.1'],
  ['2025-05', '4.18.25050.5', '1.1.25050.6'],
  ['2025-06', '4.18.25060.7', '1.1.25060.6'],
  ['2025-07', '4.18.25070.5', '1.1.25070.4'],
  ['2025-08', '4.18.25080.5', '1.1.25080.5'],
  ['2025-09', '4.18.25090.3009', '1.1.25090.3001'],
  ['2025-10', '4.18.25100.9008', '1.1.25100.9002'],
  ['2025-11', '4.18.25110.6', '1.1.25110.1'],
  ['2026-01', '4.18.26010.5', '1.1.26010.1'],
  ['2026-02', '4.18.26020.6', '1.1.26020.3'],
];

export function releaseAt(atMs: number): AntimalwareRelease {
  const month = new Date(atMs).toISOString().slice(0, 7);
  const [, platform, engine] = [...RELEASES].reverse().find(([published]) => published <= month) ?? RELEASES[0];
  return { platform, engine };
}

const OLDER_ATTESTED = { atMs: Date.UTC(2022, 1, 14), minor: 359 };
const NEWER_ATTESTED = { atMs: Date.UTC(2026, 7, 14), minor: 457 };
const FIRST_BUILD = 160;
const BUILDS_PER_MINOR = 1800;

export function definitionVersionAt(atMs: number): string {
  const day = Math.floor(atMs / DAY_MS) * DAY_MS;
  const progress = (day - OLDER_ATTESTED.atMs) / (NEWER_ATTESTED.atMs - OLDER_ATTESTED.atMs);
  const minor = OLDER_ATTESTED.minor + progress * (NEWER_ATTESTED.minor - OLDER_ATTESTED.minor);
  return `1.${Math.floor(minor)}.${FIRST_BUILD + Math.round((minor % 1) * BUILDS_PER_MINOR)}.0`;
}

export function definitionUpdateTitle(version: string): string {
  return `Security Intelligence Update for Microsoft Defender Antivirus - ${DEFINITION_KB} (Version ${version})`;
}

export function isNewerVersion(candidate: string, than: string): boolean {
  const left = candidate.split('.').map(Number);
  const right = than.split('.').map(Number);
  const position = left.findIndex((part, index) => part !== (right[index] ?? 0));
  return position >= 0 && left[position] > (right[position] ?? 0);
}
