export interface StatisticDefinition {
  readonly number: number;
  readonly name: string;
  readonly statisticClass: number;
  readonly id: number;
  readonly displayName?: string;
}

export const STATISTICS = [
  { number: 2, name: 'logons cumulative', statisticClass: 1, id: 2666645286 },
  { number: 3, name: 'logons current', statisticClass: 1, id: 3080465522 },
  { number: 6, name: 'user commits', statisticClass: 1, id: 582481098 },
  { number: 7, name: 'user rollbacks', statisticClass: 1, id: 3671147913 },
  { number: 8, name: 'user calls', statisticClass: 1, id: 2882015696 },
  { number: 9, name: 'recursive calls', statisticClass: 1, id: 2656001462 },
  { number: 14, name: 'session logical reads', statisticClass: 1, id: 3143187968 },
  { number: 19, name: 'CPU used by this session', statisticClass: 1, id: 24469293 },
  { number: 22, name: 'DB time', statisticClass: 1, id: 3649082374 },
  { number: 223, name: 'db block gets', statisticClass: 8, id: 1480709069 },
  { number: 229, name: 'consistent gets', statisticClass: 8, id: 4162191256 },
  { number: 244, name: 'physical reads', statisticClass: 8, id: 2263124246, displayName: 'physical blocks read' },
  { number: 257, name: 'db block changes', statisticClass: 8, id: 916801489 },
  { number: 347, name: 'redo entries', statisticClass: 2, id: 3488821837 },
  { number: 348, name: 'redo size', statisticClass: 2, id: 1236385760 },
  { number: 893, name: 'table scans (short tables)', statisticClass: 64, id: 345141973 },
  { number: 899, name: 'table scan rows gotten', statisticClass: 64, id: 1400824662 },
  { number: 1437, name: 'parse count (total)', statisticClass: 64, id: 63887964 },
  { number: 1438, name: 'parse count (hard)', statisticClass: 64, id: 143509059 },
  { number: 1442, name: 'execute count', statisticClass: 64, id: 2453370665 },
  { number: 1443, name: 'bytes sent via SQL*Net to client', statisticClass: 1, id: 2967415760 },
  { number: 1444, name: 'bytes received via SQL*Net from client', statisticClass: 1, id: 161936656 },
  { number: 1445, name: 'SQL*Net roundtrips to/from client', statisticClass: 1, id: 159846526 },
  { number: 1453, name: 'sorts (memory)', statisticClass: 64, id: 2091983730 },
  { number: 1454, name: 'sorts (disk)', statisticClass: 64, id: 2533123502 },
  { number: 1455, name: 'sorts (rows)', statisticClass: 64, id: 3757672740 },
] as const satisfies readonly StatisticDefinition[];

export const CLUSTER_STATISTICS = [
  { number: 471, name: 'gc cr blocks received', statisticClass: 40, id: 2877738702 },
  { number: 473, name: 'gc current blocks received', statisticClass: 40, id: 326482564 },
] as const satisfies readonly StatisticDefinition[];

export type StatisticName = (typeof STATISTICS)[number]['name'];

export type StatisticIncrements = ReadonlyArray<readonly [StatisticName, number]>;

const CENTISECONDS_PER_MILLISECOND = 0.1;

export function centiseconds(milliseconds: number): number {
  return milliseconds * CENTISECONDS_PER_MILLISECOND;
}

type Values = Map<StatisticName, number>;

export class StatisticsLedger {
  private readonly system: Values = new Map();
  private readonly sessions = new Map<number, Values>();

  constructor(private readonly backgroundSessions: number) {
    this.seedBackground();
  }

  logon(sid: number): void {
    this.sessions.set(sid, new Map());
    this.add(sid, 'logons cumulative', 1);
  }

  logoff(sid: number): void {
    this.sessions.delete(sid);
  }

  add(sid: number, name: StatisticName, amount: number): void {
    if (amount === 0) return;
    this.addToSystem(name, amount);
    if (sid <= 0) return;
    let values = this.sessions.get(sid);
    if (values === undefined) {
      values = new Map();
      this.sessions.set(sid, values);
    }
    values.set(name, (values.get(name) ?? 0) + amount);
  }

  systemValue(name: StatisticName): number {
    return Math.floor(this.system.get(name) ?? 0);
  }

  sessionValue(sid: number, name: StatisticName): number {
    return Math.floor(this.sessions.get(sid)?.get(name) ?? 0);
  }

  clear(): void {
    this.system.clear();
    this.sessions.clear();
    this.seedBackground();
  }

  private addToSystem(name: StatisticName, amount: number): void {
    this.system.set(name, (this.system.get(name) ?? 0) + amount);
  }

  private seedBackground(): void {
    this.system.set('logons cumulative', this.backgroundSessions);
  }
}
