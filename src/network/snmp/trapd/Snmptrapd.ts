import { IPAddress } from '../../core/types';
import type { DialAddress } from '../../tcp/dial';
import { ipFamilyOf, type IpFamily } from '../../tcp/TcpStack';
import { readPeerHost, scopedAddress } from '../Endpoint';
import { parsePeer } from '../netsnmp/NetSnmpClient';
import { verdictOn } from '../SnmpSource';
import type { SnmpClientSocket } from '../SnmpClientSession';
import { oidStartsWith, UDP_PORT_SNMP_TRAP, v, vb, type SnmpMessage, type SnmpPacket } from '../types';
import { OID_SNMP_TRAP_OID } from '../SnmpNotification';
import { oidInMibView } from '../mibView';
import { routeLog } from '../LogRouter';
import type { SnmpV3Message } from '../v3/SnmpV3Message';
import { levelReaches } from '../v3/UsmEngine';
import { UsmReceiver } from '../v3/UsmReceiver';
import {
  asVersion2, dispatchTrapOid, receivedNotification,
  type NotificationEndpoints, type NotificationPrincipal, type ReceivedNotification,
} from './ReceivedNotification';
import {
  formatPlainTrap, formatTrap, type CalendarFields, type TrapFormatContext,
} from './TrapFormat';
import {
  type AuthCommunityRule, type AuthType, type TrapdConfig, type TrapHandle, type ViewReference,
} from './TrapdConfig';

export const LOG_PRIORITY = { err: 3, warning: 4, info: 6 } as const;

const SYSLOG_V1_FORMAT = '%a: %W Trap (%q) Uptime: %#T%#v\n';
const SYSLOG_V23_FORMAT = '%B [%b]: Trap %#v\n';
const PRINT_V23_FORMAT = '%.4y-%.2m-%.2l %.2h:%.2j:%.2k %B [%b]:\n%v\n';
const EXECUTE_FORMAT = '%B\n%b\n%V\n%v\n';
const OID_SNMP_TRAP_ADDRESS_ROOT = '1.3.6.1.6.3.18.1.3';

export interface TrapdHost {
  nowMs(): number;
  localFields(epochMs: number): CalendarFields;
  reverseName(address: DialAddress): string | null;
  logSyslog(priority: number, facility: string, text: string): void;
  terminal(stream: 'stdout' | 'stderr', text: string): void;
  appendFile(path: string, text: string): boolean;
  runCommand(command: string, input: string): void;
  resolveHost(name: string, family: IpFamily): DialAddress | null;
  forward(destination: DialAddress, port: number, message: SnmpMessage, socket: SnmpClientSocket): boolean;
}

export interface TrapdBehaviour {
  readonly numericAddresses: boolean;
  readonly syslogHandler: boolean;
}

export interface TrapdOutcome {
  readonly response: SnmpPacket | null;
}

type Rights = ReadonlySet<AuthType>;

const EVERYTHING: Rights = new Set<AuthType>(['log', 'execute', 'net']);

function arcsOf(oid: string): number[] {
  return oid === '' ? [] : oid.split('.').map(Number);
}

function matchesHandle(handle: TrapHandle, trapOid: string): boolean {
  if (!handle.tree) return handle.oid === trapOid;
  return oidStartsWith(trapOid, handle.oid);
}

export class SnmptrapdEngine {
  private readonly receiver: UsmReceiver;

  constructor(
    private readonly config: TrapdConfig,
    private readonly host: TrapdHost,
    private readonly behaviour: TrapdBehaviour,
  ) {
    this.receiver = new UsmReceiver(config.users);
  }

  receiveSecured(message: SnmpV3Message, endpoints: NotificationEndpoints): TrapdOutcome {
    const opened = this.receiver.open(message);
    return opened === null ? { response: null } : this.receive(opened.pdu, endpoints, opened.principal);
  }

