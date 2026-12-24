import type { IRmanOracleContext } from '../integration/IRmanOracleContext';

export type ChannelSessionPort = Pick<IRmanOracleContext, 'openChannelSession' | 'closeChannelSession' | 'isChannelSessionOpen' | 'describeChannelSession'>;

const AUTOMATIC_CHANNEL = /^ORA_(?:AUX_)?(?:DISK|SBT_TAPE)_\d+$/;
const FIRST_DETACHED_SID = 100;
const CHANNEL_WORK: ReadonlyArray<readonly [RegExp, string]> = [
  [/^channel (\S+): starting incremental level \d+ datafile backup set$/, 'backup incr datafile'],
  [/^channel (\S+): starting (?:(?:compressed )?full datafile backup set|datafile copy|validation of datafile)$/, 'backup full datafile'],
  [/^channel (\S+): starting (?:compressed )?archived log backup set$/, 'backup archivelog'],
  [/^channel (\S+): starting (?:datafile backup set restore|validation of datafile backup set)$/, 'restore full datafile'],
  [/^channel (\S+): starting incremental datafile backup set restore$/, 'restore incr datafile'],
];

export class ChannelSessions {
  private readonly held = new Map<string, number>();
  private readonly opened: number[] = [];
  private commandId: string | null = null;
  private nextDetachedSid = FIRST_DETACHED_SID;

  constructor(private readonly port: ChannelSessionPort) {}

  sidOf(channel: string): number {
    this.forgetEnded();
    const held = this.held.get(channel) ?? (AUTOMATIC_CHANNEL.test(channel) ? this.allocatedByUser() : undefined);
    if (held !== undefined) return held;
    if (!AUTOMATIC_CHANNEL.test(channel)) this.releaseAutomatic();
    const busy = new Set(this.held.values());
    const sid = this.opened.find(candidate => !busy.has(candidate)) ?? this.open();
    this.held.set(channel, sid);
    this.describe(channel, sid);
    return sid;
  }

  automaticCount(): number {
    this.forgetEnded();
    return [...this.held.keys()].filter(channel => AUTOMATIC_CHANNEL.test(channel)).length;
  }

  release(channel: string): void {
    const sid = this.held.get(channel);
    if (sid === undefined) return;
    this.held.delete(channel);
    this.port.describeChannelSession?.(sid, { clientInfo: null });
  }

  releaseAutomatic(): void {
    for (const channel of [...this.held.keys()]) if (AUTOMATIC_CHANNEL.test(channel)) this.release(channel);
  }

  identifyCommands(id: string): void {
    this.commandId = id;
    for (const [channel, sid] of this.held) this.describe(channel, sid);
  }

  observe(line: string): void {
    for (const [work, module] of CHANNEL_WORK) {
      const channel = work.exec(line)?.[1];
      if (channel !== undefined) this.port.describeChannelSession?.(this.sidOf(channel), { module });
    }
  }

  close(): void {
    this.held.clear();
    for (const sid of this.opened.splice(0)) this.port.closeChannelSession?.(sid);
  }

  private open(): number {
    const sid = this.port.openChannelSession?.() ?? this.nextDetachedSid++;
    this.opened.push(sid);
    return sid;
  }

  private describe(channel: string, sid: number): void {
    const command = this.commandId === null ? '' : `id=${this.commandId},`;
    this.port.describeChannelSession?.(sid, { clientInfo: `${command}rman channel=${channel}` });
  }

  private allocatedByUser(): number | undefined {
    return [...this.held].find(([channel]) => !AUTOMATIC_CHANNEL.test(channel))?.[1];
  }

  private forgetEnded(): void {
    for (const sid of [...this.opened]) {
      if (this.port.isChannelSessionOpen?.(sid) !== false) continue;
      this.opened.splice(this.opened.indexOf(sid), 1);
      for (const [channel, held] of [...this.held]) if (held === sid) this.held.delete(channel);
    }
  }
}
