import { IPAddress, icmpTypeOfNumber } from '@/network/core/types';
import type { AsaTroubleshootingHost } from '@/cli/vendors/asa/asaTroubleshootingFamily';
import type { SimulatedFlow } from '../../../pipeline/SimulatedPacket';
import type { AsaFirewall } from '../AsaFirewall';
import { asaTimestamp } from '../AsaClock';
import { asaPortNumber, asaProtocolNumber } from '../acl/AsaLiterals';
import { WordCursor } from '../acl/WordCursor';
import type { AsaDropSection } from '../asp/AsaDropCounters';
import { ASA_DROP_REASONS } from '../asp/AsaDropReasons';
import { AsaCaptureCommands } from './AsaCaptureCommands';
import { AsaPacketTrace } from '../tracer/AsaPacketTrace';

const SECTIONS: readonly AsaDropSection[] = ['frame', 'flow'];

const byteTyped = (word: string): number | undefined => (/^\d{1,3}$/.test(word) && Number(word) <= 255 ? Number(word) : undefined);

type TracedEnd = { readonly address: string } | { readonly fqdn: string };

export interface TroubleshootingPorts {
  whenResolved(names: readonly string[], run: () => string): string;
  username(): string;
}

export class AsaTroubleshootingCommands implements AsaTroubleshootingHost {
  private readonly captures: AsaCaptureCommands;

  constructor(private readonly fw: AsaFirewall, private readonly ports: TroubleshootingPorts) { this.captures = new AsaCaptureCommands(fw); }

  capture(text: string | undefined): string { return this.captures.configure(text); }

  removeCapture(text: string | undefined): string { return this.captures.remove(text); }

  showCapture(text: string | undefined): string { return this.captures.show(text); }

  clearCapture(text: string | undefined): string { return this.captures.clear(text); }

  packetTracer(text: string | undefined): string {
    const words = WordCursor.of(text);
    words.expect('input');
    const ingress = words.require((word) => this.fw.nameifHolder(word));
    const { source, destination, flow } = this.flowTyped(words);
    words.accept('detailed');
    words.finish();
    const names = [source, destination].flatMap((end) => ('fqdn' in end ? [end.fqdn] : []));
    return this.ports.whenResolved(names, () => {
      const mapped: string[] = [];
      const addressOf = (end: TracedEnd): string | null => {
        if ('address' in end) return end.address;
        const address = this.fw.resolvedAddressOf(end.fqdn);
        if (address !== null) mapped.push(`Mapping FQDN ${end.fqdn} to IP address ${address}`);
        return address;
      };
      const [sourceIP, destinationIP] = [addressOf(source), addressOf(destination)];
      if (sourceIP === null || destinationIP === null) return `ERROR: unable to resolve FQDN ${names.find((name) => this.fw.resolvedAddressOf(name) === null)}`;
      const trace = new AsaPacketTrace(this.fw, ingress, { ...flow, sourceIP, destinationIP }).run();
      return [...mapped, ...(mapped.length > 0 ? [''] : []), trace].join('\n');
    });
  }

  private flowTyped(words: WordCursor): { source: TracedEnd; destination: TracedEnd; flow: Omit<SimulatedFlow, 'sourceIP' | 'destinationIP'> } {
    const protocol = words.require((word) => (word === 'tcp' || word === 'udp' || word === 'icmp' || word === 'rawip' ? word : undefined));
    const source = this.endTyped(words);
    if (protocol === 'rawip') {
      const number = words.require((word) => byteTyped(word) ?? asaProtocolNumber(word));
      return { source, destination: this.endTyped(words), flow: { protocol: 'raw', protocolNumber: number, sourcePort: 0, destinationPort: 0 } };
    }
    if (protocol === 'icmp') {
      const type = words.require((word) => { const number = byteTyped(word); return number === undefined || icmpTypeOfNumber(number) === null ? undefined : number; });
      const icmpCode = words.require(byteTyped);
      const icmpId = /^\d{1,5}$/.test(words.peek() ?? '') ? Number(words.take()) : 0;
      return { source, destination: this.endTyped(words), flow: { protocol, sourcePort: 0, destinationPort: type, icmpCode, icmpId } };
    }
    const sourcePort = words.require((word) => asaPortNumber(word, protocol));
    const destination = this.endTyped(words);
    return { source, destination, flow: { protocol, sourcePort, destinationPort: words.require((word) => asaPortNumber(word, protocol)) } };
  }

  private endTyped(words: WordCursor): TracedEnd {
    if (words.accept('fqdn')) return { fqdn: words.take() };
    return { address: words.require((word) => (IPAddress.tryParse(word) === null ? undefined : word)) };
  }

  showAspDrop(text: string | undefined): string {
    const words = WordCursor.of(text);
    const sections = this.sectionsTyped(words);
    const only = sections.length === 1 && !words.done()
      ? words.require((word) => ASA_DROP_REASONS.find((each) => each.code === word)?.code) : undefined;
    words.finish();
    return this.fw.dropCounters().render(sections, only);
  }

  clearAspDrop(text: string | undefined): string {
    const words = WordCursor.of(text);
    const sections = this.sectionsTyped(words);
    words.finish();
    this.fw.dropCounters().clear(sections, `${asaTimestamp(this.fw.now())} by ${this.ports.username()}`);
    return '';
  }

  private sectionsTyped(words: WordCursor): readonly AsaDropSection[] {
    if (words.accept('frame')) return ['frame'];
    return words.accept('flow') ? ['flow'] : SECTIONS;
  }
}
