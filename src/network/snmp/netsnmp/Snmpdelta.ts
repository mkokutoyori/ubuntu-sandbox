import type { SnmpExchange } from '../SnmpManager';
import { formatObjectIdentifier, isExceptionValue } from './NetSnmpOutput';
import { netSnmpMibSearchPath, parseObjectIdentifier } from './NetSnmpOid';
import {
  netSnmpUsage, parseNetSnmpArguments, type NetSnmpApplication, type NetSnmpOutcome,
} from './NetSnmpArguments';
import { connectPeer, errorStatusText, exchangeFailureText, exchangeWith, type NetSnmpHost, type PeerConnection } from './NetSnmpClient';
import type { NetSnmpSessionOptions } from './NetSnmpArguments';

const SYS_UP_TIME = '1.3.6.1.2.1.1.3.0';
const MAX_ARGS = 256;

const SPECIFIC_USAGE: readonly string[] = [
  'snmpdelta specific options',
  '  -Cf\t\tDon\'t fix errors and retry the request.',
  '  -Cl\t\twrite configuration to file',
  '  -CF config\tload configuration from file',
  '  -Cp period\tspecifies the poll period',
  '  -CP peaks\treporting period in poll periods',
  '  -Cv vars/pkt\tnumber of variables per packet',
  '  -Ck\t\tkeep seconds in output time',
  '  -Cm\t\tshow max values',
  '  -CS\t\tlog to a sum file',
  '  -Cs\t\tshow timestamps',
  '  -Ct\t\tget timing from agent',
  '  -CT\t\tprint output in tabular form',
  '  -CL sumfile\tspecifies the sum file name',
];

const NOT_SIMULATED: Readonly<Record<string, string>> = {
  l: 'writing a log file per variable', F: 'reading the variables from a file', P: 'peak reporting',
  T: 'the tabular form', S: 'the sum file', L: 'the sum file name',
};

interface Tracked {
  readonly oid: string;
  readonly descriptor: string;
  value: number;
  time: number;
  max: number;
  type: string;
}

export interface SnmpdeltaSettings {
  period: number;
  deltat: boolean;
  timestamp: boolean;
  printMax: boolean;
  keepSeconds: boolean;
  doNotFix: boolean;
  perPacket: number;
}

export interface PollResult {
  readonly lines: readonly string[];
  readonly errors: readonly string[];
  readonly stop: boolean;
}

function atoi(text: string | undefined): number {
  const match = /^\s*[+-]?\d+/.exec(text ?? '');
  return match === null ? 0 : Number.parseInt(match[0], 10);
}

export class SnmpdeltaRun {
  private perPacket: number;
  private cursor = 0;

  constructor(
    private readonly connection: PeerConnection,
    private readonly options: NetSnmpSessionOptions,
    private readonly settings: SnmpdeltaSettings,
    private readonly tracked: Tracked[],
    private readonly peername: string,
  ) {
    this.perPacket = settings.perPacket;
  }

  get period(): number { return this.settings.period; }

  firstWaitSeconds(secondsIntoHour: number): number {
    const remaining = (3600 - secondsIntoHour) % this.period;
    return remaining === 0 ? this.period : remaining;
  }

  close(): void {
    this.connection.session.close();
  }

  async poll(stamp: () => string): Promise<PollResult> {
    const lines: string[] = [];
    const errors: string[] = [];
    const { deltat } = this.settings;
    const begin = this.cursor;
    const end = Math.min(this.tracked.length, begin + this.perPacket - (deltat ? 1 : 0));
    let asked = [...(deltat ? [SYS_UP_TIME] : []), ...this.tracked.slice(begin, end).map((entry) => entry.oid)];
    for (;;) {
      const answer: SnmpExchange = await exchangeWith(this.connection, this.options, 'get-request', asked);
      if (answer.kind === 'timeout') return { lines, errors: [...errors, `Timeout: No Response from ${this.peername}`], stop: true };
      if (answer.kind !== 'response') return { lines, errors: [...errors, `snmpdelta: ${exchangeFailureText(answer)}`], stop: true };
      const packet = answer.packet;
      if (packet.errorStatus === 'too-big') {
        this.perPacket = packet.errorIndex > 0 && packet.errorIndex <= this.perPacket
          ? packet.errorIndex - 1 : this.perPacket > 30 ? this.perPacket - 5 : this.perPacket - 1;
        if (this.perPacket <= 0) return { lines, errors, stop: true };
        return { lines, errors, stop: false };
      }
      if (packet.errorStatus !== 'no-error') {
        if (packet.errorIndex !== 0) {
          const failed = packet.varBindings[packet.errorIndex - 1];
          errors.push(`Failed object: ${failed ? formatObjectIdentifier(failed.oid, this.options.output) : ''}`);
          if (this.settings.doNotFix || asked.length <= 1 || packet.errorIndex > asked.length) return { lines, errors, stop: false };
          asked = asked.filter((_oid, index) => index !== packet.errorIndex - 1);
          continue;
        }
        errors.push(`Error in packet: ${errorStatusText(packet.errorStatus)}`);
        return { lines, errors, stop: true };
      }
      const bindings = packet.varBindings.slice();
      const label = this.settings.timestamp ? ` ${stamp()}` : '';
      let thisTime = 1;
      if (deltat) {
        const first = bindings.shift();
        if (first === undefined || isExceptionValue(first.value)) {
          errors.push('Missing variable in reply');
          return { lines, errors, stop: false };
        }
        thisTime = Number(first.value.value) >>> 0;
      }
      for (let index = begin; index < end; index++) {
        const entry = this.tracked[index];
        const binding = bindings.shift();
        if (binding === undefined || isExceptionValue(binding.value)) {
          errors.push('Missing variable in reply');
          break;
        }
        entry.type = binding.value.type;
        const current = Number(binding.value.value);
        const value = (current - entry.value) >>> 0;
        entry.value = current >>> 0;
        let deltaTime = thisTime - entry.time;
        if (deltaTime <= 0) deltaTime = 100;
        const lastTime = entry.time;
        entry.time = thisTime;
        if (lastTime === 0) continue;
        let shown: string;
        let printValue: number;
        if (deltat) {
          if (entry.type === 'counter64') {
            errors.push('time delta and table form not supported for counter64s');
            return { lines, errors, stop: true };
          }
          printValue = (value * 100) / deltaTime;
          shown = ` /sec: ${printValue.toFixed(2)}`;
        } else {
          printValue = value;
          shown = ` /${this.settings.period} sec: ${value}`;
        }
        let out = `${label} ${entry.descriptor}`.slice(1) + shown;
        if (this.settings.printMax) {
          if (printValue > entry.max) entry.max = printValue;
          out += `\t(Max: ${deltat ? entry.max.toFixed(2) : entry.max.toFixed(0)})`;
        }
        lines.push(out);
      }
      this.cursor = end >= this.tracked.length ? 0 : end;
      return { lines, errors, stop: false };
    }
  }
}

