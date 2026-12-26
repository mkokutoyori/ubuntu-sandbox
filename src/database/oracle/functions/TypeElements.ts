import type { CellValue } from '../../engine/storage/BaseStorage';
import { ORACLE_ERRORS, oracleErrorCode } from '../OracleConfig';
import { OracleError } from '../../engine/types/DatabaseError';
import { oracleFailure, oracleFailureAt } from '../OracleFailure';
import type { CollectionType, ObjectType, ObjectTypeAttribute, TypeRegistry } from '../metadata/TypeRegistry';
import { DateTimeValue } from '../plsql/DateTimeValue';
import { asTypeInstance, TypeInstance, typeInstanceCell } from './TypeInstance';

export class StoredElementRefusal extends OracleError {
  constructor(shown: OracleError, readonly whenStored: OracleError) {
    super(oracleErrorCode(shown.message), shown.message, shown.position);
  }
}

export interface ElementType {
  readonly name: string;
  readonly precision?: number;
  readonly scale?: number;
}

export interface GivenElement {
  readonly value: CellValue;
  readonly position?: number;
}

export interface ElementConversion {
  convert(value: CellValue, type: ElementType): CellValue;
  characterLength(value: CellValue): number;
  shown(value: CellValue, type: ElementType): CellValue;
}

export type UserType = { readonly form: 'object'; readonly type: ObjectType } | { readonly form: 'collection'; readonly type: CollectionType };

export function findUserType(registry: TypeRegistry, qualifiedName: string, currentSchema: string): UserType | undefined {
  const parts = qualifiedName.toUpperCase().split('.');
  if (parts.length > 2) return undefined;
  const name = parts[parts.length - 1];
  const owner = parts.length === 2 ? parts[0] : currentSchema.toUpperCase();
  const named = (type: { owner: string; typeName: string }): boolean => type.owner === owner && type.typeName === name;
  const object = registry.getObjectTypes().find(type => named(type) && !type.predefined && !type.incomplete && type.typeCode === 'OBJECT');
  if (object !== undefined) return { form: 'object', type: object };
  const collection = registry.getCollectionTypes().find(named);
  return collection === undefined ? undefined : { form: 'collection', type: collection };
}

export function elementTypeOf(collection: CollectionType): ElementType {
  return sizedType(collection.elemTypeName, collection);
}

export function sizedType(name: string, size: Pick<ObjectTypeAttribute, 'length' | 'precision' | 'scale'>): ElementType {
  const precision = size.length ?? size.precision;
  return { name, ...(precision === null ? {} : { precision }), ...(size.scale === null ? {} : { scale: size.scale }) };
}

const NUMERIC_TYPE = /^(?:NUMBER|INTEGER|INT|FLOAT|SMALLINT|DECIMAL|NUMERIC|DEC|REAL|BINARY_DOUBLE|BINARY_FLOAT)$/;
const VARYING_TEXT = /^(?:VARCHAR2?|NVARCHAR2)$/;
const FIXED_TEXT = /^N?CHAR$/;

export class TypeElements {
  constructor(private readonly registry: TypeRegistry, private readonly conversion: ElementConversion) {}

  instanceOf(user: UserType, given: readonly GivenElement[], constructorPosition?: number): CellValue {
    return user.form === 'object' ? this.objectOf(user.type, given, constructorPosition) : this.collectionOf(user.type, given, constructorPosition);
  }

  attributeValue(given: GivenElement, attribute: ObjectTypeAttribute, owner: string): CellValue {
    return this.element(given, sizedType(attribute.typeName, attribute), owner, ORACLE_ERRORS.ORA_01438);
  }

  private objectOf(type: ObjectType, given: readonly GivenElement[], constructorPosition?: number): CellValue {
    if (given.length !== type.attributes.length) throw oracleFailureAt(constructorPosition, ORACLE_ERRORS.ORA_02315);
    const values = given.map((element, index) => this.element(element, sizedType(type.attributes[index].typeName, type.attributes[index]), type.owner, ORACLE_ERRORS.ORA_01438));
    return typeInstanceCell(new TypeInstance(type.owner, type.typeName, 'OBJECT', type.attributes.map(attribute => attribute.name), values,
      values.map((value, index) => this.conversion.shown(value, sizedType(type.attributes[index].typeName, type.attributes[index])))));
  }

