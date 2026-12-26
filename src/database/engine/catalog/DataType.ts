/**
 * SQL data type descriptors.
 *
 * The base types are shared across dialects. Each dialect extends
 * with vendor-specific types (e.g., Oracle's VARCHAR2, NUMBER).
 */

export type SQLBaseType =
  // Numeric
  | 'INTEGER' | 'SMALLINT' | 'BIGINT'
  | 'NUMERIC' | 'DECIMAL'
  | 'FLOAT' | 'DOUBLE' | 'REAL'
  // Character
  | 'CHAR' | 'VARCHAR'
  // Date/Time
  | 'DATE' | 'TIMESTAMP' | 'TIMESTAMP_TZ'
  | 'INTERVAL_YM' | 'INTERVAL_DS'
  // Binary
  | 'BLOB' | 'CLOB' | 'RAW'
  // Boolean (SQL standard, Oracle 21c+)
  | 'BOOLEAN'
  // Special
  | 'ROWID' | 'NULL' | 'XMLTYPE';

/** Oracle-specific type names that map to base types. */
export type OracleTypeName =
  | 'NUMBER' | 'VARCHAR2' | 'NVARCHAR2' | 'CHAR' | 'NCHAR'
  | 'DATE' | 'TIMESTAMP' | 'TIMESTAMP WITH TIME ZONE' | 'TIMESTAMP WITH LOCAL TIME ZONE'
  | 'INTERVAL YEAR TO MONTH' | 'INTERVAL DAY TO SECOND'
  | 'CLOB' | 'NCLOB' | 'BLOB' | 'BFILE' | 'RAW' | 'LONG' | 'LONG RAW'
  | 'BINARY_FLOAT' | 'BINARY_DOUBLE'
  | 'BOOLEAN' | 'ROWID' | 'UROWID' | 'XMLTYPE';

/**
 * Column data type descriptor with precision/scale.
 */
export interface ColumnDataType {
  /** Canonical type name (dialect-specific) */
  name: string;
  /** Base SQL type for internal operations */
  baseType: SQLBaseType;
  /** Precision (total digits for NUMBER, max length for CHAR/VARCHAR2) */
  precision?: number;
  /** Scale (decimal digits for NUMBER) */
  scale?: number;
  charSemantics?: boolean;
  displayWidth?: number;
  /** Whether this type allows NULL values */
  nullable: boolean;
}

/**
 * Create an Oracle NUMBER type descriptor.
 */
export function oracleNumber(precision?: number, scale?: number): ColumnDataType {
  return { name: 'NUMBER', baseType: 'NUMERIC', precision, scale, nullable: true };
}

/**
 * Create an Oracle VARCHAR2 type descriptor.
 */
export function oracleVarchar2(maxLength: number): ColumnDataType {
  return { name: 'VARCHAR2', baseType: 'VARCHAR', precision: maxLength, nullable: true };
}

/**
 * Create an Oracle CHAR type descriptor.
 */
export function oracleChar(length: number = 1): ColumnDataType {
  return { name: 'CHAR', baseType: 'CHAR', precision: length, nullable: true };
}

/**
 * Create an Oracle DATE type descriptor.
 */
export function oracleDate(): ColumnDataType {
  return { name: 'DATE', baseType: 'DATE', nullable: true };
}

/**
 * Create an Oracle TIMESTAMP type descriptor.
 */
export function oracleTimestamp(fractionalSeconds: number = 6): ColumnDataType {
  return { name: 'TIMESTAMP', baseType: 'TIMESTAMP', precision: fractionalSeconds, nullable: true };
}

/**
 * Create an Oracle CLOB type descriptor.
 */
export function oracleClob(): ColumnDataType {
  return { name: 'CLOB', baseType: 'CLOB', nullable: true };
}

/**
 * Create an Oracle BLOB type descriptor.
 */
export function oracleBlob(): ColumnDataType {
  return { name: 'BLOB', baseType: 'BLOB', nullable: true };
}

