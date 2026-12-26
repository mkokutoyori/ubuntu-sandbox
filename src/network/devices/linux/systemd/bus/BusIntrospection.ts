import { elementsOf } from './BusSignature';
import type { BusMember } from './BusVtable';

export interface IntrospectedInterface {
  readonly name: string;
  readonly members: readonly BusMember[];
}

const DOCTYPE = '<!DOCTYPE node PUBLIC "-//freedesktop//DTD D-BUS Object Introspection 1.0//EN"\n"http://www.freedesktop.org/standards/dbus/1.0/introspect.dtd">\n';
const DEFAULT_INTERFACES = ` <interface name="org.freedesktop.DBus.Peer">
  <method name="Ping"/>
  <method name="GetMachineId">
   <arg type="s" name="machine_uuid" direction="out"/>
  </method>
 </interface>
 <interface name="org.freedesktop.DBus.Introspectable">
  <method name="Introspect">
   <arg name="data" type="s" direction="out"/>
  </method>
 </interface>
 <interface name="org.freedesktop.DBus.Properties">
  <method name="Get">
   <arg name="interface" direction="in" type="s"/>
   <arg name="property" direction="in" type="s"/>
   <arg name="value" direction="out" type="v"/>
  </method>
  <method name="GetAll">
   <arg name="interface" direction="in" type="s"/>
   <arg name="properties" direction="out" type="a{sv}"/>
  </method>
  <method name="Set">
   <arg name="interface" direction="in" type="s"/>
   <arg name="property" direction="in" type="s"/>
   <arg name="value" direction="in" type="v"/>
  </method>
  <signal name="PropertiesChanged">
   <arg type="s" name="interface"/>
   <arg type="a{sv}" name="changed_properties"/>
   <arg type="as" name="invalidated_properties"/>
  </signal>
 </interface>
`;
const EMITS_CHANGED: Readonly<Record<BusMember['announced'], string | null>> = { const: 'const', 'emits-invalidation': 'invalidates', 'emits-change': null, no: 'false' };

const annotation = (name: string, value: string): string => `   <annotation name="${name}" value="${value}"/>\n`;

function annotations(member: BusMember): string {
  const emits = member.kind === 'property' ? EMITS_CHANGED[member.announced] : null;
  return [
    member.deprecated ? annotation('org.freedesktop.DBus.Deprecated', 'true') : '',
    member.kind === 'method' && member.noReply ? annotation('org.freedesktop.DBus.Method.NoReply', 'true') : '',
    member.kind === 'property' && member.explicit ? annotation('org.freedesktop.systemd1.Explicit', 'true') : '',
    emits === null ? '' : annotation('org.freedesktop.DBus.Property.EmitsChangedSignal', emits),
    (member.kind === 'method' || member.writable) && !member.unprivileged ? annotation('org.freedesktop.systemd1.Privileged', 'true') : '',
  ].join('');
}

function argumentLines(signature: string, names: readonly string[], direction: string | null): string {
  return elementsOf(signature).map((type, index) => (
    `   <arg type="${type}"${names[index] === undefined ? '' : ` name="${names[index]}"`}${direction === null ? '' : ` direction="${direction}"`}/>\n`)).join('');
}

function memberXml(member: BusMember): string {
  const { kind, name, signature, result, argumentNames } = member;
  if (kind === 'property') return `  <property name="${name}" type="${signature}" access="${member.writable ? 'readwrite' : 'read'}">\n${annotations(member)}  </property>\n`;
  const given = elementsOf(signature).length;
  const lines = kind === 'signal' ? argumentLines(signature, argumentNames, null)
    : argumentLines(signature, argumentNames, 'in') + argumentLines(result, argumentNames.slice(given), 'out');
  return `  <${kind} name="${name}">\n${lines}${annotations(member)}  </${kind}>\n`;
}

export function introspectionXml(interfaces: readonly IntrospectedInterface[], children: readonly string[]): string {
  const described = interfaces.map(({ name, members }) => ` <interface name="${name}">\n${members.map(memberXml).join('')} </interface>\n`);
  return `${DOCTYPE}<node>\n${DEFAULT_INTERFACES}${described.join('')}${children.map((child) => ` <node name="${child}"/>\n`).join('')}</node>\n`;
}