  receive(message: SnmpMessage, endpoints: NotificationEndpoints, principal?: NotificationPrincipal): TrapdOutcome {
    const notification = receivedNotification(message, endpoints, principal);
    if (notification === null) return { response: null };
    const rights = this.authorize(notification);
    if (rights === null) return { response: null };
    if (rights.has('log')) this.logNotification(notification);
    this.runHandlers(notification, rights);
    return { response: notification.command === 'inform' ? informResponse(message) : null };
  }

  emit(priority: number, text: string): void {
    routeLog(this.config.logDestinations, this.host, priority, text);
  }

  private authorize(notification: ReceivedNotification): Rights | null {
    if (this.config.authorizationDisabled) return EVERYTHING;
    if (this.config.authRules.length === 0 && this.config.authUserRules.length === 0) {
      this.emit(LOG_PRIORITY.warning, 'No access configuration - dropping trap.\n');
      return null;
    }
    const converted = asVersion2(notification);
    const identifier = converted.variables.find((binding) => binding.oid === OID_SNMP_TRAP_OID);
    if (identifier === undefined || identifier.value.type !== 'object-id') {
      this.emit(LOG_PRIORITY.err, "Can't determine trap identifier; refusing to authorize it\n");
      return null;
    }
    const trapOid = arcsOf(String(identifier.value.value));
    const granted = new Set<AuthType>();
    const deciding = notification.principal === undefined ? this.decidingRule(notification) : undefined;
    if (deciding !== undefined && (deciding.version === 'any' || deciding.version === notification.version) && this.viewContains(deciding.view, trapOid)) {
      for (const type of deciding.types) granted.add(type);
    }
    const { principal } = notification;
    for (const rule of principal === undefined ? [] : this.config.authUserRules) {
      if (rule.user !== principal?.user || !levelReaches(principal.level, rule.minimumLevel)) continue;
      if (!this.viewContains(rule.view, trapOid)) continue;
      for (const type of rule.types) granted.add(type);
    }
    return granted.size === 0 ? null : granted;
  }

  private decidingRule({ community, source }: ReceivedNotification): AuthCommunityRule | undefined {
    const rule = this.config.authRules.find((each) => each.community === community && verdictOn(each.sources, source) !== 'unmatched');
    return rule !== undefined && verdictOn(rule.sources, source) === 'admitted' ? rule : undefined;
  }

  private viewContains(view: ViewReference, trapOid: readonly number[]): boolean {
    if (view.kind === 'subtree') {
      const prefix = arcsOf(view.oid);
      return prefix.length <= trapOid.length && prefix.every((arc, index) => arc === trapOid[index]);
    }
    return oidInMibView(trapOid.join('.'), this.config.views.get(view.name) ?? []);
  }

  private formatContext(output = this.config.output): TrapFormatContext {
    return {
      nowMs: this.host.nowMs(),
      localFields: (epochMs) => this.host.localFields(epochMs),
      numericAddresses: this.behaviour.numericAddresses,
      reverseName: (address) => this.host.reverseName(address),
      output,
    };
  }

  private logNotification(notification: ReceivedNotification): void {
    const formats = this.config.formats;
    const context = this.formatContext();
    if (this.behaviour.syslogHandler) {
      if (this.config.syslogDisabled) return;
      const format = notification.command === 'trap'
        ? formats.syslogV1 ?? SYSLOG_V1_FORMAT
        : formats.syslogV2 ?? SYSLOG_V23_FORMAT;
      this.emit(LOG_PRIORITY.warning, formatTrap(format, notification, context));
      return;
    }
    const authenticationFailure = notification.command === 'trap' && notification.trapType === 4;
    if (authenticationFailure && this.config.ignoreAuthFailure) return;
    if (notification.command === 'trap') {
      this.emit(LOG_PRIORITY.info, formats.printV1 !== null
        ? formatTrap(formats.printV1, notification, context)
        : formatPlainTrap(notification, context));
      return;
    }
    this.emit(LOG_PRIORITY.info, formatTrap(formats.printV2 ?? PRINT_V23_FORMAT, notification, context));
  }

