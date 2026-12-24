export type MirrorDirection = 'rx' | 'tx' | 'both';

export interface MirrorSource {
  rx: boolean;
  tx: boolean;
}

export interface MirrorSession {
  id: number;
  sources: Map<string, MirrorSource>;
  destination: string | null;
  remoteDestinationVlan: number | null;
  remoteSourceVlan: number | null;
}

function normalizeDirection(dir: MirrorDirection): { rx: boolean; tx: boolean } {
  return { rx: dir !== 'tx', tx: dir !== 'rx' };
}

function isEmpty(session: MirrorSession): boolean {
  return session.sources.size === 0 && session.destination === null
    && session.remoteDestinationVlan === null && session.remoteSourceVlan === null;
}

function summarizeDirection(s: MirrorSource): MirrorDirection {
  if (s.rx && s.tx) return 'both';
  if (s.rx) return 'rx';
  return 'tx';
}

export class PortMirror {
  private readonly sessions = new Map<number, MirrorSession>();

  list(): MirrorSession[] {
    return [...this.sessions.values()].sort((a, b) => a.id - b.id);
  }

  get(id: number): MirrorSession | undefined { return this.sessions.get(id); }

  hasAny(): boolean { return this.sessions.size > 0; }

  private ensure(id: number): MirrorSession {
    let s = this.sessions.get(id);
    if (!s) {
      s = { id, sources: new Map(), destination: null, remoteDestinationVlan: null, remoteSourceVlan: null };
      this.sessions.set(id, s);
    }
    return s;
  }

  addSource(id: number, portName: string, dir: MirrorDirection): void {
    const session = this.ensure(id);
    const flags = normalizeDirection(dir);
    const existing = session.sources.get(portName);
    if (existing) {
      existing.rx = existing.rx || flags.rx;
      existing.tx = existing.tx || flags.tx;
    } else {
      session.sources.set(portName, flags);
    }
  }

  removeSource(id: number, portName: string): boolean {
    const session = this.sessions.get(id);
    if (!session) return false;
    const removed = session.sources.delete(portName);
    if (isEmpty(session)) this.sessions.delete(id);
    return removed;
  }

  setDestination(id: number, portName: string): void {
    const session = this.ensure(id);
    session.destination = portName;
  }

  clearDestination(id: number): boolean {
    const session = this.sessions.get(id);
    if (!session) return false;
    if (session.destination === null) return false;
    session.destination = null;
    if (isEmpty(session)) this.sessions.delete(id);
    return true;
  }

  setRemoteDestinationVlan(id: number, vlan: number): void {
    this.ensure(id).remoteDestinationVlan = vlan;
  }

  setRemoteSourceVlan(id: number, vlan: number): void {
    this.ensure(id).remoteSourceVlan = vlan;
  }

  clearRemoteDestinationVlan(id: number): boolean {
    const session = this.sessions.get(id);
    if (!session || session.remoteDestinationVlan === null) return false;
    session.remoteDestinationVlan = null;
    if (isEmpty(session)) this.sessions.delete(id);
    return true;
  }

  clearRemoteSourceVlan(id: number): boolean {
    const session = this.sessions.get(id);
    if (!session || session.remoteSourceVlan === null) return false;
    session.remoteSourceVlan = null;
    if (isEmpty(session)) this.sessions.delete(id);
    return true;
  }

  removeSession(id: number): boolean {
    return this.sessions.delete(id);
  }

  removeAll(): void { this.sessions.clear(); }

  destinationsFor(srcPort: string, dir: 'rx' | 'tx'): string[] {
    const out: string[] = [];
    for (const session of this.sessions.values()) {
      if (!session.destination) continue;
      const src = session.sources.get(srcPort);
      if (!src) continue;
      if (dir === 'rx' ? src.rx : src.tx) out.push(session.destination);
    }
    return out;
  }

  isDestination(portName: string): boolean {
    for (const session of this.sessions.values()) {
      if (session.destination === portName) return true;
    }
    return false;
  }

  format(shorten: (name: string) => string = (name) => name): string {
    if (this.sessions.size === 0) return '';
    return this.list().map((s) => this.formatOne(s.id, shorten)).filter(Boolean).join('\n');
  }

  formatOne(id: number, shorten: (name: string) => string = (name) => name): string {
    const s = this.sessions.get(id);
    if (!s) return `% Session ${id} does not exist.`;
    const lines: string[] = [];
    lines.push(`Session ${s.id}`);
    lines.push('---------');
    const type = s.remoteDestinationVlan !== null ? 'Remote Source Session'
      : s.remoteSourceVlan !== null ? 'Remote Destination Session' : 'Local Session';
    lines.push(`Type                   : ${type}`);
    if (s.remoteSourceVlan !== null) lines.push(`Source RSPAN VLAN      : ${s.remoteSourceVlan}`);
    const sources = [...s.sources.entries()];
    const rx = sources.filter(([, v]) => v.rx).map(([p]) => p);
    const tx = sources.filter(([, v]) => v.tx).map(([p]) => p);
    if (s.remoteSourceVlan === null) {
      lines.push(`Source Ports           :`);
      lines.push(`    RX Only            : ${this.fmtList(sources.filter(([, v]) => v.rx && !v.tx).map(([p]) => shorten(p)))}`);
      lines.push(`    TX Only            : ${this.fmtList(sources.filter(([, v]) => v.tx && !v.rx).map(([p]) => shorten(p)))}`);
      lines.push(`    Both               : ${this.fmtList(sources.filter(([, v]) => v.rx && v.tx).map(([p]) => shorten(p)))}`);
    }
    if (s.remoteDestinationVlan !== null) {
      lines.push(`Dest RSPAN VLAN        : ${s.remoteDestinationVlan}`);
    } else {
      lines.push(`Destination Ports      : ${s.destination === null ? 'None' : shorten(s.destination)}`);
      lines.push(`Ingress                : Disabled`);
    }
    if (rx.length + tx.length === 0 && !s.destination) {
      lines.push('Status                 : Empty');
    }
    return lines.join('\n');
  }

  private fmtList(arr: readonly string[]): string {
    return arr.length === 0 ? 'None' : arr.join(',');
  }

  asRunningConfigLines(): string[] {
    const lines: string[] = [];
    for (const s of this.list()) {
      const sources = [...s.sources.entries()];
      for (const [port, dir] of sources) {
        const verb = summarizeDirection(dir);
        lines.push(`monitor session ${s.id} source interface ${port}${verb === 'both' ? '' : ` ${verb}`}`);
      }
      if (s.destination) {
        lines.push(`monitor session ${s.id} destination interface ${s.destination}`);
      }
      if (s.remoteDestinationVlan !== null) lines.push(`monitor session ${s.id} destination remote vlan ${s.remoteDestinationVlan}`);
      if (s.remoteSourceVlan !== null) lines.push(`monitor session ${s.id} source remote vlan ${s.remoteSourceVlan}`);
    }
    return lines;
  }
}
