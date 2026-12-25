import type { Scalar } from '../plsql/PlsqlValue';
import { DateTimeValue } from '../plsql/DateTimeValue';
import { blockWithVariables } from '../plsql/placeholders';
import type { SchedulerJob } from './SchedulerJob';

export interface JobBlockOutcome {
  readonly nextDate: Date | null;
  readonly broken: boolean;
}

type Bind = { type: string; value: Scalar };

const TIMESTAMP_TYPE = 'TIMESTAMP WITH TIME ZONE';
const DECLARATIONS = 'DECLARE job BINARY_INTEGER := :job;  next_date TIMESTAMP WITH TIME ZONE := :mydate;  broken BOOLEAN := FALSE;  job_name VARCHAR2(128) := :job_name;'
  + '  job_subname VARCHAR2(128) := :job_subname;  job_owner VARCHAR2(128) := :job_owner;  job_start TIMESTAMP WITH TIME ZONE := :job_start;'
  + '  job_scheduled_start TIMESTAMP WITH TIME ZONE := :job_scheduled_start;  window_start TIMESTAMP WITH TIME ZONE := :window_start;'
  + '  window_end TIMESTAMP WITH TIME ZONE := :window_end;  chain_id VARCHAR2(14) :=  :chainid;  credential_owner VARCHAR2(128) := :credown;'
  + '  credential_name  VARCHAR2(128) := :crednam;  destination_owner VARCHAR2(128) := :destown;  destination_name VARCHAR2(128) := :destnam;'
  + '  job_dest_id varchar2(14) := :jdestid;  log_id number := :log_id;';

export class JobBlock {
  readonly text: string;
  readonly source: string;
  readonly binds: Map<string, Bind>;
  private readonly returned: (name: string) => Scalar;

  constructor(job: SchedulerJob, objectId: number | null, nextDate: Date | null, zonedText: (at: Date) => string) {
    this.text = `${DECLARATIONS}  BEGIN  ${job.jobAction}  :mydate := next_date; IF broken THEN :b := 1; ELSE :b := 0; END IF; END; `;
    const { source, variables } = blockWithVariables(this.text);
    this.source = source;
    const text = (value: string | null): Bind => ({ type: 'VARCHAR2', value });
    const moment = (value: Date | null): Bind => ({ type: TIMESTAMP_TYPE, value: value === null ? null : DateTimeValue.ofCell(zonedText(value), TIMESTAMP_TYPE) });
    const binds: readonly [string, Bind][] = [
      ['JOB', { type: 'NUMBER', value: objectId }], ['MYDATE', moment(nextDate)], ['JOB_NAME', text(job.jobName)], ['JOB_SUBNAME', text(null)], ['JOB_OWNER', text(job.owner)],
      ['JOB_START', moment(job.lastStartDate)], ['JOB_SCHEDULED_START', moment(job.nextRunDate)], ['WINDOW_START', moment(null)], ['WINDOW_END', moment(null)],
      ['CHAINID', text(null)], ['CREDOWN', text(null)], ['CREDNAM', text(null)], ['DESTOWN', text(null)], ['DESTNAM', text(null)], ['JDESTID', text(null)],
      ['LOG_ID', { type: 'NUMBER', value: null }], ['B', { type: 'NUMBER', value: null }],
    ];
    this.binds = new Map(binds.map(([name, bind]) => [variables.get(name) ?? name, bind]));
    this.returned = name => this.binds.get(variables.get(name) ?? name)?.value ?? null;
  }

  outcome(instantOf: (text: string) => Date | null): JobBlockOutcome {
    const nextDate = this.returned('MYDATE');
    return { nextDate: nextDate === null ? null : instantOf(String(nextDate)), broken: Number(this.returned('B')) === 1 };
  }
}