  private runHandlers(notification: ReceivedNotification, rights: Rights): void {
    const trapOid = dispatchTrapOid(notification);
    if (trapOid === null) {
      this.emit(LOG_PRIORITY.err, 'Cannot find TrapOID in TRAP2 PDU\n');
      return;
    }
    const first = this.config.handlesSpecific.find((handle) => matchesHandle(handle, trapOid));
    const handles = first === undefined
      ? this.config.handlesDefault
      : this.config.handlesSpecific.filter((handle) => handle.oid === first.oid);
    for (const handle of handles) {
      if (handle.kind === 'forward') {
        if (rights.has('net') && notification.principal === undefined) this.forward(handle, notification);
      } else if (rights.has('execute')) this.execute(handle, notification);
    }
  }

  private forward(handle: TrapHandle, notification: ReceivedNotification): void {
    const peer = parsePeer(handle.command.includes(':') ? handle.command : `${handle.command}:${UDP_PORT_SNMP_TRAP}`);
    if (peer.kind !== 'udp') return;
    const [destination] = peer.families.map((family) => this.peerAddress(peer.host, family)).filter((address) => address !== null);
    if (destination === undefined) return;
    let message = notification.original;
    if (this.config.addForwarderInfo) {
      const extended = this.withForwarderInfo(notification);
      if (extended === null) return;
      message = extended;
    }
    this.host.forward(destination, peer.port.value, message, { family: ipFamilyOf(destination.toString()), iface: peer.iface });
  }

  private peerAddress(text: string, family: IpFamily): DialAddress | null {
    const read = readPeerHost(text, family);
    if (read.kind !== 'name') return read.kind === 'address' ? read.address : null;
    return scopedAddress(this.host.resolveHost(read.name, family), read.scope);
  }

  private withForwarderInfo(notification: ReceivedNotification): SnmpMessage | null {
    const message = notification.original;
    if (!(notification.source instanceof IPAddress)) return message;
    let last = -1;
    for (const binding of message.varBindings) {
      if (!oidStartsWith(binding.oid, OID_SNMP_TRAP_ADDRESS_ROOT) || binding.oid === OID_SNMP_TRAP_ADDRESS_ROOT) continue;
      const index = Number(binding.oid.slice(binding.oid.lastIndexOf('.') + 1));
      if (index > last) last = index;
      const value = String(binding.value.value);
      if (value === notification.local.toString()) {
        this.emit(LOG_PRIORITY.err, `Forwarding loop detected, OID .${OID_SNMP_TRAP_ADDRESS_ROOT}.${index} already has this forwarder's IP address=${notification.local}, not forwarding this trap\n`);
        return null;
      }
      if (value === notification.source.toString()) {
        this.emit(LOG_PRIORITY.err, `Forwarding loop detected, OID .${OID_SNMP_TRAP_ADDRESS_ROOT}.${index} already has the sender's IP address=${notification.source}, not forwarding this trap\n`);
        return null;
      }
    }
    return { ...message, varBindings: [...message.varBindings, vb(`${OID_SNMP_TRAP_ADDRESS_ROOT}.${last + 1}`, v('ipv4', notification.source.toString()))] };
  }

  private execute(handle: TrapHandle, notification: ReceivedNotification): void {
    if (handle.command === '') return;
    const converted = asVersion2(notification);
    const context = this.formatContext({ ...this.config.output, quickPrint: true });
    const formats = this.config.formats;
    let input: string;
    if (handle.format !== null && handle.format !== '') input = formatTrap(handle.format, converted, context);
    else if (notification.command === 'trap' && formats.executeV1 !== null) input = formatTrap(formats.executeV1, notification, context);
    else if (notification.command !== 'trap' && formats.executeV2 !== null) input = formatTrap(formats.executeV2, notification, context);
    else input = formatTrap(EXECUTE_FORMAT, converted, context);
    this.host.runCommand(handle.command, input);
  }
}

function informResponse(message: SnmpMessage): SnmpPacket | null {
  if (message.pduType === 'trap-v1') return null;
  return { ...message, pduType: 'get-response', errorStatus: 'no-error', errorIndex: 0 };
}
