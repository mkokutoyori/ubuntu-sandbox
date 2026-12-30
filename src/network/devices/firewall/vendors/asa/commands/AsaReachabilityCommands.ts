import type { AsaReachabilityHost } from '@/cli/vendors/asa/asaReachabilityFamily';
import type { SlaOperationRuntime } from '@/network/ipsla/IpSlaEngine';
import { RETURN_CODE_LABEL, applyTypeDefaults, defaultSchedule, type SlaSchedule } from '@/network/ipsla/types';
import { formatUptime } from '@/network/devices/shells/cisco/CiscoTrackCommands';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INVALID_INPUT } from '../AsaMessages';
import { WordCursor } from '../acl/WordCursor';
import { clockSetting } from '../time/AsaDeviceClock';

const DEFAULTS = Object.freeze({ frequency: 60, timeout: 5000, threshold: 5000, 'num-packets': 1, 'request-data-size': 28, tos: 0 });
export type AsaSlaSetting = keyof typeof DEFAULTS;
const RENDERED: readonly AsaSlaSetting[] = ['num-packets', 'request-data-size', 'tos', 'timeout', 'threshold', 'frequency'];
const LOSS_THAT_FAILS = 100;
const LONGEST = 2147483647;

const whole = (most: number) => (word: string): number | undefined => (/^\d{1,10}$/.test(word) && Number(word) <= most ? Number(word) : undefined);
const clockTyped = (word: string): number | undefined => {
  const typed = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(word);
  if (typed === null) return undefined;
  const [hours, minutes, seconds] = [Number(typed[1]), Number(typed[2]), Number(typed[3] ?? 0)];
  return hours > 23 || minutes > 59 || seconds > 59 ? undefined : hours * 3600 + minutes * 60 + seconds;
};

export class AsaReachabilityCommands implements AsaReachabilityHost {
  private selected?: number;

  constructor(private readonly fw: AsaFirewall, private readonly enter: (mode: string) => void) {}

  private get reachability() { return this.fw.reachability(); }

  private get engine() { return this.reachability.operations; }

  forgetSelection(): void { this.selected = undefined; }

  operation(id: string, present: boolean): string {
    const number = Number(id);
    const known = this.engine.getOperation(number);
    if (!present) {
      if (known === undefined) return ASA_INVALID_INPUT;
      this.engine.removeOperation(number);
      this.reachability.schedules.delete(number);
      this.reachability.settle();
      return '';
    }
    if (known?.config.schedule.configured) return ASA_INVALID_INPUT;
    const { config } = this.engine.ensureOperation(number);
    this.selected = number;
    this.enter(config.type === 'icmp-echo' ? 'config-sla-monitor-echo' : 'config-sla-monitor');
    return '';
  }

  private onSelected(change: (runtime: SlaOperationRuntime) => string): string {
    const runtime = this.selected === undefined ? undefined : this.engine.getOperation(this.selected);
    if (runtime === undefined || runtime.config.schedule.configured) return ASA_INVALID_INPUT;
    const answer = change(runtime);
    if (answer === '') this.engine.noteConfigChange(runtime.config.id);
    return answer;
  }

  echo(target: string, nameif: string): string {
    return this.onSelected(({ config }) => {
      const port = this.fw.portNamed(nameif);
      if (port === undefined) return ASA_INVALID_INPUT;
      applyTypeDefaults(config, 'icmp-echo');
      Object.assign(config, { type: 'icmp-echo', target: this.fw.runningState().addressNamed(target), sourceInterface: port, aggregateProbes: DEFAULTS['num-packets'], failPercent: LOSS_THAT_FAILS });
      this.enter('config-sla-monitor-echo');
      return '';
    });
  }

  removeEcho(): string {
    return this.onSelected(({ config }) => {
      Object.assign(config, { type: 'unknown', target: null, sourceInterface: null });
      this.enter('config-sla-monitor');
      return '';
    });
  }

  setting(which: AsaSlaSetting, value: string | undefined): string {
    const typed = value === undefined ? DEFAULTS[which] : Number(value);
    return this.onSelected(({ config }) => {
      if (which === 'frequency') {
        if (typed * 1000 < config.timeoutMs) return ASA_INVALID_INPUT;
        config.frequencySeconds = typed;
      } else if (which === 'timeout') {
        if (typed > config.frequencySeconds * 1000 && value !== undefined && config.frequencySeconds !== DEFAULTS.frequency) return ASA_INVALID_INPUT;
        config.timeoutMs = typed;
      } else if (which === 'threshold') config.thresholdMs = typed;
      else if (which === 'num-packets') config.aggregateProbes = typed;
      else if (which === 'tos') config.tos = typed;
      else config.requestDataSize = typed;
      return '';
    });
  }

  private valueOf(which: AsaSlaSetting, { config }: SlaOperationRuntime): number {
    return { frequency: config.frequencySeconds, timeout: config.timeoutMs, threshold: config.thresholdMs, 'num-packets': config.aggregateProbes, 'request-data-size': config.requestDataSize, tos: config.tos }[which];
  }

