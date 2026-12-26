import { ORACLE_ERRORS, oracleError } from '../OracleConfig';
import type { PlanDirective, PlanDirectiveChange } from '../resource/ResourceManager';
import { nullableArgument } from './packageArguments';

export const PLAN_DIRECTIVE_PARAMETERS = [
  'PLAN', 'GROUP_OR_SUBPLAN', 'COMMENT', 'CPU_P1', 'CPU_P2', 'CPU_P3', 'CPU_P4', 'CPU_P5', 'CPU_P6', 'CPU_P7', 'CPU_P8',
  'ACTIVE_SESS_POOL_P1', 'QUEUEING_P1', 'PARALLEL_DEGREE_LIMIT_P1', 'SWITCH_GROUP', 'SWITCH_TIME', 'SWITCH_ESTIMATE',
  'MAX_EST_EXEC_TIME', 'UNDO_POOL', 'MAX_IDLE_TIME', 'MAX_IDLE_BLOCKER_TIME', 'SWITCH_TIME_IN_CALL',
  'MGMT_P1', 'MGMT_P2', 'MGMT_P3', 'MGMT_P4', 'MGMT_P5', 'MGMT_P6', 'MGMT_P7', 'MGMT_P8',
  'SWITCH_IO_MEGABYTES', 'SWITCH_IO_REQS', 'SWITCH_FOR_CALL', 'MAX_UTILIZATION_LIMIT', 'PARALLEL_TARGET_PERCENTAGE',
  'PARALLEL_QUEUE_TIMEOUT', 'PARALLEL_SERVER_LIMIT', 'UTILIZATION_LIMIT', 'SWITCH_IO_LOGICAL', 'SWITCH_ELAPSED_TIME', 'SHARES',
  'PARALLEL_STMT_CRITICAL', 'SESSION_PGA_LIMIT', 'PQ_TIMEOUT_ACTION',
] as const;
export type DirectiveParameter = typeof PLAN_DIRECTIVE_PARAMETERS[number];

export const CHANGED_DIRECTIVE_PARAMETERS = PLAN_DIRECTIVE_PARAMETERS.map((name, index) => (index < 2 ? name : `NEW_${name}`));

const MANAGEMENT_LEVELS = [1, 2, 3, 4, 5, 6, 7, 8] as const;
const HIGHEST_SHARE = 100;
const HIGHEST_AMOUNT = 4294967295;
const UNSET = -1;

type LineOf = readonly [creating: number, updating: number];

const LEVEL_LINES: readonly LineOf[] = [
  [1934, 2297], [1938, 2312], [1941, 2325], [1944, 2338], [1947, 2351], [1950, 2364], [1953, 2377], [1956, 2390],
];

interface CheckedNumber {
  readonly parameter: DirectiveParameter;
  readonly highest: number;
  readonly lines: LineOf;
  readonly frames: readonly number[];
}

const share = (parameter: DirectiveParameter, lines: LineOf, frame: number): CheckedNumber => ({ parameter, highest: HIGHEST_SHARE, lines, frames: [211, frame] });
const amount = (parameter: DirectiveParameter, ...lines: LineOf): CheckedNumber => ({ parameter, highest: HIGHEST_AMOUNT, lines, frames: [282] });