/**
 * Map Oracle type name string to a ColumnDataType.
 */
export function parseOracleType(typeName: string, precision?: number, scale?: number, lengthUnit?: string): ColumnDataType {
  const type = parseOracleBaseType(typeName, precision, scale);
  return lengthUnit === 'CHAR' && /^(VARCHAR2|CHAR)$/.test(type.name) ? { ...type, charSemantics: true } : type;
}

function parseOracleBaseType(typeName: string, precision?: number, scale?: number): ColumnDataType {
  const upper = typeName.toUpperCase().trim();
  switch (upper) {
    case 'NUMBER':
      return oracleNumber(precision, scale);
    case 'NUMERIC':
    case 'DECIMAL':
    case 'DEC':
      return oracleNumber(precision, scale ?? 0);
    case 'VARCHAR2':
      return oracleVarchar2(precision ?? 4000);
    case 'NVARCHAR2':
      return { ...oracleVarchar2(precision ?? 4000), name: 'NVARCHAR2' };
    case 'CHAR':
      return oracleChar(precision ?? 1);
    case 'NCHAR':
      return { ...oracleChar(precision ?? 1), name: 'NCHAR' };
    case 'DATE':
      return oracleDate();
    case 'TIMESTAMP':
      return oracleTimestamp(precision ?? 6);
    case 'TIMESTAMP WITH TIME ZONE':
    case 'TIMESTAMP WITH LOCAL TIME ZONE':
      return { ...oracleTimestamp(precision ?? 6), name: upper };
    case 'INTERVAL YEAR TO MONTH':
      return { name: `INTERVAL YEAR(${precision ?? 2}) TO MONTH`, baseType: 'VARCHAR', precision: 4000, nullable: true };
    case 'INTERVAL DAY TO SECOND':
      return { name: `INTERVAL DAY(${precision ?? 2}) TO SECOND(${scale ?? 6})`, baseType: 'VARCHAR', precision: 4000, nullable: true };
    case 'CLOB':
      return oracleClob();
    case 'NCLOB':
      return { ...oracleClob(), name: 'NCLOB' };
    case 'BLOB':
    case 'BFILE':
      return oracleBlob();
    case 'XMLTYPE':
      return { name: 'XMLTYPE', baseType: 'XMLTYPE', nullable: true };
    case 'RAW':
      return { name: 'RAW', baseType: 'RAW', precision: precision ?? 2000, nullable: true };
    case 'BINARY_FLOAT':
      return { name: 'BINARY_FLOAT', baseType: 'FLOAT', nullable: true };
    case 'BINARY_DOUBLE':
      return { name: 'BINARY_DOUBLE', baseType: 'DOUBLE', nullable: true };
    case 'BOOLEAN':
      return { name: 'BOOLEAN', baseType: 'BOOLEAN', nullable: true };
    case 'ROWID':
    case 'UROWID':
      return { name: upper, baseType: 'ROWID', nullable: true };
    case 'INTEGER':
    case 'INT':
    case 'SMALLINT':
      return oracleNumber(undefined, 0);
    case 'DOUBLE PRECISION':
      return { name: 'FLOAT', baseType: 'FLOAT', precision: 126, nullable: true };
    case 'REAL':
      return { name: 'FLOAT', baseType: 'FLOAT', precision: 63, nullable: true };
    case 'FLOAT':
      return { name: 'FLOAT', baseType: 'FLOAT', precision: precision ?? 126, nullable: true };
    case 'LONG':
      return { name: 'LONG', baseType: 'CLOB', nullable: true };
    case 'VARCHAR':
      return { name: upper, baseType: 'VARCHAR', precision: 4000, nullable: true };
    default:
      return { name: upper, baseType: 'VARCHAR', nullable: true };
  }
}

export function isCharacterType(type: ColumnDataType): boolean {
  return type.baseType === 'VARCHAR' || type.baseType === 'CHAR';
}
