import { parseMailFromArgument, parseRcptToArgument } from '@/network/smtp/envelope';
import { parseMailFromExtensionParams } from '@/network/smtp/extensions';
import { domainOf } from '@/network/smtp/relay';
import type { StreamInspector, StreamRuling } from '../../../../session/StreamInspection';
import type { FlowDirection } from '../../../../session/TcpStateMachine';
import type { EsmtpFacts, MeasuredPart } from './EsmtpCriteria';
import { decideLine } from './InspectCriteria';
import { EntryWatch, renderSubject, type EsmtpInspectMap, type InspectAction, type InspectEntry } from './InspectPolicy';
import { between, type InspectorContext } from './InspectorContext';
import { LineRewriter, withoutEnding } from './LineRewriter';
import { MimeObserver } from './MimeObserver';

const SUPPORTED = new Set(['AUTH', 'DATA', 'EHLO', 'ETRN', 'HELO', 'HELP', 'MAIL', 'NOOP', 'QUIT', 'RCPT', 'RSET', 'SAML', 'SEND', 'SOML', 'STARTTLS', 'VRFY']);
const SHORTEST_COMMAND = 4;
const SPECIAL = /[|`\0]/;
const LETTER_A = 65;
const LETTERS = 26;
const SECOND = 1000;

const DONE: Readonly<Record<NonNullable<InspectAction['closes']>, string>> = { 'drop-connection': 'Dropped connection for', reset: 'Reset connection for' };

type Phase = 'commands' | 'answer' | 'message' | 'encrypted';

interface Verdict { readonly close?: StreamRuling; readonly masks: boolean }

class Message {
  readonly header = { length: 0, longest: 0, settled: false, destinations: 0 };
  readonly body: MeasuredPart = { length: 0, longest: 0, settled: false };
  readonly mime = new MimeObserver();

  constructor(readonly watch: EntryWatch<EsmtpFacts>) {}
}

export class EsmtpInspector implements StreamInspector {
  private readonly ways: Readonly<Record<FlowDirection, LineRewriter>> = { c2s: new LineRewriter(), s2c: new LineRewriter() };
  private readonly watch: EntryWatch<EsmtpFacts>;
  private readonly awaiting: string[] = [];
  private readonly paced = new Map<InspectEntry, number[]>();
  private phase: Phase = 'commands';
  private greeted = false;
  private greetedClient = false;
  private hidden = 0;
  private lineMasked = false;
  private recipients = 0;
  private refused = 0;
  private sender = '';
  private declared?: number;
  private message?: Message;

  constructor(private readonly context: InspectorContext, private readonly map: EsmtpInspectMap) { this.watch = this.newWatch(); }

  inspect(direction: FlowDirection, payload: string): StreamRuling {
    if (this.phase === 'encrypted') return { kind: 'pass', payload };
    if (direction === 's2c') return this.ways.s2c.rewrite(payload, (line, complete) => this.reply(line, complete));
    if (this.phase === 'commands' && !this.withinRates(payload)) return { kind: 'withhold' };
    return this.ways.c2s.rewrite(payload, (line, complete) => this.request(line, complete));
  }

  private newWatch(): EntryWatch<EsmtpFacts> { return new EntryWatch<EsmtpFacts>(this.map.entries, this.context.classes); }

  private request(line: string, complete: boolean): string | StreamRuling {
    if (this.phase === 'message') return this.content(line, complete) ?? line;
    if (this.phase === 'answer') {
      if (complete) this.phase = 'commands';
      return line;
    }
    return this.command(line, complete);
  }

  private withinRates(payload: string): boolean {
    const limited = this.map.entries.filter(({ action, subject }) => action?.rate !== undefined && subject.kind === 'match');
    if (limited.length === 0) return true;
    const typed = `${this.ways.c2s.unfinished}${payload}`.split('\n').slice(0, -1).map((line) => /^[^\s]*/.exec(line)![0].toUpperCase());
    const now = this.context.now();
    const counted = limited.map((entry) => {
      const verbs = typed.filter((verb) => entry.subject.kind === 'match' && decideLine(entry.subject.line, { command: { verb, length: verb.length, complete: true } } as unknown) === true);
      const recent = (this.paced.get(entry) ?? []).filter((at) => now - at < SECOND);
      return { entry, recent: [...recent, ...verbs.map(() => now)], added: verbs.length };
    });
    if (counted.some(({ entry, recent, added }) => added > 0 && recent.length > entry.action!.rate!)) return false;
    for (const { entry, recent } of counted) this.paced.set(entry, recent);
    return true;
  }

  private command(line: string, complete: boolean): string | StreamRuling {
    const word = /^[^\s]*/.exec(line)![0];
    if (complete && word.length < SHORTEST_COMMAND) return '';
    const verb = word.length < line.length ? word.toUpperCase() : undefined;
    const verdict = this.judge('c2s', this.watch, { command: { verb, length: line.length, complete } });
    if (verdict.close !== undefined) return verdict.close;
    if (verdict.masks || (verb !== undefined && (!SUPPORTED.has(verb) || (verb === 'STARTTLS' && !this.map.parameters.allowsTls)))) this.lineMasked = true;
    const masked = this.lineMasked;
    const shown = masked ? `${'X'.repeat(word.length)}${line.slice(word.length)}` : line;
    if (!complete) return shown;
    this.watch.rewind();
    this.lineMasked = false;
    if (masked) { this.awaiting.push(''); return shown; }
    this.awaiting.push(verb!);
    const argument = withoutEnding(line).slice(word.length + 1);
    if (verb === 'EHLO') { this.greetedClient = false; this.hidden = 0; }
    if (verb === 'RSET') this.forgetEnvelope();
    if (verb === 'MAIL') return this.addressed(shown, parseMailFromArgument(argument), (address) => this.sentBy(address, argument));
    if (verb === 'RCPT') return this.addressed(shown, parseRcptToArgument(argument), (address) => this.sentTo(address));
    return shown;
  }

  private forgetEnvelope(): void {
    this.recipients = 0;
    this.refused = 0;
    this.sender = '';
    this.declared = undefined;
  }

  private addressed(line: string, address: string | null, then: (address: string) => StreamRuling | undefined): string | StreamRuling {
    if (address === null) return line;
    const { special } = this.map.parameters;
    if (special !== undefined && SPECIAL.test(address)) {
      if (special.logs === true) this.reportSpecial(special, address);
      if (special.closes !== undefined) return { kind: 'close', resets: false };
    }
    const ruling = then(address);
    if (ruling !== undefined) return ruling;
    if (!address.includes('|')) return line;
    this.context.log('108002', `SMTP replaced |: out ${this.context.ends.outer} in ${this.context.ends.inner} data: ${withoutEnding(line)}`);
    return line.replace(address, address.replaceAll('|', ' '));
  }

  private reportSpecial(action: InspectAction, address: string): void {
    const where = between(this.context.ends, 'c2s');
    if (action.closes !== undefined) this.context.log('108003', `Terminating ESMTP connection; malicious pattern detected in the mail address ${where}. Mail Address:${address}`);
    else this.context.log('108005', `ESMTP Parameter:Received ESMTP Request ${where}; special-character: malicious pattern detected in the mail address`);
  }

  private sentBy(address: string, argument: string): StreamRuling | undefined {
    this.forgetEnvelope();
    this.sender = address;
    this.declared = parseMailFromExtensionParams(argument).size;
    return this.judge('c2s', this.newWatch(), { sender: address }).close;
  }

  private sentTo(address: string): StreamRuling | undefined {
    this.recipients++;
    const { relay } = this.map.parameters;
    if (relay !== undefined && this.sender !== '' && [address, this.sender].every((each) => domainOf(each).toLowerCase() !== relay.domain.toLowerCase())) {
      const ruling = this.act('c2s', relay.action, 'ESMTP Parameter', 'mail-relay: No Mail Relay allowed');
      if (ruling !== undefined) return ruling;
    }
    return this.judge('c2s', this.newWatch(), { recipients: this.recipients }).close;
  }

  private content(line: string, complete: boolean): StreamRuling | undefined {
    const message = this.message ??= new Message(this.newWatch());
    const { header, body } = message;
    const text = withoutEnding(line);
    if (complete && text === '.') return this.delivered(message);
    const part = header.settled ? body : header;
    const before = part.length;
    part.longest = Math.max(part.longest, text.length);
    part.length += line.length;
    if (part === header && complete && /^to\s*:/i.test(text)) header.destinations++;
    if (part === header && complete && text === '') header.settled = true;
    const mime = complete ? message.mime.observe(line) : undefined;
    const close = this.judge('c2s', message.watch, { header, ...(header.settled ? { body } : {}) }).close
      ?? (mime === undefined ? undefined : this.judge('c2s', this.newWatch(), { mime }).close);
    if (!complete) part.length = before;
    return close;
  }

  private delivered(message: Message): StreamRuling | undefined {
    const { header, body, watch } = message;
    header.settled = true;
    body.settled = true;
    const { close } = this.judge('c2s', watch, { header, body });
    const size = header.length + body.length;
    if (this.declared !== undefined && size > this.declared) this.context.log('108006', `Detected ESMTP size violation ${between(this.context.ends, 'c2s')}; declared size is: ${this.declared}, actual size is ${size}`);
    this.message = undefined;
    this.phase = 'commands';
    this.awaiting.push('.');
    return close;
  }

  private reply(line: string, complete: boolean): string | StreamRuling {
    if (!this.greeted) {
      if (complete && line[3] === ' ') this.greeted = true;
      if (!this.map.parameters.masksBanner) return line;
      if (complete && this.greeted) this.context.tally.banners++;
      return `${line.slice(0, 4)}${line.slice(4).replace(/[^20\r\n]/g, '*')}`;
    }
    const [asked] = this.awaiting;
    const shown = asked === 'EHLO' && line.startsWith('250') ? this.capability(line, complete) : line;
    if (typeof shown !== 'string' || !complete || line[3] !== ' ') return shown;
    return this.settled(asked, Number(line.slice(0, 3))) ?? shown;
  }

  private capability(line: string, complete: boolean): string | StreamRuling {
    if (!this.greetedClient) {
      if (complete) this.greetedClient = true;
      return line;
    }
    if (!complete) return line;
    const offered = withoutEnding(line).slice(4);
    const parameter = offered.split(/[ =]/)[0].toUpperCase();
    if (parameter === 'STARTTLS') return this.map.parameters.allowsTls ? line : this.obscured(line, offered);
    const { close, masks } = this.judge('s2c', this.newWatch(), { parameter });
    return close ?? (masks ? this.obscured(line, offered) : line);
  }

  private obscured(line: string, offered: string): string {
    const letter = String.fromCharCode(LETTER_A + (this.hidden++ % LETTERS));
    return `${line.slice(0, 4)}${'X'.repeat(Math.max(0, offered.length - 1))}${letter}${line.slice(4 + offered.length)}`;
  }

  private settled(asked: string | undefined, code: number): StreamRuling | undefined {
    if (asked === 'AUTH' && code === 334) { this.phase = 'answer'; return undefined; }
    this.awaiting.shift();
    if (asked === 'DATA' && code === 354) this.phase = 'message';
    if (asked === 'STARTTLS' && code === 220) {
      this.phase = 'encrypted';
      const { client, server } = this.context.ends;
      if (this.map.parameters.logsTls) this.context.log('108007', `TLS started on ESMTP session between client ${client.socket} and server ${server.socket}`);
    }
    if (asked !== 'RCPT' || code < 500) return undefined;
    this.refused++;
    return this.judge('s2c', this.newWatch(), { refusedRecipients: this.refused }).close;
  }

  private judge(direction: FlowDirection, watch: EntryWatch<EsmtpFacts>, facts: EsmtpFacts): Verdict {
    let masks = false;
    for (let hit = watch.next(facts); hit !== undefined; hit = watch.next(facts)) {
      const { entry } = hit;
      this.context.tally.met(hit);
      if (entry.action === undefined) continue;
      if (entry.action.masks === true) masks = true;
      const close = this.act(direction, entry.action, 'ESMTP Classification', `matched Class ${entry.id}: ${renderSubject(entry.subject)}`);
      if (close !== undefined) return { close, masks };
    }
    return { masks };
  }

  private act(direction: FlowDirection, { closes, masks, logs }: InspectAction, kind: string, further: string): StreamRuling | undefined {
    const done = closes !== undefined ? DONE[closes] : masks === true ? 'Masked header flags for' : undefined;
    const about = `ESMTP ${direction === 'c2s' ? 'Request' : 'Response'} ${between(this.context.ends, direction)}; ${further}`;
    if (logs === true && done !== undefined) this.context.log('108004', `${kind}:${done} ${about}`);
    if (logs === true && done === undefined) this.context.log('108005', `${kind}:Received ${about}`);
    return closes === undefined ? undefined : { kind: 'close', resets: closes === 'reset' };
  }
}
