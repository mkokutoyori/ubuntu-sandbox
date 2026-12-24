import { OracleError } from '../../../../engine/types/DatabaseError';
import { ORACLE_ERRORS, oracleError, oracleErrorCode } from '../../../OracleConfig';
import type { FgaPolicy, OracleCatalog } from '../../../OracleCatalog';
import type { OracleStorage } from '../../../OracleStorage';

export interface FgaAddRequest {
  currentSchema: string;
  objectSchema: string | null;
  objectName: string;
  policyName: string;
  auditCondition: string | null;
  auditColumn: string | null;
  handlerSchema: string | null;
  handlerModule: string | null;
  enable: boolean;
  statementTypes: string | null;
  auditTrail: string | null;
  auditColumnOpts: string | null;
  policyOwner: string | null;
}

const STATEMENT_TYPES_ARGUMENT = '9';
const STATEMENT_TYPES = ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] as const;

function failure(template: string, ...values: readonly (string | number)[]): OracleError {
  const message = oracleError(template, ...values);
  return new OracleError(oracleErrorCode(message), message);
}

export class FgaManager {
  constructor(private readonly catalog: OracleCatalog, private readonly storage: OracleStorage) {}

  add(request: FgaAddRequest): void {
    const schema = (request.objectSchema ?? request.currentSchema).toUpperCase();
    const name = request.objectName.toUpperCase();
    const policy = request.policyName.toUpperCase();
    const columns = this.objectColumns(schema, name);
    if (columns === null) throw failure(ORACLE_ERRORS.ORA_00942);
    if (this.find(schema, name, policy)) throw failure(ORACLE_ERRORS.ORA_28101);

    const types = this.statementTypes(request.statementTypes);
    const auditColumns = (request.auditColumn ?? '').split(',').map(c => c.trim().toUpperCase()).filter(c => c !== '');
    for (const column of auditColumns) if (!columns.includes(column)) throw failure(ORACLE_ERRORS.ORA_28140);
    const options = (request.auditColumnOpts ?? 'ANY_COLUMNS').toUpperCase().replace(/^DBMS_FGA\./, '');
    if (options !== 'ANY_COLUMNS' && options !== 'ALL_COLUMNS' && options !== '0' && options !== '1') {
      throw failure(ORACLE_ERRORS.ORA_28104, 'audit_column_opts');
    }
    this.catalog.addFgaPolicy({
      objectSchema: schema,
      objectName: name,
      policyOwner: (request.policyOwner ?? request.currentSchema).toUpperCase(),
      policyName: policy,
      policyText: request.auditCondition ?? '',
      enabled: request.enable,
      select: types.includes('SELECT'),
      insert: types.includes('INSERT'),
      update: types.includes('UPDATE'),
      delete: types.includes('DELETE'),
      columns: auditColumns,
      columnOptions: options === 'ALL_COLUMNS' || options === '1' ? 'ALL_COLUMNS' : 'ANY_COLUMNS',
      handlerSchema: request.handlerModule ? (request.handlerSchema ?? request.currentSchema).toUpperCase() : null,
      handlerModule: request.handlerModule ? request.handlerModule.toUpperCase() : null,
      auditTrail: this.auditTrail(request.auditTrail),
    });
  }

  drop(currentSchema: string, objectSchema: string | null, objectName: string, policyName: string): void {
    const target = this.require(currentSchema, objectSchema, objectName, policyName);
    this.catalog.dropFgaPolicy(target.objectSchema, target.objectName, target.policyName);
  }

  enable(currentSchema: string, objectSchema: string | null, objectName: string, policyName: string, enabled: boolean): void {
    this.require(currentSchema, objectSchema, objectName, policyName).enabled = enabled;
  }

  private require(currentSchema: string, objectSchema: string | null, objectName: string, policyName: string): FgaPolicy {
    const found = this.find((objectSchema ?? currentSchema).toUpperCase(), objectName.toUpperCase(), policyName.toUpperCase());
    if (!found) throw failure(ORACLE_ERRORS.ORA_28102);
    return found;
  }

  private find(schema: string, name: string, policy: string): FgaPolicy | undefined {
    return this.catalog.getFgaPolicies().find(p => p.objectSchema === schema && p.objectName === name && p.policyName === policy);
  }

  private objectColumns(schema: string, name: string): string[] | null {
    const table = this.storage.getTableMeta(schema, name);
    if (table) return table.columns.map(c => c.name.toUpperCase());
    const view = this.storage.getViewMeta?.(schema, name);
    if (view) return (view.columns ?? []).map(c => c.toUpperCase());
    return null;
  }

  private statementTypes(text: string | null): readonly string[] {
    const requested = (text ?? 'SELECT').split(',').map(t => t.trim().toUpperCase()).filter(t => t !== '');
    if (requested.length === 0 || requested.some(t => !(STATEMENT_TYPES as readonly string[]).includes(t))) {
      throw failure(ORACLE_ERRORS.ORA_28106, STATEMENT_TYPES_ARGUMENT);
    }
    return requested;
  }

  private auditTrail(text: string | null): 'DB' | 'DB+EXTENDED' | 'XML' | 'XML+EXTENDED' {
    const symbols = (text ?? 'DBMS_FGA.DB_EXTENDED').toUpperCase();
    const xml = /XML/.test(symbols);
    const extended = /EXTENDED/.test(symbols);
    if (xml) return extended ? 'XML+EXTENDED' : 'XML';
    return extended ? 'DB+EXTENDED' : 'DB';
  }
}
