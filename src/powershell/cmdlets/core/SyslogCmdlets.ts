import type { ICmdlet } from '../ICmdlet';
import type { CmdletContext } from '../CmdletContext';
import type { PSValue } from '@/powershell/runtime/PSEnvironment';
import type { SyslogConnection } from '@/powershell/providers/PSProviders';
import { PSRuntimeError } from '@/powershell/runtime/PSRuntimeError';
import { psValueToString } from '@/powershell/runtime/PSExpansion';
import { EnumType } from '@/powershell/runtime/semantics/PSEnum';
import { castToNumeric } from '@/powershell/runtime/semantics/PSConvert';
import { rangeViolation } from '@/powershell/runtime/semantics/rangeViolation';
import {
  argumentTransformationMessage, argumentValidationMessage, INPUT_OBJECT_NOT_BOUND, missingMandatoryMessage, NULL_OR_EMPTY_ARGUMENT,
} from '@/powershell/runtime/semantics/ParameterBindingMessages';
import { formatDotNetDate } from '@/powershell/runtime/dotnetDateFormat';
import { machineDate, parseDateTime } from '@/powershell/runtime/dotnetDateTime';
import { frameNonTransparent, frameOctetCounted } from '@/network/syslog/codec/Framing';
import { priorityValue } from '@/network/syslog/codec/SyslogPriority';
import { AMBIGUOUS_PARAMETER_SET, notInSet } from '../cimCommon';

function enumeration(name: string, members: readonly string[]): EnumType {
  const type = new EnumType(name, 'int32', false);
  members.forEach((member, value) => type.add(member, value));
  return type;
}

const SYSLOG_FACILITY = enumeration('Syslog_Facility', [
  'kern', 'user', 'mail', 'daemon', 'auth', 'syslog', 'lpr', 'news', 'uucp', 'clock', 'authpriv', 'ftp', 'ntp',
  'logaudit', 'logalert', 'cron', 'local0', 'local1', 'local2', 'local3', 'local4', 'local5', 'local6', 'local7',
]);
const SYSLOG_SEVERITY = enumeration('Syslog_Severity', ['Emergency', 'Alert', 'Critical', 'Error', 'Warning', 'Notice', 'Informational', 'Debug']);
const SYSLOG_PROTOCOL = enumeration('Syslog_Protocol', ['UDP', 'TCP', 'TCPwithTLS']);
const FRAMING_METHODS = ['Octet-Counting', 'Non-Transparent-Framing', 'None'] as const;
type FramingMethod = typeof FRAMING_METHODS[number];

const RFC3164_MAX_LENGTH = 1024;
const RFC5424_MAX_LENGTH = 2048;
const DEFAULT_PORT = 514;
const INTERACTIVE_CALLER = 'PowerShell';
const RFC5424_TIMESTAMP = 'yyyy-MM-ddTHH:mm:ss.ffffffzzz';

const POSITIONAL_ORDER = [
  'Server', 'Message', 'Severity', 'Facility', 'Hostname', 'ApplicationName', 'Timestamp', 'Port', 'Transport',
  'ProcessID', 'MessageID', 'StructuredData', 'FramingMethod', 'SslProtocols',
] as const;
const BY_PROPERTY_NAME = [
  'Message', 'Severity', 'Facility', 'ApplicationName', 'Timestamp', 'Port', 'Transport', 'ProcessID', 'MessageID',
  'StructuredData', 'FramingMethod', 'SslProtocols', 'DoNotValidateTLSCertificate', 'RFC3164',
] as const;
const MANDATORY = ['Server', 'Message', 'Severity', 'Facility'] as const;
const RFC5424_ONLY = ['ProcessID', 'MessageID', 'StructuredData'] as const;
const PORT_ALIASES = ['port', 'udpport', 'tcpport'] as const;

const PARAMETER_BINDING = 'System.Management.Automation.ParameterBindingException';
const METHOD_INVOCATION = 'System.Management.Automation.MethodInvocationException';

class BindingFailure extends Error {}

function rethrownByModule(method: string, argumentCount: number, reason: string): PSRuntimeError {
  const failure = new PSRuntimeError(`Exception calling "${method}" with "${argumentCount}" argument(s): "${reason}"`, METHOD_INVOCATION);
  failure.thrownFromThrowStatement = true;
  return failure;
}

type Arguments = Map<string, PSValue>;

interface SyslogRecord {
  readonly message: string;
  readonly severity: number;
  readonly facility: number;
  readonly applicationName: string | null;
  readonly timestamp: Date;
  readonly processId: string;
  readonly messageId: string;
  readonly structuredData: string;
  readonly rfc3164: boolean;
}

function given(args: Arguments, parameter: string): PSValue | undefined {
  return args.get(parameter.toLowerCase());
}