  schedule(text: string, present: boolean): string {
    const words = WordCursor.of(text);
    const id = words.require(whole(LONGEST));
    const runtime = this.engine.getOperation(id);
    if (runtime === undefined || (present && runtime.config.type !== 'icmp-echo')) return ASA_INVALID_INPUT;
    if (!present) {
      this.engine.unschedule(id);
      this.reachability.schedules.delete(id);
      return '';
    }
    const written = text.trim().split(/\s+/).slice(1).join(' ');
    const typed = this.scheduleTyped(words);
    Object.assign(runtime.config.schedule, typed);
    if (!this.engine.schedule(id).ok) return ASA_INVALID_INPUT;
    this.reachability.schedules.set(id, written);
    this.reachability.settle();
    return '';
  }

  private scheduleTyped(words: WordCursor): SlaSchedule {
    const schedule: SlaSchedule = { ...defaultSchedule(), startPending: true };
    while (!words.done()) {
      const option = words.require((word) => (['life', 'start-time', 'ageout', 'recurring'].includes(word) ? word : undefined));
      if (option === 'recurring') schedule.recurring = true;
      else if (option === 'ageout') schedule.ageoutSeconds = words.require(whole(2073600));
      else if (option === 'life') schedule.lifeSeconds = words.accept('forever') ? 'forever' : words.require(whole(LONGEST));
      else this.startTyped(words, schedule);
    }
    return schedule;
  }

  private startTyped(words: WordCursor, schedule: SlaSchedule): void {
    if (words.accept('pending')) return;
    schedule.startPending = false;
    if (words.accept('now')) return;
    if (words.accept('after')) { schedule.startAfterSeconds = words.require(clockTyped); return; }
    const clock = words.take();
    const seconds = clockTyped(clock);
    if (seconds === undefined) words.refuse();
    const now = this.fw.localNow();
    const named = words.peek() !== undefined && !['life', 'ageout', 'recurring'].includes(words.peek()!) ? [words.take(), words.take()] : undefined;
    const full = clock.split(':').length === 2 ? `${clock}:00` : clock;
    const year = new Date(now).getUTCFullYear();
    const midnight = Math.floor(now / 86_400_000) * 86_400_000;
    const at = named === undefined ? midnight + seconds! * 1000 : clockSetting(full, [...named, String(year)]);
    if (at === undefined) words.refuse();
    const later = at! >= now ? at! : named === undefined ? at! + 86_400_000 : clockSetting(full, [...named, String(year + 1)])!;
    schedule.startAfterSeconds = Math.floor((later - now) / 1000);
  }

  track(id: string, operation: string, present: boolean): string {
    const { tracks } = this.reachability;
    const number = Number(id);
    if (!present) {
      if (tracks.get(number) === undefined) return ASA_INVALID_INPUT;
      tracks.remove(number);
    } else {
      tracks.ensure(number, 'ipsla-reachability').slaId = Number(operation);
      tracks.evaluateAll();
    }
    this.reachability.settle();
    this.fw.trackChanged(number, this.reachability.holds(number));
    return '';
  }

  slaLines(): string[] {
    return this.engine.listOperations().flatMap((runtime) => {
      const { id, target, sourceInterface } = runtime.config;
      const nameif = this.fw.getZoneTable().zoneOf(sourceInterface ?? '');
      if (nameif === undefined) return [`sla monitor ${id}`];
      return [
        `sla monitor ${id}`, ` type echo protocol ipIcmpEcho ${target} interface ${nameif}`,
        ...RENDERED.filter((which) => this.valueOf(which, runtime) !== DEFAULTS[which]).map((which) => ` ${which} ${this.valueOf(which, runtime)}`),
        ...(this.reachability.schedules.has(id) ? [`sla monitor schedule ${id} ${this.reachability.schedules.get(id)}`.trimEnd()] : []),
      ];
    });
  }

  trackLines(): string[] { return this.reachability.tracks.all().map(({ id, slaId }) => `track ${id} rtr ${slaId} reachability`); }

  clear(section: 'sla' | 'track'): void {
    if (section === 'sla') for (const { config } of this.engine.listOperations()) this.operation(String(config.id), false);
    else for (const { id } of this.reachability.tracks.all()) this.track(String(id), '', false);
  }

  showTracks(id: string | undefined): string {
    const wanted = this.reachability.tracks.all().filter((track) => id === undefined || track.id === Number(id));
    if (id !== undefined && wanted.length === 0) return ASA_INVALID_INPUT;
    return wanted.map((track) => {
      const { state, changeCount, lastChangeMs, slaId } = track;
      const code = this.engine.getOperation(slaId ?? 0)?.lastReturnCode;
      const users = this.fw.runningState().routeLines.filter((line) => line.track === track.id);
      return [
        `Track ${track.id}`, `  Response Time Reporter ${slaId} reachability`, `  Reachability is ${this.reachability.tracks.isUp(track.id) ? 'Up' : 'Down'}`,
        `  ${changeCount} change${changeCount === 1 ? '' : 's'}, last change ${formatUptime(lastChangeMs === null ? this.fw.getUptimeMs() : this.fw.getScheduler().now() - lastChangeMs)}`,
        ...(code == null ? [] : [`  Latest operation return code: ${RETURN_CODE_LABEL[code]}`]),
        ...(state === 'up' && this.engine.getOperation(slaId ?? 0)?.lastRttMs != null ? [`  Latest RTT (millisecs) ${Math.round(this.engine.getOperation(slaId ?? 0)!.lastRttMs!)}`] : []),
        ...(users.length === 0 ? [] : ['  Tracked by:', '    STATIC-IP-ROUTING 0']),
      ].join('\n');
    }).join('\n');
  }

