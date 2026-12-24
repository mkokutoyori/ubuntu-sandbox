import type { ShellConnection } from './ShellConnection';
import { StdinSource } from './StdinSource';

export class ConnectionSource extends StdinSource {
  constructor(readonly connection: ShellConnection) {
    super('');
  }

  static of(connection: ShellConnection): ConnectionSource {
    return connection.protocol === 'udp' ? new DatagramSource(connection) : new ConnectionSource(connection);
  }

  override get failure(): string | undefined {
    return this.connection.failure;
  }

  available(): string {
    this.collect();
    return this.unread();
  }

  buffered(): string {
    return this.available();
  }

  override ready(): boolean {
    return this.available() !== '' || this.connection.finished;
  }

  get finished(): boolean {
    this.collect();
    return this.connection.finished;
  }

  protected collect(): void {
    for (const piece of this.connection.receive()) this.append(piece);
  }

  override exhausted(): boolean {
    this.collect();
    return super.exhausted();
  }

  override readRest(): string {
    this.collect();
    return super.readRest();
  }
}

class DatagramSource extends ConnectionSource {
  private readonly datagrams: string[] = [];

  protected override collect(): void {
    this.datagrams.push(...this.connection.receive());
  }

  override available(): string {
    this.collect();
    return this.datagrams.map(firstCharacter).join('');
  }

  override buffered(): string {
    this.collect();
    return this.datagrams.join('');
  }

  override exhausted(): boolean {
    this.collect();
    return this.datagrams.length === 0;
  }

  override readRest(): string {
    this.collect();
    return this.datagrams.splice(0).join('');
  }

  override readCharacters(count: number): string | null {
    if (this.exhausted()) return null;
    return this.datagrams.splice(0, count).map(firstCharacter).join('');
  }

  override readRecord(delimiter: string): { readonly text: string; readonly terminated: boolean } | null {
    if (this.exhausted()) return null;
    const end = delimiter === '' ? -1 : this.datagrams.findIndex((datagram) => firstCharacter(datagram) === delimiter);
    if (end < 0) return { text: this.readCharacters(this.datagrams.length) ?? '', terminated: false };
    const text = this.datagrams.splice(0, end + 1).slice(0, -1).map(firstCharacter).join('');
    return { text, terminated: true };
  }
}

const firstCharacter = (datagram: string): string => datagram.slice(0, 1);
