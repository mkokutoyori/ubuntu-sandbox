import { decodeCommand } from '@/network/ftp/replies';
import { decodeEpsvReplyArgument, decodeEprtArgument } from '@/network/ftp/DataChannel';
import type { StreamInspector, StreamRuling } from '../../../../session/StreamInspection';
import type { FlowDirection } from '../../../../session/TcpStateMachine';
import type { FtpFacts } from './FtpCriteria';
import { EntryWatch, type FtpInspectMap } from './InspectPolicy';
import { between, type InspectorContext } from './InspectorContext';
import { LineRewriter, withoutEnding } from './LineRewriter';

const RECOGNIZED = new Set([
  'ABOR', 'ACCT', 'ADAT', 'ALLO', 'APPE', 'AUTH', 'CCC', 'CDUP', 'CONF', 'CWD', 'DELE', 'ENC', 'EPRT', 'EPSV', 'FEAT', 'HELP', 'LANG', 'LIST', 'MDTM', 'MIC', 'MKD', 'MLSD', 'MLST', 'MODE',
  'NLST', 'NOOP', 'OPTS', 'PASS', 'PASV', 'PBSZ', 'PORT', 'PROT', 'PWD', 'QUIT', 'REIN', 'REST', 'RETR', 'RMD', 'RNFR', 'RNTO', 'SITE', 'SIZE', 'SMNT', 'STAT', 'STOR', 'STOU', 'STRU', 'SYST',
  'TYPE', 'USER', 'XCUP', 'XCWD', 'XMKD', 'XPWD', 'XRMD',
]);
const FILE_COMMANDS = new Set(['APPE', 'DELE', 'MKD', 'RETR', 'RMD', 'RNFR', 'RNTO', 'SIZE', 'MDTM', 'STOR', 'STOU']);
const TRANSFERS: Readonly<Record<string, string>> = { RETR: 'Retrieved', STOR: 'Stored', STOU: 'Stored', APPE: 'Stored' };
const ADDRESS_COMMAS = 5;
const LAST_RESERVED_PORT = 1024;
const LONGEST_TAIL = 8;
const NEGOTIATION = /^\D*(?:\d+,){4}(\d+),(\d+)([^]*)$/;
const NEGOTIATION_IN_ERROR = /^[45]\d\d.*(?:227 |PORT ).*\d+(?:,\d+){5}/i;
const REPLY_START = /^(\d{3})([ -])/;

const DROPPED: StreamRuling = Object.freeze({ kind: 'close', resets: false });

export class FtpInspector implements StreamInspector {
  private readonly ways: Readonly<Record<FlowDirection, LineRewriter>> = { c2s: new LineRewriter(), s2c: new LineRewriter() };
  private readonly facts: FtpFacts = {};
  private readonly watch: EntryWatch<FtpFacts>;
  private outstanding?: string;
  private greeted = false;
  private sealed = false;

  constructor(private readonly context: InspectorContext, private readonly strict: boolean, private readonly map: FtpInspectMap | undefined) {
    this.watch = new EntryWatch<FtpFacts>(map?.entries ?? [], context.classes);
  }

  inspect(direction: FlowDirection, payload: string): StreamRuling {
    if (this.sealed) return { kind: 'pass', payload };
    return direction === 'c2s' ? this.requested(payload) : this.ways.s2c.rewrite(payload, (line, complete) => this.answered(line, complete));
  }

  private requested(payload: string): StreamRuling {
    if (this.strict) {
      if (!payload.endsWith('\r\n') || payload.indexOf('\n') !== payload.length - 1) return DROPPED;
      if (this.outstanding !== undefined || !this.greeted) return { kind: 'withhold' };
    }
    return this.ways.c2s.rewrite(payload, (line, complete) => (complete ? this.command(line) ?? line : line));
  }

  private command(line: string): StreamRuling | undefined {
    const typed = decodeCommand(withoutEnding(line));
    if (typed === null) return undefined;
    const { verb, argument } = typed;
    if (this.strict) {
      if (!RECOGNIZED.has(verb) && !/^\d/.test(verb)) this.context.log('303004', `FTP ${verb} command unsupported - failed strict inspection, terminating connection ${between(this.context.ends, 'c2s')}`);
      if (!RECOGNIZED.has(verb) || (verb === 'PORT' && !this.negotiates(argument ?? '')) || (verb === 'EPRT' && (decodeEprtArgument(argument ?? '')?.port ?? 0) < LAST_RESERVED_PORT)) return DROPPED;
    }
    this.outstanding = verb;
    if (verb === 'USER') this.facts.user = argument;
    this.facts.command = { verb, ...(FILE_COMMANDS.has(verb) && argument !== undefined ? { file: argument } : {}) };
    this.watch.rewind();
    return this.settle('c2s');
  }

  private negotiates(text: string): boolean {
    const [, high, low, tail = ''] = NEGOTIATION.exec(text) ?? [];
    return text.split(',').length - 1 === ADDRESS_COMMAS && high !== undefined && Number(high) * 256 + Number(low) >= LAST_RESERVED_PORT && tail.length <= LONGEST_TAIL;
  }

  private answered(line: string, complete: boolean): string | StreamRuling {
    if (this.strict && complete && this.spoofed(withoutEnding(line))) return DROPPED;
    const shown = this.masked(line);
    if (!complete) return shown;
    const [, code, separator] = REPLY_START.exec(line) ?? [];
    if (!this.greeted) {
      if (code !== undefined && separator === ' ') this.greeted = true;
      this.facts.server = `${this.facts.server ?? ''}${withoutEnding(line)}`;
      return (this.greeted ? this.settle('s2c') : undefined) ?? shown;
    }
    if (separator !== ' ' || code.startsWith('1')) return shown;
    this.completed(code);
    return shown;
  }

  private spoofed(line: string): boolean {
    if (/^PORT /i.test(line) || NEGOTIATION_IN_ERROR.test(line)) return true;
    if (line.startsWith('227 ')) return !this.negotiates(line.slice(4));
    const extended = line.startsWith('229 ') ? decodeEpsvReplyArgument(line.slice(4)) : null;
    return extended !== null && extended < LAST_RESERVED_PORT;
  }

  private masked(line: string): string {
    if (!this.strict) return line;
    const hides = this.greeted ? this.outstanding === 'SYST' && line.startsWith('215') && (this.map?.parameters.masksSystem ?? true) : this.map?.parameters.masksBanner === true;
    return hides ? `${line.slice(0, 4)}${line.slice(4).replace(/[^\r\n]/g, 'X')}` : line;
  }

  private completed(code: string): void {
    const { command, user = '' } = this.facts;
    const action = command === undefined || this.outstanding !== command.verb || !code.startsWith('2') ? undefined : TRANSFERS[command.verb];
    if (action !== undefined) {
      this.context.log('303002', `FTP connection from ${this.context.ends.client.socket} to ${this.context.ends.server.socket}, user ${user} ${action} file ${command?.file ?? ''}`.trimEnd());
    }
    if (this.outstanding === 'AUTH' && code === '234') this.sealed = true;
    this.outstanding = undefined;
  }

  private settle(direction: FlowDirection): StreamRuling | undefined {
    for (let hit = this.watch.next(this.facts); hit !== undefined; hit = this.watch.next(this.facts)) {
      this.context.tally.met(hit);
      const { action } = hit.entry;
      if (action?.closes === undefined) continue;
      if (action.logs === true) this.context.log('303005', `Strict FTP inspection matched ${hit.matched} in policy-map ${this.map!.name}, Reset Connection ${between(this.context.ends, direction)}`);
      return { kind: 'close', resets: true };
    }
    return undefined;
  }
}
