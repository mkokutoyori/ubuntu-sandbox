import { whenReady, type Eventual } from '@/events/Eventual';
import { ACCESS_DENIED_ERROR, busError, invalidArgument, type BusError } from '../BusError';
import { introspectionXml } from './BusIntrospection';
import type { BusMember, BusVtable } from './BusVtable';
import { EMPTY_MESSAGE, message, type BusMessage, type BusValue, type BusVariant } from './BusValue';

const UNKNOWN_OBJECT = 'org.freedesktop.DBus.Error.UnknownObject';
const UNKNOWN_METHOD = 'org.freedesktop.DBus.Error.UnknownMethod';
const UNKNOWN_INTERFACE = 'org.freedesktop.DBus.Error.UnknownInterface';
const UNKNOWN_PROPERTY = 'org.freedesktop.DBus.Error.UnknownProperty';
const PROPERTY_READ_ONLY = 'org.freedesktop.DBus.Error.PropertyReadOnly';

export interface BusCaller {
  readonly uid: number;
  readonly interactive: boolean;
  readonly machineId: string;
}

export type BusAnswer = readonly BusValue[] | BusError;
export type BusMethod = (values: readonly BusValue[], caller: BusCaller) => Eventual<BusAnswer>;

export interface BusInterface {
  readonly name: string;
  readonly vtable: BusVtable;
  read(property: string): BusValue | undefined;
  readonly write?: Readonly<Record<string, (value: BusValue, caller: BusCaller) => BusError | null>>;
  readonly methods: Readonly<Record<string, BusMethod>>;
}

export interface BusService {
  readonly name: string;
  paths(): readonly string[];
  interfacesAt(path: string): readonly BusInterface[] | null;
}

export interface MethodCall {
  readonly path: string;
  readonly interface: string;
  readonly member: string;
  readonly message: BusMessage;
}

export const isBusError = (answer: object): answer is BusError => 'name' in answer && 'message' in answer;

export function servedMembers(served: BusInterface): readonly BusMember[] {
  return served.vtable.filter((member) => {
    if (member.hidden) return false;
    if (member.kind === 'method') return served.methods[member.name] !== undefined;
    return member.kind === 'signal' || served.read(member.name) !== undefined;
  });
}

function childrenOf(service: BusService, path: string): string[] {
  const prefix = path === '/' ? '/' : `${path}/`;
  return [...new Set(service.paths().filter((each) => each.startsWith(prefix) && each !== path).map((each) => each.slice(prefix.length).split('/')[0]))];
}

function propertiesOf(served: BusInterface): BusValue[] {
  return servedMembers(served).filter(({ kind }) => kind === 'property').map(({ name, signature }) => [name, { signature, value: served.read(name)! }]);
}

const denied = (interfaceName: string, member: string): BusError => busError(ACCESS_DENIED_ERROR, `Access to ${interfaceName}.${member}() not permitted.`);

function setProperty(interfaces: readonly BusInterface[], values: readonly BusValue[], caller: BusCaller): BusAnswer {
  const [interfaceName, name, given] = values as [string, string, BusVariant];
  const served = interfaces.find((each) => each.name === interfaceName);
  const member = served?.vtable.find((each) => each.kind === 'property' && each.name === name);
  if (served === undefined || member === undefined || served.read(name) === undefined) return busError(UNKNOWN_PROPERTY, `Unknown interface ${interfaceName} or property ${name}.`);
  const write = served.write?.[name];
  if (!member.writable || write === undefined) return busError(PROPERTY_READ_ONLY, `Property '${name}' is not writable.`);
  if (given.signature !== member.signature) return invalidArgument(`Incorrect parameters for property '${name}', expected '${member.signature}', got '${given.signature}'.`);
  if (!member.unprivileged && caller.uid !== 0) return denied(interfaceName, name);
  return write(given.value, caller) ?? [];
}

const PROPERTIES_SIGNATURES: Readonly<Record<string, string>> = { Get: 'ss', GetAll: 's', Set: 'ssv' };

function onProperties(interfaces: readonly BusInterface[], { member, message: { signature, values } }: MethodCall, caller: BusCaller): BusMessage | BusError {
  if (PROPERTIES_SIGNATURES[member] !== signature) return invalidArgument(member === 'GetAll' ? 'Expected interface parameter' : 'Expected interface and member parameters');
  const [interfaceName, name] = values as [string, string];
  if (member === 'Set') {
    const answer = setProperty(interfaces, values, caller);
    return isBusError(answer) ? answer : EMPTY_MESSAGE;
  }
  if (member === 'Get') {
    const served = interfaces.find((each) => each.name === interfaceName);
    const declared = served?.vtable.find((each) => each.kind === 'property' && each.name === name);
    const value = declared === undefined ? undefined : served!.read(name);
    return value === undefined ? busError(UNKNOWN_PROPERTY, `Unknown interface ${interfaceName} or property ${name}.`) : message('v', { signature: declared!.signature, value });
  }
  const wanted = interfaces.filter((each) => interfaceName === '' || each.name === interfaceName);
  if (wanted.length === 0 && !/^(|org\.freedesktop\.DBus\.(Properties|Peer|Introspectable))$/.test(interfaceName)) return busError(UNKNOWN_INTERFACE, `Unknown interface '${interfaceName}'.`);
  return message('a{sv}', wanted.flatMap(propertiesOf));
}

export function callMethod(service: BusService, call: MethodCall, caller: BusCaller): Eventual<BusMessage | BusError> {
  const { path, member } = call;
  const children = childrenOf(service, path);
  const own = service.interfacesAt(path);
  if (call.interface === 'org.freedesktop.DBus.Peer') {
    if (member === 'Ping') return EMPTY_MESSAGE;
    if (member === 'GetMachineId') return message('s', caller.machineId);
    return busError(UNKNOWN_METHOD, `Unknown method '${member}' on interface '${call.interface}'.`);
  }
  if (own === null && children.length === 0 && path !== '/') return busError(UNKNOWN_OBJECT, `Unknown object '${path}'.`);
  const interfaces = own ?? [];
  if (call.interface === 'org.freedesktop.DBus.Introspectable' && member === 'Introspect') {
    return call.message.signature === '' ? message('s', introspectionXml(interfaces.map((each) => ({ name: each.name, members: servedMembers(each) })), children)) : invalidArgument('Expected no parameters');
  }
  if (call.interface === 'org.freedesktop.DBus.Properties' && PROPERTIES_SIGNATURES[member] !== undefined) return onProperties(interfaces, call, caller);
  const served = interfaces.find((each) => each.name === call.interface);
  const method = served?.methods[member];
  const declared = served?.vtable.find((each) => each.kind === 'method' && each.name === member);
  if (method === undefined || declared === undefined) return busError(UNKNOWN_METHOD, `Unknown method ${member} or interface ${call.interface}.`);
  if (!declared.unprivileged && caller.uid !== 0) return denied(call.interface, member);
  const { signature, values } = call.message;
  if (signature !== declared.signature) return invalidArgument(`Invalid arguments '${signature}' to call ${call.interface}.${member}(), expecting '${declared.signature}'.`);
  return whenReady(method(values, caller), (answer) => (isBusError(answer) ? answer : { signature: declared.result, values: answer }));
}
