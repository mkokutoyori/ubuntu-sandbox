import {
  argumentAccepts, argumentPlaceholder, quotedContent, type ArgumentSpec,
} from '../../../../../../cli/ArgumentTypes';
import { FortiMessages } from '../FortiMessages';
import {
  attributeArity, attributeMinimumArity, EMPTY_ENVIRONMENT,
  type FortiAttributeSpec, type FortiObjectView, type FortiRejection, type FortiSchemaEnvironment,
} from '../schema/types';
import { reservedCharacterHint, reservedCharacterIn } from '../schema/reservedCharacters';

export interface ValidationResult {
  readonly ok: boolean;
  readonly values: string[];
  readonly error: string;
}

export interface ReferenceResolver {
  (target: string, name: string): boolean;
}

const OK = (values: string[]): ValidationResult => ({ ok: true, values, error: '' });
const KO = (error: string): ValidationResult => ({ ok: false, values: [], error });

export class FortiValidator {
  constructor(
    private readonly resolve: ReferenceResolver,
    private readonly environment: FortiSchemaEnvironment = EMPTY_ENVIRONMENT,
  ) {}

  validate(spec: FortiAttributeSpec, raw: readonly string[], object?: FortiObjectView): ValidationResult {
    if (spec.readOnly) return KO(FortiMessages.readOnly(spec.name));
    if (spec.unimplemented) {
      const shape = this.validate({ ...spec, unimplemented: undefined }, raw, object);
      return shape.ok ? KO(FortiMessages.unimplemented(spec.name, spec.unimplemented)) : shape;
    }
    if (raw.length === 0) return KO(FortiMessages.incomplete(`a value for \`${spec.name}\``));
    if (spec.readsValues !== undefined) {
      const read = spec.readsValues(raw.map(quotedContent));
      return 'lines' in read ? KO(rejectionText(read, quotedContent(raw[0]))) : OK([...read]);
    }

    const refused = this.refusedValue(spec, raw);
    if (refused) return KO(refused);

    const arity = attributeArity(spec);
    const minimum = attributeMinimumArity(spec);
    if (spec.multiValue) return this.validateList(spec, raw, object);
    if (raw.length > arity) return KO(FortiMessages.parseError(quotedContent(raw[arity])));
    const cidr = arity === 2 && raw.length === 1 ? cidrPair(spec, raw[0]) : null;
    if (cidr !== null) return OK(cidr);
    if (raw.length < minimum) {
      return KO(FortiMessages.incomplete(
        `${minimum === arity ? arity : `${minimum} to ${arity}`} value(s) `
        + `for \`${spec.name}\`, ${raw.length} given`,
      ));
    }

    for (let index = 0; index < raw.length; index++) {
      const error = this.checkOne(spec, spec.parts[index], raw[index], raw, object);
      if (error) return KO(error);
    }
    return OK([...raw, ...(spec.completesWith ?? []).slice(raw.length - minimum)]);
  }

  private validateList(
    spec: FortiAttributeSpec, raw: readonly string[], object?: FortiObjectView,
  ): ValidationResult {
    for (const value of raw) {
      const error = this.checkOne(spec, spec.parts[0], value, [value], object);
      if (error) return KO(error);
    }
    return OK([...raw]);
  }

  private refusedValue(
    spec: FortiAttributeSpec, raw: readonly string[],
  ): string | null {
    if (spec.allowsReservedCharacters !== true) {
      for (const value of raw) {
        const character = reservedCharacterIn(quotedContent(value));
        if (character !== null) {
          return FortiMessages.valueError(
            quotedContent(value), reservedCharacterHint(character));
        }
      }
    }

    const refusals = spec.unimplementedValues;
    if (!refusals) return null;

    for (const value of raw) {
      const reason = refusals[quotedContent(value)];
      if (reason) return FortiMessages.unimplementedValue(spec.name, value, reason);
    }
    return null;
  }

  referenceResolves(attribute: FortiAttributeSpec, value: string): boolean {
    return attribute.referenceTo?.some(target => this.resolve(target, value)) ?? true;
  }