function text(args: Arguments, parameter: string): string | undefined {
  const raw = given(args, parameter);
  if (raw === undefined) return undefined;
  const value = raw === null ? '' : psValueToString(raw);
  if (value === '') throw new BindingFailure(argumentValidationMessage(parameter, NULL_OR_EMPTY_ARGUMENT));
  return value;
}

function enumValue(args: Arguments, parameter: string, type: EnumType): number | undefined {
  const raw = given(args, parameter);
  if (raw === undefined) return undefined;
  if (raw === null || psValueToString(raw) === '') throw new BindingFailure(argumentValidationMessage(parameter, NULL_OR_EMPTY_ARGUMENT));
  try {
    return type.parse(psValueToString(raw)).numeric;
  } catch (error) {
    throw new BindingFailure(argumentTransformationMessage(parameter, (error as Error).message));
  }
}

function portValue(args: Arguments): number {
  const raw = given(args, 'Port');
  if (raw === undefined) return DEFAULT_PORT;
  let port: number;
  try {
    port = Number(castToNumeric('uint16', raw));
  } catch (error) {
    throw new BindingFailure(argumentTransformationMessage('Port', (error as Error).message));
  }
  const violation = rangeViolation(String(port), port, 1, 65535);
  if (violation !== null) throw new BindingFailure(argumentValidationMessage('Port', violation));
  return port;
}

function timestampValue(ctx: CmdletContext, args: Arguments): Date {
  const raw = given(args, 'Timestamp');
  if (raw === undefined) return machineDate(ctx.providers);
  if (raw instanceof Date) return raw;
  const shown = psValueToString(raw);
  const parsed = parseDateTime(shown, ctx.providers);
  if (parsed === null) {
    throw new BindingFailure(argumentTransformationMessage('Timestamp',
      `Cannot convert value "${shown}" to type "System.DateTime". Error: "String '${shown}' was not recognized as a valid DateTime."`));
  }
  return parsed;
}

function framingValue(args: Arguments): FramingMethod {
  const raw = text(args, 'FramingMethod');
  if (raw === undefined) return 'Octet-Counting';
  const method = FRAMING_METHODS.find(candidate => candidate.toLowerCase() === raw.toLowerCase());
  if (method === undefined) throw new BindingFailure(notInSet('FramingMethod', raw, FRAMING_METHODS));
  return method;
}

function switchValue(args: Arguments, parameter: string): boolean {
  const raw = given(args, parameter);
  return raw !== undefined && raw !== false && raw !== null;
}

function asciiEncoded(message: string): string {
  return [...message].map(character => (character.codePointAt(0) as number) < 0x80 ? character : '?').join('');
}

function rfc3164Timestamp(timestamp: Date): string {
  return formatDotNetDate(timestamp, timestamp.getDate() < 10 ? 'MMM  d HH:mm:ss' : 'MMM dd HH:mm:ss');
}

function fullSyslogMessage(record: SyslogRecord, hostname: string, applicationName: string): string {
  const priority = priorityValue(record.facility, record.severity);
  return record.rfc3164
    ? `<${priority}>${rfc3164Timestamp(record.timestamp)} ${hostname} ${applicationName} ${record.message}`
    : `<${priority}>1 ${formatDotNetDate(record.timestamp, RFC5424_TIMESTAMP)} ${hostname} ${applicationName} `
      + `${record.processId} ${record.messageId} ${record.structuredData} ${record.message}`;
}

function framed(message: string, method: FramingMethod): string {
  if (method === 'Octet-Counting') return frameOctetCounted(message);
  if (method === 'Non-Transparent-Framing') return frameNonTransparent(message);
  return message;
}

function framingVerbose(message: string, method: FramingMethod): string {
  if (method === 'Octet-Counting') return `Octet-Counting - Framed message is: ${message}`;
  if (method === 'Non-Transparent-Framing') return `Non-Transparent-Framing - Framed message is: ${message}`;
  return "No change to the message for framing type 'none'";
}

interface DetectedHostname {
  readonly value: string;
  readonly verbose: string;
}

