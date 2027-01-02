import { Http1StreamReader, type Http1StreamEvent, type Http1StreamFault } from '@/network/http/http1/Http1StreamReader';
import type { StreamInspector, StreamRuling } from '../../../../session/StreamInspection';
import type { FlowDirection } from '../../../../session/TcpStateMachine';
import { fieldsNamed, LONGEST_MAGIC, type HttpMessage, type HttpTransaction } from './HttpCriteria';
import { DEFAULT_BODY_SEARCH, EntryWatch, type HttpInspectMap, type InspectAction } from './InspectPolicy';
import { between, type InspectorContext } from './InspectorContext';

const LONGEST_LOGGED_URI = 1024;
const NO_CONTENT = 204;
const NOT_MODIFIED = 304;
const SWITCHING = 101;
const HIDDEN_FIELD = /^server:[ \t]*/i;

const FAULT_PHRASE: Readonly<Record<Http1StreamFault, readonly [string, string]>> = { message: ['415011', 'Protocol violation'], chunk: ['415013', 'Malformed chunked encoding'] };

const CLOSING: Readonly<Record<NonNullable<InspectAction['closes']>, string>> = { 'drop-connection': ' - Dropping connection', reset: ' - Resetting connection' };

const emptyMessage = (): HttpMessage => ({
  line: '', method: '', uri: '', version: '', status: 0, fields: [], headed: false, headerLength: 0, body: '', opening: '', received: 0, ended: false,
});

const closingWords = ({ closes }: InspectAction): string => (closes === undefined ? '' : CLOSING[closes]);

interface Exchange { readonly facts: HttpTransaction; readonly watch: EntryWatch<HttpTransaction> }

export class HttpInspector implements StreamInspector {
  private readonly exchanges: Exchange[] = [];
  private asked?: Exchange;
  private hiding = false;
  private readonly bodySearch: number;
  private readonly readers: Record<FlowDirection, Http1StreamReader>;

  constructor(private readonly context: InspectorContext, private readonly map: HttpInspectMap | undefined) {
    this.bodySearch = map?.parameters.bodyMaximum ?? DEFAULT_BODY_SEARCH;
    this.readers = { c2s: new Http1StreamReader('request'), s2c: new Http1StreamReader('response', () => this.answerHasNoBody()) };
  }

  inspect(direction: FlowDirection, payload: string): StreamRuling {
    const substitutions: { readonly from: number; readonly to: number; readonly text: string }[] = [];
    for (const event of this.readers[direction].read(payload)) {
      if (event.kind === 'fault') {
        const ruling = this.violated(direction, event.fault);
        if (ruling !== undefined) return ruling;
        continue;
      }
      const exchange = direction === 'c2s' ? this.requested(event) : this.answered(event);
      if (direction === 's2c' && event.kind === 'field' && event.name.toLowerCase() === 'server') this.hide(event.line, event.from, substitutions, true);
      const ruling = this.settle(direction, exchange);
      if (ruling !== undefined) return ruling;
      this.advance(direction, event);
    }
    const { unfinished } = this.readers.s2c;
    if (direction === 's2c' && HIDDEN_FIELD.test(unfinished)) this.hide(unfinished.replace(/\r$/, ''), payload.length - unfinished.length, substitutions, false);
    return { kind: 'pass', payload: substitutions.reduceRight((text, { from, to, text: put }) => `${text.slice(0, from)}${put}${text.slice(to)}`, payload) };
  }

  private hide(line: string, from: number, into: { from: number; to: number; text: string }[], complete: boolean): void {
    const spoof = this.map?.parameters.spoof;
    if (spoof === undefined) return;
    const start = from + (HIDDEN_FIELD.exec(line)?.[0].length ?? 0);
    into.push({ from: Math.max(0, start), to: Math.max(0, from + line.length), text: this.hiding ? '' : spoof });
    this.hiding = !complete;
  }

  private requested(event: Exclude<Http1StreamEvent, { kind: 'fault' }>): Exchange {
    if (event.kind === 'start') {
      this.asked = this.newExchange();
      this.exchanges.push(this.asked);
      const [method, uri, version] = event.line.split(' ');
      this.asked.facts.request = { ...emptyMessage(), line: event.line, method, uri, version };
    }
    const exchange = this.asked!;
    this.collect(exchange.facts.request, event);
    if (event.kind === 'head') this.audit(exchange.facts.request);
    return exchange;
  }