  private checkOne(
    attribute: FortiAttributeSpec, part: ArgumentSpec, value: string, all: readonly string[] = [value],
    object?: FortiObjectView,
  ): string | null {
    const bare = quotedContent(value);
    if (value === '""' && attribute.acceptsEmptyValue === true) return null;
    const rejection = attribute.rejects?.(bare, object, this.environment);
    if (rejection) return rejectionText(rejection, bare);
    if (attribute.maxLength !== undefined && bare.length > attribute.maxLength) {
      return FortiMessages.tooLong(bare, attribute.maxLength);
    }
    if (attribute.referenceTo && attribute.referenceExempts?.(bare) !== true) {
      if (attribute.referenceTo.some(target => this.resolve(target, bare))) return null;
      if (attribute.unknownReference !== undefined) return rejectionText(attribute.unknownReference, bare);
      const lead = attribute.unknownReferenceLead
        ?? (attribute.certificateReference === true ? (name: string) => `Invalid certificate name ${name}` : undefined);
      if (lead !== undefined) {
        return FortiMessages.valueDetail(`${lead(bare)}\nnode_check_object fail! for ${attribute.name} ${bare}`, bare, -651);
      }
      if (attribute.datasourceReference === true) return FortiMessages.valueDetail('entry not found in datasource', bare, -3);
      if (attribute.unknownReferenceCode !== undefined) {
        return FortiMessages.valueDetail(`node_check_object fail! for ${attribute.name} ${bare}`, bare, attribute.unknownReferenceCode);
      }
      if (attribute.unknownAddressText === true) return FortiMessages.unknownAddress(bare);
      return FortiMessages.unknownReference(attribute.name, bare, attribute.referenceTo[0], attribute.checkedName, attribute.checkedName !== undefined);
    }
    if (attribute.valueRefusal) {
      const refusal = attribute.valueRefusal(bare, this.environment);
      if (refusal !== null) return FortiMessages.valueError(bare, refusal);
    }
    if (attribute.acceptsValue) {
      if (attribute.acceptsValue(bare)) return null;
      return FortiMessages.valueError(
        bare, attribute.expectedValue ?? expected(part));
    }
    if (part.type === 'INT') {
      if (!/^\d+$/.test(bare)) return FortiMessages.invalidInteger(bare);
      const [low, high] = part.range ?? [0, Number.MAX_SAFE_INTEGER];
      const number = Number(bare);
      if (number < low || number > high) return FortiMessages.outOfRange(attribute.name, bare, low, high);
      return null;
    }
    if (part.type === 'ENUM') {
      if (argumentAccepts(part, value)) return null;
      if (attribute.datasourceReference === true) return FortiMessages.valueDetail('entry not found in datasource', bare, -3);
      return FortiMessages.parseError(bare, expected(part));
    }
    if (part.type === 'IP_ADDR') {
      if (argumentAccepts(part, value)) return null;
      return FortiMessages.invalidIp(quotedContent(all[all.length - 1]));
    }
    if (part.type === 'SUBNET_MASK') {
      if (attribute.anyNetmask === true ? dottedQuad(bare) : argumentAccepts(part, value)) return null;
      return dottedQuad(bare) ? FortiMessages.nonContiguousNetmask(bare) : FortiMessages.invalidNetmask(bare);
    }
    if (argumentAccepts(part, value)) return null;
    return FortiMessages.valueError(bare, expected(part));
  }
}

function rejectionText(rejection: FortiRejection, token: string): string {
  return FortiMessages.rejection(rejection.lines, rejection.token ?? token, rejection.code, rejection.compact === true, rejection.bare === true, rejection.inline === true);
}

function expected(part: ArgumentSpec): string {
  if (part.values && part.values.length > 0) {
    return `allowed values: ${part.values.map(v => v.keyword).join(', ')}.`;
  }
  if (part.range) return `expected ${argumentPlaceholder(part)} (minimum ${part.range[0]}, `
    + `maximum ${part.range[1]}).`;
  return `expected ${argumentPlaceholder(part)}.`;
}

function dottedQuad(text: string): boolean {
  const octets = text.split('.');
  return octets.length === 4 && octets.every(octet => /^\d{1,3}$/.test(octet) && Number(octet) <= 255);
}

function cidrPair(spec: FortiAttributeSpec, token: string): string[] | null {
  if (spec.parts[0]?.type !== 'IP_ADDR' || spec.parts[1]?.type !== 'SUBNET_MASK') return null;
  const match = /^(\d+\.\d+\.\d+\.\d+)\/(\d{1,2})$/.exec(quotedContent(token));
  if (match === null || !dottedQuad(match[1]) || Number(match[2]) > 32) return null;
  const length = Number(match[2]);
  const bits = length === 0 ? 0 : (0xffffffff << (32 - length)) >>> 0;
  return [match[1], [24, 16, 8, 0].map(shift => (bits >>> shift) & 255).join('.')];
}