function detectedHostname(ctx: CmdletContext, localAddress: string): DetectedHostname {
  const network = ctx.providers.network;
  const global = network?.ipGlobalProperties?.() ?? null;
  const address = network?.getIPAddresses().find(candidate => candidate.ipAddress === localAddress);
  const suffix = address === undefined ? ''
    : ctx.providers.dnsClient?.interfaces().find(row => row.interfaceIndex === address.ifIndex)?.connectionSpecificSuffix ?? '';
  const hostName = global?.hostName ?? null;
  if (suffix !== '') {
    const value = `${hostName ?? ''}.${suffix}`;
    return { value, verbose: `DNS Suffix is specified on the network adapter used for the connection, using FQDN ${value}` };
  }
  if (global !== null && global.domainName !== '') {
    const value = `${global.hostName}.${global.domainName}`;
    return { value, verbose: `The machine is joined to an Active Directory domain, or DNS suffix specified at host level, using FQDN: ${value}` };
  }
  if (address?.prefixOrigin === 'Manual') {
    return { value: localAddress, verbose: `A statically assigned IP was detected as the source for the route to ${localAddress}, so the static IP (${localAddress}) will be used as the HOSTNAME value.` };
  }
  if (hostName !== null) return { value: hostName, verbose: `The hostname (${hostName}) will be used as the HOSTNAME value.` };
  if (address?.prefixOrigin === 'Dhcp') {
    return { value: localAddress, verbose: `A dynamically assigned IP was detected as the source for the route to ${localAddress}, so the static IP (${localAddress}) will be used as the HOSTNAME value.` };
  }
  return { value: '', verbose: 'could not determine the hostname, returning null' };
}

function callerName(ctx: CmdletContext): string {
  const script = ctx.runtime.currentScriptPath();
  return script === null || script === '' ? INTERACTIVE_CALLER : script.slice(script.lastIndexOf('\\') + 1);
}

export class SendSyslogMessageCmdlet implements ICmdlet {
  readonly name = 'send-syslogmessage';
  readonly displayName = 'Send-SyslogMessage';
  readonly aliases = [] as const;
  readonly module = 'Posh-SYSLOG';
  readonly requiresInstalledModule = true;
  readonly parameters = [...POSITIONAL_ORDER, 'UDPPort', 'TCPPort', 'DoNotValidateTLSCertificate', 'RFC3164'] as const;
  readonly switchParameters = ['DoNotValidateTLSCertificate', 'RFC3164'] as const;
  readonly closedParameterSet = true;

  execute(ctx: CmdletContext): PSValue {
    try {
      this.run(ctx);
    } catch (error) {
      if (!(error instanceof BindingFailure)) throw error;
      const refused = new PSRuntimeError(error.message, PARAMETER_BINDING);
      refused.commandName = this.displayName;
      throw refused;
    }
    return null;
  }

  private commandLineArguments(ctx: CmdletContext): Arguments {
    const args: Arguments = new Map(Object.entries(ctx.named));
    for (const alias of PORT_ALIASES) {
      const value = args.get(alias);
      if (value === undefined || alias === 'port') continue;
      args.delete(alias);
      args.set('port', value);
    }
    const free = POSITIONAL_ORDER.filter(parameter => !args.has(parameter.toLowerCase())
      && !(switchValue(args, 'RFC3164') && (RFC5424_ONLY as readonly string[]).includes(parameter)));
    ctx.positional.forEach((value, index) => {
      const parameter = free[index];
      if (parameter === undefined) {
        throw new BindingFailure(`A positional parameter cannot be found that accepts argument '${psValueToString(value)}'.`);
      }
      args.set(parameter.toLowerCase(), value);
    });
    return args;
  }

  private pipelineArguments(ctx: CmdletContext, args: Arguments): Arguments[] {
    const input = ctx.pipeInput;
    if (input === undefined || input === null) return [args];
    const items = Array.isArray(input) ? input : [input];
    const bound: Arguments[] = [];
    for (const item of items) {
      if (item === null || typeof item !== 'object' || item instanceof Date) {
        ctx.emitError(`${this.displayName} : ${INPUT_OBJECT_NOT_BOUND}`);
        continue;
      }
      const merged: Arguments = new Map(args);
      for (const [property, value] of Object.entries(item as Record<string, PSValue>)) {
        const parameter = BY_PROPERTY_NAME.find(candidate => candidate.toLowerCase() === property.toLowerCase());
        if (parameter !== undefined && !merged.has(parameter.toLowerCase())) merged.set(parameter.toLowerCase(), value);
      }
      bound.push(merged);
    }
    return bound;
  }

  private record(ctx: CmdletContext, args: Arguments): SyslogRecord {
    const missing = MANDATORY.filter(parameter => !args.has(parameter.toLowerCase()));
    if (missing.length > 0) throw new BindingFailure(missingMandatoryMessage(missing));
    const rfc3164 = switchValue(args, 'RFC3164');
    if (rfc3164 && RFC5424_ONLY.some(parameter => args.has(parameter.toLowerCase()))) throw new BindingFailure(AMBIGUOUS_PARAMETER_SET);
    return {
      message: text(args, 'Message') as string,
      severity: enumValue(args, 'Severity', SYSLOG_SEVERITY) as number,
      facility: enumValue(args, 'Facility', SYSLOG_FACILITY) as number,
      applicationName: text(args, 'ApplicationName') ?? null,
      timestamp: timestampValue(ctx, args),
      processId: text(args, 'ProcessID') ?? psValueToString(ctx.runtime.getVariable('PID')),
      messageId: text(args, 'MessageID') ?? '-',
      structuredData: text(args, 'StructuredData') ?? '-',
      rfc3164,
    };
  }