  private answered(event: Exclude<Http1StreamEvent, { kind: 'fault' }>): Exchange {
    if (this.exchanges.length === 0) this.exchanges.push(this.newExchange());
    const [exchange] = this.exchanges;
    if (event.kind === 'start') exchange.facts.response = { ...emptyMessage(), line: event.line, status: Number(event.line.split(' ')[1]) };
    this.collect(exchange.facts.response, event);
    return exchange;
  }

  private newExchange(): Exchange {
    return {
      facts: { request: emptyMessage(), response: emptyMessage(), bodySearch: this.bodySearch },
      watch: new EntryWatch<HttpTransaction>(this.map?.entries ?? [], this.context.classes),
    };
  }

  private collect(message: HttpMessage, event: Exclude<Http1StreamEvent, { kind: 'fault' }>): void {
    if (event.kind === 'field') {
      message.fields.push({ name: event.name, value: event.value, line: event.line });
      message.headerLength += event.line.length + 2;
    } else if (event.kind === 'head') message.headed = true;
    else if (event.kind === 'end') message.ended = true;
    else if (event.kind === 'body') {
      message.received += event.data.length;
      message.body += event.data.slice(0, Math.max(0, this.bodySearch - message.body.length));
      message.opening += event.data.slice(0, Math.max(0, LONGEST_MAGIC - message.opening.length));
    }
  }

  private answerHasNoBody(): boolean {
    const [exchange] = this.exchanges;
    const status = exchange?.facts.response.status ?? 0;
    return status < 200 || status === NO_CONTENT || status === NOT_MODIFIED || exchange?.facts.request.method === 'HEAD' || this.becomesTunnel();
  }

  private becomesTunnel(): boolean {
    const [exchange] = this.exchanges;
    const { status = 0 } = exchange?.facts.response ?? {};
    return status === SWITCHING || (exchange?.facts.request.method === 'CONNECT' && status >= 200 && status < 300);
  }

  private advance(direction: FlowDirection, event: Http1StreamEvent): void {
    if (direction === 'c2s' || event.kind !== 'end') return;
    if (this.becomesTunnel()) {
      this.readers.c2s.release();
      this.readers.s2c.release();
    } else if ((this.exchanges[0]?.facts.response.status ?? 0) >= 200) this.exchanges.shift();
  }

  private settle(direction: FlowDirection, { facts, watch }: Exchange): StreamRuling | undefined {
    for (let hit = watch.next(facts); hit !== undefined; hit = watch.next(facts)) {
      const { action } = hit.entry;
      this.context.tally.met(hit);
      if (action === undefined) continue;
      const { id, phrase } = hit.line.criterion.evidence!(facts);
      if (action.logs === true) this.context.log(id, `${id === '415010' ? '' : 'HTTP - '}matched ${hit.matched} in policy-map ${this.map!.name}, ${phrase}${closingWords(action)} ${between(this.context.ends, direction)}`);
      if (action.closes !== undefined) return { kind: 'close', resets: action.closes === 'reset' };
    }
    return undefined;
  }

  private violated(direction: FlowDirection, fault: Http1StreamFault): StreamRuling | undefined {
    this.context.tally.violations++;
    const violation = this.map?.parameters.violation;
    if (violation === undefined) return undefined;
    const [id, phrase] = FAULT_PHRASE[fault];
    if (violation.logs === true) this.context.log(id, `HTTP - policy-map ${this.map!.name}:${phrase}${closingWords(violation)} ${between(this.context.ends, direction)}`);
    return violation.closes === undefined ? undefined : { kind: 'close', resets: violation.closes === 'reset' };
  }

  private audit(request: HttpMessage): void {
    const { client, server } = this.context.ends;
    const accessed = `${client.address} Accessed URL ${server.address}:`;
    if (this.map === undefined) { this.context.log('304001', `${accessed}${request.uri}`); return; }
    const host = fieldsNamed(request, 'host')[0]?.value;
    if (host === undefined) { this.context.log('304001', `client ${accessed}Hostname not present URI: ${request.uri}`); return; }
    const chunks = request.uri.match(new RegExp(`[^]{1,${LONGEST_LOGGED_URI}}`, 'g')) ?? [''];
    chunks.forEach((chunk, at) => {
      const text = [at === 0 ? `http://${host}${chunk}` : `partial ${chunk}`, at < chunks.length - 1 ? 'partial' : ''].filter(Boolean).join(' ');
      this.context.log('304001', `client ${accessed} ${text}`);
    });
  }
}