export async function startSnmpdelta(
  host: NetSnmpHost, argv: readonly string[],
): Promise<{ readonly run: SnmpdeltaRun } | { readonly outcome: NetSnmpOutcome }> {
  const settings: SnmpdeltaSettings = {
    period: 1, deltat: false, timestamp: false, printMax: false, keepSeconds: false, doNotFix: false, perPacket: 60,
  };
  const home = host.homeDirectory();
  const application: NetSnmpApplication = {
    name: 'snmpdelta', operandsUsage: ' oid [oid ...]', optionLetters: 'C', applicationUsage: SPECIFIC_USAGE,
    applicationOption: (_letter, flags, takeNext) => {
      for (const flag of flags) {
        if (flag === 'f') settings.doNotFix = !settings.doNotFix;
        else if (flag === 'p') settings.period = atoi(takeNext());
        else if (flag === 'v') settings.perPacket = atoi(takeNext());
        else if (flag === 't') settings.deltat = true;
        else if (flag === 's') settings.timestamp = true;
        else if (flag === 'm') settings.printMax = true;
        else if (flag === 'k') settings.keepSeconds = true;
        else if (NOT_SIMULATED[flag] !== undefined) return `snmpdelta: -C${flag} (${NOT_SIMULATED[flag]}) is not simulated`;
        else return `Bad -C options: ${flag}`;
      }
      return null;
    },
  };
  const parsed = parseNetSnmpArguments(argv, application, home);
  if (parsed.kind === 'finished') return { outcome: parsed.outcome };
  const { options, peername, operands } = parsed;
  const usage = (message: string | null): { outcome: NetSnmpOutcome } => {
    const text = netSnmpUsage(application, home).split('\n').slice(1).join('\n');
    const head = 'Usage: snmpdelta [-Cf] [-CF commandFile] [-Cl] [-CL SumFileName]\n\t[-Cs] [-Ck] [-Ct] [-CS] [-Cv vars/pkt] [-Cp period]\n\t[-CP peaks] [OPTIONS] AGENT oid [oid ...]';
    return { outcome: { stdout: '', stderr: [message, head, text].filter((part) => part !== null).join('\n'), exitCode: 1 } };
  };
  if (operands.length === 0) return usage(null);
  if (operands.length > MAX_ARGS) return { outcome: { stdout: '', stderr: `${operands[MAX_ARGS]}: Too many variables specified (max ${MAX_ARGS})`, exitCode: 1 } };
  if (settings.period <= 0) return { outcome: { stdout: '', stderr: 'snmpdelta: the poll period must be positive', exitCode: 1 } };
  if (settings.perPacket <= 0) return { outcome: { stdout: '', stderr: 'snmpdelta: the number of variables per packet must be positive', exitCode: 1 } };
  const stderr: string[] = [];
  const connection = await connectPeer(host, 'snmpdelta', options, peername, { error: (line) => stderr.push(line), log: (line) => stderr.push(line) });
  if (connection === null) return { outcome: { stdout: '', stderr: stderr.join('\n'), exitCode: 1 } };
  const mibSearchPath = netSnmpMibSearchPath(home);
  const tracked: Tracked[] = [];
  for (const name of operands) {
    const requested = parseObjectIdentifier(name, mibSearchPath);
    if (requested.kind === 'unknown') {
      connection.session.close();
      return { outcome: { stdout: '', stderr: requested.diagnostics.join('\n'), exitCode: 1 } };
    }
    const full = formatObjectIdentifier(requested.oid, options.output);
    tracked.push({ oid: requested.oid, descriptor: full.startsWith('.') ? full.slice(1) : full, value: 0, time: 0, max: 0, type: 'integer' });
  }
  return { run: new SnmpdeltaRun(connection, options, settings, tracked, peername) };
}
