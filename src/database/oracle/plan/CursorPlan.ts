import type { ExecutionPlan } from './ExecutionPlan';
import { formatPlan, type PlanFormatOptions } from './PlanFormatter';
import { wrappedText } from './WrappedText';

const BLANK_LINE = ' ';

export interface DisplayedCursor {
  readonly sqlId: string;
  readonly childNumber: number;
  readonly text: string | null;
  readonly plan: ExecutionPlan | undefined;
}

export function displayedCursorLines({ sqlId, childNumber, text, plan }: DisplayedCursor, options: PlanFormatOptions, statisticsMissing: boolean): string[] {
  const heading = options.basic ? 'EXPLAINED SQL STATEMENT:' : `SQL_ID  ${sqlId}, child number ${childNumber}`;
  const statement = text === null ? ['An uncaught error happened in prepare_sql_statement : ORA-01403: no data found'] : wrappedText(text.trimEnd().replace(/[\n\t]/g, ' '));
  if (plan === undefined) {
    return [
      heading, ' '.repeat(heading.length), ...statement, BLANK_LINE,
      `NOTE: cannot fetch plan for SQL_ID: ${sqlId}, CHILD_NUMBER: ${childNumber}`,
      '      Please verify value of SQL_ID and CHILD_NUMBER; ',
      '      It could also be that the plan is no longer in cursor cache (check v$sql_plan)', BLANK_LINE,
    ];
  }
  return [heading, '-'.repeat(heading.length), ...statement, BLANK_LINE, ...formatPlan(plan, options, statisticsMissing, true), BLANK_LINE];
}
