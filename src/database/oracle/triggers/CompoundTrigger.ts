import { ORACLE_ERRORS, oracleError } from '../OracleConfig';
import type { Block, Declaration, Stmt } from '../plsql/PlsqlAst';
import type { PlsqlCompilationError } from '../plsql/unitSource';

export type TimingPoint = 'BEFORE STATEMENT' | 'BEFORE EACH ROW' | 'AFTER EACH ROW' | 'AFTER STATEMENT' | 'INSTEAD OF EACH ROW';

export interface TimingSection {
  readonly point: TimingPoint;
  readonly offset: number;
  readonly endOffset: number;
  readonly closedAs: { readonly point: string; readonly offset: number };
  readonly block: Block;
}

export interface CompoundTriggerBody {
  readonly declarations: Declaration[];
  readonly sections: readonly TimingSection[];
}

export const timingPointOf = (timing: 'BEFORE' | 'AFTER' | 'INSTEAD OF', rowLevel: boolean): TimingPoint =>
  (timing === 'INSTEAD OF' ? 'INSTEAD OF EACH ROW' : `${timing} ${rowLevel ? 'EACH ROW' : 'STATEMENT'}`);

const SECTION_HEADING = /\b(BEFORE|AFTER)\s+(STATEMENT|EACH\s+ROW)\s+(?:IS|AS)\b|\bINSTEAD\s+OF\s+EACH\s+ROW\s+(?:IS|AS)\b/gi;

export const declaredTimingPoints = (body: string): TimingPoint[] => [...new Set([...body.matchAll(SECTION_HEADING)]
  .map(heading => (heading[1] === undefined ? timingPointOf('INSTEAD OF', true) : timingPointOf(heading[1].toUpperCase() as 'BEFORE' | 'AFTER', !/^STATEMENT$/i.test(heading[2])))))];

export const asAnalysedBlock = (compound: CompoundTriggerBody): Block =>
  ({ kind: 'block', declarations: compound.declarations, body: compound.sections.map(section => section.block as Stmt), handlers: [] });

export function sectionErrors(
  compound: CompoundTriggerBody, binds: ReadonlyArray<{ offset: number; name: string; assigned: boolean }>,
  positionAt: (offset: number) => { line: number; position: number },
): PlsqlCompilationError[] {
  for (const section of compound.sections) {
    if (section.closedAs.point === section.point) continue;
    const closing = positionAt(section.closedAs.offset);
    return [{ ...positionAt(section.offset), text: oracleError(ORACLE_ERRORS.PLS_00113, section.point.split(' ')[0], section.closedAs.point.split(' ')[0], closing.line, closing.position) }];
  }
  if (new Set(compound.sections.map(section => section.point)).size < compound.sections.length) {
    return [{ line: 0, position: 0, text: ORACLE_ERRORS.PLSQL_ANALYSIS_TERMINATED }, { line: 1, position: 1, text: ORACLE_ERRORS.PLS_00676 }];
  }
  return compound.sections.flatMap(section => binds.filter(bind => bind.offset > section.offset && bind.offset < section.endOffset).flatMap(bind => {
    if (section.point.endsWith('STATEMENT')) return [{ ...positionAt(bind.offset), text: ORACLE_ERRORS.PLS_00679 }];
    if (section.point !== 'AFTER EACH ROW' || !bind.assigned) return [];
    return [
      { ...positionAt(bind.offset), text: ORACLE_ERRORS.PLSQL_STATEMENT_IGNORED },
      { ...positionAt(bind.offset), text: oracleError(ORACLE_ERRORS.PLS_00363, bind.name) },
    ];
  }));
}