  private collectionOf(type: CollectionType, given: readonly GivenElement[], constructorPosition?: number): CellValue {
    if (type.collType === 'VARRAY' && type.upperBound !== null && given.length > type.upperBound) throw oracleFailureAt(constructorPosition, ORACLE_ERRORS.ORA_22909);
    const values = given.map(element => {
      if (type.collType === 'VARRAY') return this.element(element, elementTypeOf(type), type.owner, ORACLE_ERRORS.ORA_22814);
      try {
        return this.element(element, elementTypeOf(type), type.owner, ORACLE_ERRORS.ORA_22814);
      } catch (failure) {
        if (!(failure instanceof OracleError) || !NUMERIC_TYPE.test(type.elemTypeName)) throw failure;
        const code = oracleErrorCode(failure.message);
        if (code === oracleErrorCode(ORACLE_ERRORS.ORA_22814)) throw new StoredElementRefusal(failure, oracleFailure(ORACLE_ERRORS.ORA_01438));
        if (code === oracleErrorCode(ORACLE_ERRORS.ORA_01722)) throw new StoredElementRefusal(failure, oracleFailure(ORACLE_ERRORS.ORA_01722));
        throw failure;
      }
    });
    return typeInstanceCell(new TypeInstance(type.owner, type.typeName, type.collType === 'VARRAY' ? 'VARRAY' : 'NESTED TABLE', this.attributesOf(type), values,
      values.map(value => this.conversion.shown(value, elementTypeOf(type)))));
  }

  private attributesOf(type: CollectionType): readonly string[] {
    const element = findUserType(this.registry, type.elemTypeName, type.owner);
    return element?.form === 'object' ? element.type.attributes.map(attribute => attribute.name) : [];
  }

  private element(given: GivenElement, type: ElementType, owner: string, numberTooLarge: string): CellValue {
    const { value, position } = given;
    if (value === null || value === undefined) return null;
    if ((value as unknown) instanceof DateTimeValue) return (NUMERIC_TYPE.test(type.name) ? value : String(value)) as CellValue;
    const instance = asTypeInstance(value);
    const user = findUserType(this.registry, type.name, owner);
    if (user !== undefined) {
      if (instance === null) throw oracleFailureAt(position, ORACLE_ERRORS.ORA_00932, 'UDT', typeof value === 'number' ? 'NUMBER' : 'CHAR');
      if (instance.typeName !== user.type.typeName || instance.owner !== user.type.owner) throw mismatch(position, `${user.type.owner}.${user.type.typeName}`, instance);
      return value;
    }
    if (instance !== null) throw mismatch(position, NUMERIC_TYPE.test(type.name) ? 'NUMBER' : 'CHAR', instance);
    if (type.precision !== undefined && this.conversion.characterLength(value) > type.precision) {
      if (VARYING_TEXT.test(type.name)) throw oracleFailureAt(position, ORACLE_ERRORS.ORA_22814);
      if (FIXED_TEXT.test(type.name)) throw oracleFailureAt(position, ORACLE_ERRORS.ORA_01401);
    }
    try {
      return this.conversion.convert(value, type);
    } catch (failure) {
      if (!(failure instanceof OracleError) || failure.position !== undefined) throw failure;
      const code = oracleErrorCode(failure.message);
      if (code === oracleErrorCode(ORACLE_ERRORS.ORA_00902)) return value;
      throw code === oracleErrorCode(ORACLE_ERRORS.ORA_01438) ? oracleFailureAt(position, numberTooLarge) : new OracleError(code, failure.message, position);
    }
  }
}

function mismatch(position: number | undefined, expected: string, given: TypeInstance): Error {
  return oracleFailureAt(position, ORACLE_ERRORS.ORA_00932, expected, `${given.owner}.${given.typeName}`);
}
