import { PSNumber, type NumericKind } from './PSNumber';
import { conversionFailure, type PSConversionError } from './PSConvert';

export class EnumType {
  private readonly byName = new Map<string, PSEnumValue>();
  private readonly ordered: PSEnumValue[] = [];

  constructor(
    readonly name: string,
    readonly underlying: NumericKind,
    readonly flags: boolean,
    readonly fullName: string = name,
  ) {}

  add(memberName: string, value: number): PSEnumValue {
    const member = new PSEnumValue(this, memberName, value);
    this.byName.set(memberName.toLowerCase(), member);
    this.ordered.push(member);
    return member;
  }

  members(): readonly PSEnumValue[] {
    return this.ordered;
  }

  names(): string[] {
    return this.ordered.map(member => member.memberName as string);
  }

  member(name: string): PSEnumValue | undefined {
    return this.byName.get(name.toLowerCase());
  }

  fromNumber(value: number): PSEnumValue {
    const exact = this.ordered.find(member => member.numeric === value);
    return exact ?? new PSEnumValue(this, null, value);
  }

  parse(text: string): PSEnumValue {
    const parts = text.split(',').map(part => part.trim());
    if (parts.length > 1 && !this.flags) throw this.unmatched(text);
    let combined = 0;
    for (const part of parts) {
      const known = this.member(part);
      if (known !== undefined) {
        combined |= known.numeric;
      } else if (/^-?\d+$/.test(part)) {
        combined |= Number(part);
      } else {
        throw this.unmatched(part);
      }
    }
    return this.fromNumber(parts.length === 1 && /^-?\d+$/.test(parts[0]) ? Number(parts[0]) : combined);
  }

  private unmatched(text: string): PSConversionError {
    return conversionFailure(text, this.fullName, `Unable to match the identifier name ${text} to a valid enumerator name. Specify one of the following enumerator names and try again:\n${this.names().join(', ')}`);
  }
}

export class PSEnumValue extends PSNumber {
  constructor(
    readonly definition: EnumType,
    readonly memberName: string | null,
    readonly numeric: number,
  ) {
    super(definition.underlying === 'int32' ? 'int32' : definition.underlying, numeric);
  }

  toString(): string {
    if (this.memberName !== null) return this.memberName;
    if (!this.definition.flags || this.numeric === 0) return String(this.numeric);
    let remaining = this.numeric;
    const names: string[] = [];
    for (const member of this.definition.members()) {
      if (member.numeric !== 0 && (remaining & member.numeric) === member.numeric) {
        names.push(member.memberName as string);
        remaining &= ~member.numeric;
      }
    }
    return remaining === 0 && names.length > 0 ? names.join(', ') : String(this.numeric);
  }
}

export function enumMember(value: PSEnumValue, member: string): unknown {
  switch (member) {
    case 'value__': return value.numeric;
    case 'hasflag': return (flag: unknown) => (value.numeric & Number(flag)) === Number(flag);
    case 'tostring': return () => value.toString();
    case 'equals': return (other: unknown) => other instanceof PSEnumValue && other.definition === value.definition && other.numeric === value.numeric;
    case 'gethashcode': return () => value.numeric;
    default: return undefined;
  }
}