const CHECKED_NUMBERS: readonly CheckedNumber[] = [
  share('SHARES', LEVEL_LINES[0], 258),
  ...MANAGEMENT_LEVELS.flatMap((level, index) => [
    share(`MGMT_P${level}`, LEVEL_LINES[index], level === 1 ? 260 : 258), share(`CPU_P${level}`, LEVEL_LINES[index], level === 1 ? 262 : 260),
  ]),
  share('UTILIZATION_LIMIT', [1961, 2619], 258), share('MAX_UTILIZATION_LIMIT', [1961, 2619], 260),
  share('PARALLEL_SERVER_LIMIT', [1967, 2425], 258), share('PARALLEL_TARGET_PERCENTAGE', [1967, 2425], 260),
  amount('ACTIVE_SESS_POOL_P1', 1974, 2403), amount('QUEUEING_P1', 1977, 2414), amount('PARALLEL_DEGREE_LIMIT_P1', 1979, 2442),
  amount('MAX_EST_EXEC_TIME', 1982, 2453), amount('UNDO_POOL', 1984, 2463), amount('MAX_IDLE_TIME', 1985, 2473),
  amount('MAX_IDLE_BLOCKER_TIME', 1986, 2483), amount('PARALLEL_QUEUE_TIMEOUT', 1988, 2632), amount('SESSION_PGA_LIMIT', 1990, 2676),
  amount('SWITCH_TIME_IN_CALL', 2003, 2503), amount('SWITCH_TIME', 2007, 2517), amount('SWITCH_IO_REQS', 2018, 2536),
  amount('SWITCH_IO_MEGABYTES', 2019, 2546), amount('SWITCH_IO_LOGICAL', 2021, 2556), amount('SWITCH_ELAPSED_TIME', 2023, 2291),
];

const SWITCH_CRITERIA = ['SWITCH_TIME', 'SWITCH_TIME_IN_CALL', 'SWITCH_IO_MEGABYTES', 'SWITCH_IO_REQS', 'SWITCH_IO_LOGICAL', 'SWITCH_ELAPSED_TIME'] as const;

const STATEMENT_PRIORITIES = ['BYPASS_QUEUE', 'QUEUE', 'TRUE', 'FALSE'];
const TIMEOUT_ACTIONS = ['CANCEL', 'RUN'];

const DECIDING_PARAMETERS: readonly DirectiveParameter[] = [
  'PLAN', 'GROUP_OR_SUBPLAN', 'COMMENT', 'ACTIVE_SESS_POOL_P1', 'QUEUEING_P1', 'SWITCH_GROUP', 'SWITCH_TIME', 'SWITCH_FOR_CALL',
  'MAX_EST_EXEC_TIME', 'MAX_IDLE_TIME', ...MANAGEMENT_LEVELS.flatMap((level): DirectiveParameter[] => [`MGMT_P${level}`, `CPU_P${level}`]),
];
const RECORDED_PARAMETERS = PLAN_DIRECTIVE_PARAMETERS.filter(name => !DECIDING_PARAMETERS.includes(name));

export type DirectiveRefusal = (message: string, sysErrorLine: number, ...frames: number[]) => never;

type NumberGiven = number | null | undefined;

export class DirectiveArguments {
  private readonly numbers = new Map<DirectiveParameter, number | null>();

  constructor(
    private readonly args: readonly string[],
    private readonly updated: PlanDirective | null,
    private readonly refuse: DirectiveRefusal,
  ) {}

  text(parameter: DirectiveParameter): string | null {
    return nullableArgument(this.args[PLAN_DIRECTIVE_PARAMETERS.indexOf(parameter)]);
  }

  change(requireGroup: (group: string) => void): PlanDirectiveChange {
    this.readNumbers();
    this.checkSwitching(requireGroup);
    this.checkWords();
    const switchGroup = this.text('SWITCH_GROUP')?.toUpperCase();
    return {
      comment: this.text('COMMENT') ?? undefined,
      mgmt: MANAGEMENT_LEVELS.map(level => this.level(level)),
      activeSessPool: this.numbers.get('ACTIVE_SESS_POOL_P1'), queueing: this.numbers.get('QUEUEING_P1'),
      switchTime: this.numbers.get('SWITCH_TIME'), maxEstExecTime: this.numbers.get('MAX_EST_EXEC_TIME'),
      maxIdleTime: this.numbers.get('MAX_IDLE_TIME'),
      switchGroup: this.switchesSomehow() ? switchGroup : null,
      switchForCall: this.flag('SWITCH_FOR_CALL'),
      unenforced: Object.fromEntries(RECORDED_PARAMETERS.flatMap(name => {
        const given = this.numbers.has(name) ? this.numbers.get(name) : this.text(name)?.toUpperCase();
        return given === undefined ? [] : [[name, given]];
      })),
    };
  }