  private run(ctx: CmdletContext): void {
    const args = this.commandLineArguments(ctx);
    const server = text(args, 'Server');
    const explicitHostname = text(args, 'Hostname');
    const port = portValue(args);
    const transport = enumValue(args, 'Transport', SYSLOG_PROTOCOL) ?? 0;
    const framing = framingValue(args);
    const items = this.pipelineArguments(ctx, args);
    if (server === undefined) throw new BindingFailure(missingMandatoryMessage(['Server']));
    if (transport === 2) {
      throw new BindingFailure(argumentValidationMessage('Transport', 'TCPwithTLS is not available: this machine has no SslStream client to wrap the TCP connection.'));
    }
    const records = items.map(item => this.record(ctx, item));
    const network = ctx.providers.network;
    if (network?.openSyslogConnection === undefined) throw new BindingFailure('The syslog client is not available on this device.');
    const udp = transport === 0;
    ctx.emitVerbose(udp ? 'Selected Transport is UDP' : 'Selected Transport is TCP');
    const opened = network.openSyslogConnection(server, port, udp ? 'udp' : 'tcp');
    if (!opened.ok) throw rethrownByModule('Connect', 2, (opened as { error: string }).error);
    const connection = opened as SyslogConnection;
    let hostname = explicitHostname;
    if (hostname === undefined) {
      ctx.emitVerbose('No Hostname value provided, Detecting correct HOSTNAME value...');
      const detected = detectedHostname(ctx, connection.localAddress);
      ctx.emitVerbose(detected.verbose);
      hostname = detected.value;
    }
    const caller = callerName(ctx);
    try {
      for (const record of records) this.sendRecord(ctx, connection, record, hostname, caller, udp ? null : framing, server);
    } catch (error) {
      ctx.emitVerbose(udp ? 'Cleaning up the UDP client object' : 'Cleaning up the TCP client object');
      connection.close();
      throw error;
    }
    this.endBlock(ctx, udp);
    connection.close();
  }

  private sendRecord(
    ctx: CmdletContext, connection: SyslogConnection, record: SyslogRecord, hostname: string, caller: string,
    framing: FramingMethod | null, server: string,
  ): void {
    ctx.emitVerbose(`Syslog Facility value is ${record.facility}, Severity value is ${record.severity}`);
    ctx.emitVerbose(`Priority (PRI) is ${priorityValue(record.facility, record.severity)}`);
    if (record.applicationName === null) ctx.emitVerbose(`No APP-NAME value was provided by caller, using previously detected value: ${caller}`);
    ctx.emitVerbose(record.rfc3164
      ? 'Using RFC 3164 message format. Maxmimum length of 1024 bytes (section 4.1)'
      : 'Using RFC 5424 message format. Maxmimum length of 2048 bytes.');
    let message = fullSyslogMessage(record, hostname, record.applicationName ?? caller);
    ctx.emitVerbose(`Message attempting to send is: ${message}`);
    const maxLength = record.rfc3164 ? RFC3164_MAX_LENGTH : RFC5424_MAX_LENGTH;
    if ([...message].length > maxLength) {
      message = message.substring(0, maxLength);
      ctx.emitVerbose(`Message was too long and was shortened to ${maxLength} characters`);
      ctx.emitVerbose(`Shortened message is: ${message}`);
    }
    let payload = asciiEncoded(message);
    if (framing !== null) {
      ctx.emitVerbose(`Framing method is: ${framing}`);
      ctx.emitVerbose(framingVerbose(message, framing));
      payload = framed(payload, framing);
    }
    ctx.emitVerbose(payload);
    if (!connection.send(Uint8Array.from(payload, character => character.charCodeAt(0)))) {
      throw rethrownByModule(framing === null ? 'Send' : 'Write', framing === null ? 2 : 3, `The network path to '${server}' is not reachable.`);
    }
  }

  private endBlock(ctx: CmdletContext, udp: boolean): void {
    if (udp) {
      ctx.emitVerbose('Cleaning up the UDP client object');
      return;
    }
    ctx.emitVerbose('Cleaning up the TCP writer object');
    ctx.emitVerbose('Cleaning up the TCP writer object');
    ctx.emitVerbose('Cleaning up the TCP stream object');
    ctx.emitVerbose('Cleaning up the TCP client object');
  }
}