const BUILTIN_ENUMS: ReadonlyArray<{ name: string; fullName: string; flags: boolean; underlying?: NumericKind; members: ReadonlyArray<readonly [string, number]> }> = [
  {
    name: 'StringComparison', fullName: 'System.StringComparison', flags: false,
    members: [['CurrentCulture', 0], ['CurrentCultureIgnoreCase', 1], ['InvariantCulture', 2], ['InvariantCultureIgnoreCase', 3], ['Ordinal', 4], ['OrdinalIgnoreCase', 5]],
  },
  {
    name: 'StringSplitOptions', fullName: 'System.StringSplitOptions', flags: true,
    members: [['None', 0], ['RemoveEmptyEntries', 1], ['TrimEntries', 2]],
  },
  {
    name: 'ServiceControllerStatus', fullName: 'System.ServiceProcess.ServiceControllerStatus', flags: false,
    members: [['Stopped', 1], ['StartPending', 2], ['StopPending', 3], ['Running', 4], ['ContinuePending', 5], ['PausePending', 6], ['Paused', 7]],
  },
  {
    name: 'ServiceStartMode', fullName: 'System.ServiceProcess.ServiceStartMode', flags: false,
    members: [['Boot', 0], ['System', 1], ['Automatic', 2], ['Manual', 3], ['Disabled', 4]],
  },
  {
    name: 'DayOfWeek', fullName: 'System.DayOfWeek', flags: false,
    members: [['Sunday', 0], ['Monday', 1], ['Tuesday', 2], ['Wednesday', 3], ['Thursday', 4], ['Friday', 5], ['Saturday', 6]],
  },
  {
    name: 'SplitOptions', fullName: 'System.Management.Automation.SplitOptions', flags: true,
    members: [['SimpleMatch', 1], ['RegexMatch', 2], ['CultureInvariant', 4], ['IgnorePatternWhitespace', 8], ['Multiline', 16], ['Singleline', 32], ['IgnoreCase', 64], ['ExplicitCapture', 128]],
  },
  {
    name: 'AceFlags', fullName: 'System.Security.AccessControl.AceFlags', flags: true, underlying: 'byte',
    members: [['None', 0], ['ObjectInherit', 1], ['ContainerInherit', 2], ['NoPropagateInherit', 4], ['InheritOnly', 8], ['Inherited', 16], ['SuccessfulAccess', 64], ['FailedAccess', 128]],
  },
  {
    name: 'ActionPreference', fullName: 'System.Management.Automation.ActionPreference', flags: false,
    members: [['SilentlyContinue', 0], ['Stop', 1], ['Continue', 2], ['Inquire', 3], ['Ignore', 4], ['Suspend', 5], ['Break', 6]],
  },
  {
    name: 'ErrorCategory', fullName: 'System.Management.Automation.ErrorCategory', flags: false,
    members: [['NotSpecified', 0], ['OpenError', 1], ['CloseError', 2], ['DeviceError', 3], ['DeadlockDetected', 4], ['InvalidArgument', 5], ['InvalidData', 6], ['InvalidOperation', 7], ['InvalidResult', 8], ['InvalidType', 9], ['MetadataError', 10], ['NotImplemented', 11], ['NotInstalled', 12], ['ObjectNotFound', 13], ['OperationStopped', 14], ['OperationTimeout', 15], ['SyntaxError', 16], ['ParserError', 17], ['PermissionDenied', 18], ['ResourceBusy', 19], ['ResourceExists', 20], ['ResourceUnavailable', 21], ['ReadError', 22], ['WriteError', 23], ['FromStdErr', 24], ['SecurityError', 25], ['ProtocolError', 26], ['ConnectionError', 27], ['AuthenticationError', 28], ['LimitsExceeded', 29], ['QuotaExceeded', 30], ['NotEnabled', 31]],
  },
  {
    name: 'JsonDateKind', fullName: 'Microsoft.PowerShell.Commands.JsonDateKind', flags: false,
    members: [['Default', 0], ['Local', 1], ['Utc', 2], ['Offset', 3], ['String', 4]],
  },
  {
    name: 'ConfirmImpact', fullName: 'System.Management.Automation.ConfirmImpact', flags: false,
    members: [['None', 0], ['Low', 1], ['Medium', 2], ['High', 3]],
  },
  {
    name: 'CommandTypes', fullName: 'System.Management.Automation.CommandTypes', flags: true,
    members: [['Alias', 1], ['Function', 2], ['Filter', 4], ['Cmdlet', 8], ['ExternalScript', 16], ['Application', 32], ['Script', 64], ['Configuration', 256], ['All', 511]],
  },
  {
    name: 'ExecutionPolicy', fullName: 'Microsoft.PowerShell.ExecutionPolicy', flags: false,
    members: [['Unrestricted', 0], ['RemoteSigned', 1], ['AllSigned', 2], ['Restricted', 3], ['Bypass', 4], ['Undefined', 5], ['Default', 3]],
  },
  {
    name: 'ExecutionPolicyScope', fullName: 'Microsoft.PowerShell.ExecutionPolicyScope', flags: false,
    members: [['Process', 0], ['CurrentUser', 1], ['LocalMachine', 2], ['UserPolicy', 3], ['MachinePolicy', 4]],
  },
];

const BUILTIN_ENUM_TYPES = builtinEnumTypes();

export function builtinEnumValue(typeName: string, memberName: string): PSEnumValue {
  const type = BUILTIN_ENUM_TYPES.get(typeName.toLowerCase());
  const member = type?.member(memberName);
  if (member === undefined) throw new Error(`${typeName} has no member ${memberName}`);
  return member;
}

export function parseBuiltinEnum(typeName: string, text: string): PSEnumValue {
  const type = BUILTIN_ENUM_TYPES.get(typeName.toLowerCase());
  if (type === undefined) throw new Error(`${typeName} is not a built-in enumeration`);
  return type.parse(text);
}

function builtinEnumTypes(): ReadonlyMap<string, EnumType> {
  const registry = new Map<string, EnumType>();
  for (const definition of BUILTIN_ENUMS) {
    const type = new EnumType(definition.name, definition.underlying ?? 'int32', definition.flags, definition.fullName);
    for (const [name, value] of definition.members) type.add(name, value);
    registry.set(definition.name.toLowerCase(), type);
    registry.set(definition.fullName.toLowerCase(), type);
  }
  return registry;
}

export function builtinEnums(): Map<string, EnumType> {
  return new Map(BUILTIN_ENUM_TYPES);
}