  private flag(parameter: DirectiveParameter): boolean | undefined {
    const given = this.text(parameter);
    return given === null ? undefined : given.trim().toUpperCase() === 'TRUE';
  }

  private level(level: typeof MANAGEMENT_LEVELS[number]): number | null {
    const given = [this.numbers.get(`MGMT_P${level}`), this.numbers.get(`CPU_P${level}`)].find(value => value !== undefined);
    return given === undefined ? null : given ?? 0;
  }

  private at([creating, updating]: LineOf): number {
    return this.updated === null ? creating : updating;
  }

  private spelled(parameter: DirectiveParameter): string {
    return this.updated === null ? parameter : `NEW_${parameter}`;
  }

  private readNumbers(): void {
    for (const { parameter, highest, lines, frames } of CHECKED_NUMBERS) {
      const given = this.text(parameter);
      if (given === null) continue;
      const value = Number(given);
      if (value !== UNSET && !(value >= 0 && value <= highest)) {
        const inner = parameter === 'SWITCH_ELAPSED_TIME' && this.updated !== null ? [...frames, 766] : frames;
        this.refuse(oracleError(highest === HIGHEST_SHARE ? ORACLE_ERRORS.ORA_29361 : ORACLE_ERRORS.ORA_56732, value, this.spelled(parameter)), 95, ...inner, this.at(lines));
      }
      this.numbers.set(parameter, value === UNSET ? null : value);
    }
  }

  private criterion(parameter: typeof SWITCH_CRITERIA[number]): NumberGiven {
    if (this.numbers.has(parameter)) return this.numbers.get(parameter);
    if (this.updated === null) return undefined;
    return parameter === 'SWITCH_TIME' ? this.updated.switchTime : (this.updated.unenforced[parameter] as NumberGiven);
  }

  private switchesSomehow(): boolean {
    return SWITCH_CRITERIA.some(parameter => typeof this.criterion(parameter) === 'number');
  }

  private checkSwitching(requireGroup: (group: string) => void): void {
    const group = this.text('SWITCH_GROUP');
    if (group !== null) {
      if (!this.switchesSomehow() && this.updated === null) this.refuse(ORACLE_ERRORS.ORA_56737, 79, 2053);
      requireGroup(group);
      if (!this.switchesSomehow()) this.refuse(oracleError(ORACLE_ERRORS.ORA_29355, 'NEW_SWITCH_GROUP'), 86, 2607);
    } else if (this.updated === null && this.switchesSomehow()) this.refuse(ORACLE_ERRORS.ORA_56717, 79, 2070);
  }

  private checkWords(): void {
    const critical = this.text('PARALLEL_STMT_CRITICAL')?.toUpperCase();
    if (critical !== undefined && !STATEMENT_PRIORITIES.includes(critical)) {
      this.refuse(oracleError(ORACLE_ERRORS.ORA_29355, 'PARALLEL_STMT_CRITICAL'), 86, 796, this.at([2075, 2666]));
    }
    const action = this.text('PQ_TIMEOUT_ACTION')?.toUpperCase();
    if (action !== undefined && !TIMEOUT_ACTIONS.includes(action)) {
      this.refuse(oracleError(ORACLE_ERRORS.ORA_29355, 'PQ_TIMEOUT_ACTION'), 86, 817, this.at([2078, 2642]));
    }
    const timeout = this.numbers.has('PARALLEL_QUEUE_TIMEOUT') ? this.numbers.get('PARALLEL_QUEUE_TIMEOUT') : this.updated?.unenforced.PARALLEL_QUEUE_TIMEOUT;
    if (action !== undefined && this.updated !== null && typeof timeout !== 'number') this.refuse(ORACLE_ERRORS.ORA_56751, 79, 2647);
  }
}
