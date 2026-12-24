import { hostNowDate } from '../time/OracleHostClock';

export { redactedValue } from './redactedValue';

export type RedactionFunctionType =
  | 'FULL' | 'PARTIAL' | 'RANDOM' | 'REGEXP' | 'NONE' | 'NULLIFY';

export interface RedactionPolicy {
  readonly objectOwner: string;
  readonly objectName: string;
  readonly policyName: string;
  expression: string;
  enabled: boolean;
  policyDescription: string;
  readonly createdAt: Date;
}

export interface RedactionColumn {
  readonly objectOwner: string;
  readonly objectName: string;
  readonly columnName: string;
  functionType: RedactionFunctionType;
  functionParameters: string | null;
  regexpPattern: string | null;
  regexpReplaceString: string | null;
  regexpPosition: number | null;
  regexpOccurrence: number | null;
  regexpMatchParameter: string | null;
  columnDescription: string | null;
  expressionName: string | null;
}

export function redactionSignature(column: RedactionColumn, expression: string): string {
  const { objectOwner: _owner, objectName: _object, columnName: _column, columnDescription: _description, expressionName: _name, ...masking } = column;
  return JSON.stringify({ ...masking, expression });
}

export interface NamedRedactionExpression {
  readonly name: string;
  expression: string;
  description: string | null;
}

export class DataRedactionManager {
  private policies: RedactionPolicy[] = [];
  private columns: RedactionColumn[] = [];
  private expressions: NamedRedactionExpression[] = [];

  // ── DBMS_REDACT surface ────────────────────────────────────────────

  addPolicy(p: {
    objectOwner: string; objectName: string; policyName: string;
    expression: string; policyDescription?: string;
  }): void {
    const o = p.objectOwner.toUpperCase();
    const t = p.objectName.toUpperCase();
    if (this.policies.some(x => x.objectOwner === o && x.objectName === t)) {
      throw new Error('ORA-28069: only one policy allowed per object');
    }
    this.policies.push({
      objectOwner: o, objectName: t, policyName: p.policyName,
      expression: p.expression, enabled: true,
      policyDescription: p.policyDescription ?? '',
      createdAt: hostNowDate(),
    });
  }

  dropPolicy(objectOwner: string, objectName: string): boolean {
    const o = objectOwner.toUpperCase(), t = objectName.toUpperCase();
    const before = this.policies.length;
    this.policies = this.policies.filter(p => !(p.objectOwner === o && p.objectName === t));
    this.columns = this.columns.filter(c => !(c.objectOwner === o && c.objectName === t));
    return before > this.policies.length;
  }

  addColumn(c: {
    objectOwner: string; objectName: string; columnName: string;
    functionType: RedactionFunctionType; functionParameters?: string;
    regexpPattern?: string; regexpReplaceString?: string;
    regexpPosition?: number; regexpOccurrence?: number;
    regexpMatchParameter?: string; columnDescription?: string;
  }): void {
    const o = c.objectOwner.toUpperCase();
    const t = c.objectName.toUpperCase();
    if (!this.policies.some(p => p.objectOwner === o && p.objectName === t)) {
      throw new Error('ORA-28065: a redaction policy does not exist on the table');
    }
    this.columns.push({
      objectOwner: o, objectName: t, columnName: c.columnName.toUpperCase(),
      functionType: c.functionType,
      functionParameters: c.functionParameters ?? null,
      regexpPattern: c.regexpPattern ?? null,
      regexpReplaceString: c.regexpReplaceString ?? null,
      regexpPosition: c.regexpPosition ?? null,
      regexpOccurrence: c.regexpOccurrence ?? null,
      regexpMatchParameter: c.regexpMatchParameter ?? null,
      columnDescription: c.columnDescription ?? null,
      expressionName: null,
    });
  }

  findExpression(name: string): NamedRedactionExpression | undefined {
    return this.expressions.find(expression => expression.name === name);
  }

  addExpression(expression: NamedRedactionExpression): void {
    this.expressions.push(expression);
  }

  dropExpression(name: string): void {
    this.expressions = this.expressions.filter(expression => expression.name !== name);
  }

  isExpressionApplied(name: string): boolean {
    return this.columns.some(column => column.expressionName === name);
  }

  getExpressions(): readonly NamedRedactionExpression[] { return this.expressions; }

  findPolicy(objectOwner: string, objectName: string): RedactionPolicy | undefined {
    const o = objectOwner.toUpperCase(), t = objectName.toUpperCase();
    return this.policies.find(p => p.objectOwner === o && p.objectName === t);
  }

  findColumn(objectOwner: string, objectName: string, columnName: string): RedactionColumn | undefined {
    const o = objectOwner.toUpperCase(), t = objectName.toUpperCase(), c = columnName.toUpperCase();
    return this.columns.find(x => x.objectOwner === o && x.objectName === t && x.columnName === c);
  }

  dropColumn(objectOwner: string, objectName: string, columnName: string): void {
    const o = objectOwner.toUpperCase(), t = objectName.toUpperCase(), c = columnName.toUpperCase();
    this.columns = this.columns.filter(x => !(x.objectOwner === o && x.objectName === t && x.columnName === c));
  }

  // ── Read APIs ──────────────────────────────────────────────────────

  getPolicies(): readonly RedactionPolicy[] { return this.policies; }
  getColumns(): readonly RedactionColumn[] { return this.columns; }

  maskedColumnsOf(objectOwner: string, objectName: string): ReadonlyMap<string, RedactionColumn> {
    const owner = objectOwner.toUpperCase();
    const name = objectName.toUpperCase();
    return new Map(this.columns
      .filter(column => column.objectOwner === owner && column.objectName === name && column.functionType !== 'NONE')
      .map(column => [column.columnName, column]));
  }
}
