import type { RecommendedIndex, TuningFinding } from './SqlTuningAdvisor';

export interface FindingText {
  readonly title: string;
  readonly message: string;
  readonly recommendation: string;
  readonly command: string | null;
  readonly rationale: string;
  readonly rationaleReported: boolean;
}

const RESTRUCTURING = 'Restructure SQL finding (see plan 1 in explain plans section)';

export const createIndexText = ({ owner, name, table, key }: RecommendedIndex): string => `create index ${owner}.${name} on ${owner}.${table}(${key});`;

export const gatherStatisticsText = (owner: string, table: string, indexed: boolean): string =>
  `execute dbms_stats.gather_table_stats(ownname => '${owner}', tabname => '${table}', estimate_percent => DBMS_STATS.AUTO_SAMPLE_SIZE, method_opt => 'FOR ALL COLUMNS SIZE AUTO'${indexed ? ', cascade => TRUE' : ''});`;

export function findingText(finding: TuningFinding): FindingText {
  switch (finding.kind) {
    case 'STATISTICS': {
      const { owner, table, indexed, stale } = finding;
      const named = `"${owner}"."${table}"${indexed ? ' and its indices' : ''}`;
      return {
        title: 'Statistics Finding',
        message: stale ? `Optimizer statistics for table ${named} are stale.` : `Table ${named} ${indexed ? 'were' : 'was'} not analyzed.`,
        recommendation: `Consider collecting optimizer statistics for this table${indexed ? ' and its indices' : ''}.`,
        command: gatherStatisticsText(owner, table, indexed),
        rationale: `The optimizer requires up-to-date statistics for the table${indexed ? ' and its indices' : ''} in order to select a good execution plan.`,
        rationaleReported: true,
      };
    }
    case 'INDEX': return {
      title: 'Index Finding (see explain plans section below)',
      message: 'The execution plan of this statement can be improved by creating one or more indices.',
      recommendation: 'Consider running the Access Advisor to improve the physical schema design or creating the recommended index.',
      command: null,
      rationale: 'Creating the recommended indices significantly improves the execution plan of this statement. However, it might be preferable to run "Access Advisor" using a representative SQL workload as opposed to a single statement. This will allow to get comprehensive index recommendations which takes into account index maintenance overhead and additional space consumption.',
      rationaleReported: true,
    };
    case 'UNION': return {
      title: RESTRUCTURING,
      message: `An expensive "UNION" operation was found at line ID ${finding.line} of the execution plan.`,
      recommendation: 'Consider using "UNION ALL" instead of "UNION", if duplicates are allowed or uniqueness is guaranteed.',
      command: null,
      rationale: '"UNION" is an expensive and blocking operation because it requires elimination of duplicate rows. "UNION ALL" is a cheaper alternative, assuming that duplicates are allowed or uniqueness is guaranteed.',
      rationaleReported: false,
    };
    case 'CARTESIAN PRODUCT': return {
      title: RESTRUCTURING,
      message: `An expensive cartesian product operation was found at line ID ${finding.line} of the execution plan.`,
      recommendation: 'Consider removing the disconnected table or view from this statement or add a join condition which refers to it.',
      command: null,
      rationale: 'A cartesian product should be avoided whenever possible because it is an expensive operation and might produce a large amount of data.',
      rationaleReported: false,
    };
  }
}