  private chosen(id: string | undefined): readonly SlaOperationRuntime[] | undefined {
    if (id === undefined) return this.engine.listOperations();
    const one = this.engine.getOperation(Number(id));
    return one === undefined ? undefined : [one];
  }

  showConfiguration(id: string | undefined): string {
    const operations = this.chosen(id);
    if (operations === undefined) return ASA_INVALID_INPUT;
    return ['SA Agent, Infrastructure Engine-II', ...operations.map(({ config, state }) => [
      `Entry number: ${config.id}`, 'Owner: ', 'Tag: ', `Type of operation to perform: ${config.type === 'icmp-echo' ? 'echo' : 'Unknown'}`, `Target address: ${config.target ?? ''}`,
      `Interface: ${this.fw.getZoneTable().zoneOf(config.sourceInterface ?? '') ?? ''}`, `Number of packets: ${config.aggregateProbes}`, `Request size (ARR data portion): ${config.requestDataSize}`,
      `Operation timeout (milliseconds): ${config.timeoutMs}`, `Type Of Service parameters: 0x${config.tos.toString(16)}`, 'Verify data: No', `Operation frequency (seconds): ${config.frequencySeconds}`,
      `Next Scheduled Start Time: ${config.schedule.configured && !config.schedule.startPending ? 'Start Time already passed' : 'Pending trigger'}`, 'Group Scheduled : FALSE',
      `Life (seconds): ${config.schedule.lifeSeconds === 'forever' ? 'Forever' : config.schedule.lifeSeconds}`, `Entry Ageout (seconds): ${config.schedule.ageoutSeconds === 0 ? 'never' : config.schedule.ageoutSeconds}`,
      `Recurring (Starting Everyday): ${config.schedule.recurring ? 'TRUE' : 'FALSE'}`, `Status of entry (SNMP RowStatus): ${state === 'active' ? 'Active' : 'notInService'}`, 'Enhanced History:',
    ].join('\n'))].join('\n');
  }

  showState(id: string | undefined): string {
    const operations = this.chosen(id);
    if (operations === undefined) return ASA_INVALID_INPUT;
    const { fw } = this;
    const at = (epochMs: number | null): string => (epochMs === null ? 'Unknown' : fw.deviceClock().now(epochMs));
    return operations.map((runtime) => {
      const { config, counters, aggregate, state, lastReturnCode, lastRttMs } = runtime;
      const attempted = counters.successes + counters.failures;
      const life = config.schedule.lifeSeconds === 'forever' ? 'Forever' : runtime.lifeEndsAtMs === null ? '0' : String(Math.max(0, Math.round((runtime.lifeEndsAtMs - this.engine.nowMs()) / 1000)));
      const column = (text: string): string => padToWidth(text, 16);
      return [
        `Entry number: ${config.id}`, `Modification time: ${at(runtime.modificationEpochMs)}`, `Number of operations attempted: ${attempted}`,
        'Number of operations skipped: 0', `Current seconds left in Life: ${life}`, `Operational state of entry: ${state === 'active' ? 'Active' : state === 'pending' ? 'Pending' : 'Inactive'}`, 'Last time this entry was reset: Never',
        'Connection loss occurred: FALSE', `Timeout occurred: ${lastReturnCode === 'timeout' ? 'TRUE' : 'FALSE'}`, `Over thresholds occurred: ${lastReturnCode === 'overThreshold' ? 'TRUE' : 'FALSE'}`,
        `Latest RTT (milliseconds): ${lastRttMs === null ? 'NoConnection/Busy/Timeout' : Math.max(1, Math.round(lastRttMs))}`, `Latest operation start time: ${at(runtime.lastRunEpochMs)}`,
        `Latest operation return code: ${lastReturnCode === null ? 'Unknown' : RETURN_CODE_LABEL[lastReturnCode]}`, 'RTT Values:',
        `${column(`RTTAvg: ${aggregate.numRtts === 0 ? 0 : Math.round(aggregate.sumRtt / aggregate.numRtts)}`)}${column(`RTTMin: ${Math.round(aggregate.minRtt ?? 0)}`)}RTTMax: ${Math.round(aggregate.maxRtt ?? 0)}`,
        `${column(`NumOfRTT: ${aggregate.numRtts}`)}${column(`RTTSum: ${Math.round(aggregate.sumRtt)}`)}RTTSum2: ${Math.round(aggregate.sumSquares)}`,
      ].join('\n');
    }).join('\n\n');
  }
}
