import { simulationNowMs } from '@/network/core/SystemClock';

import { type IEventBus, type Unsubscribe } from '@/events/EventBus';
import { ownBusProvider } from '@/events/BusHolder';
import { getDefaultScheduler, type IScheduler, type TimerHandle } from '@/events/Scheduler';
import { CronSchedule } from '../../linux/LinuxCronManager';
import { partsAtOffset } from '../../../core/time/TimeZoneRegistry';
import { getManagementService } from '../../../equipment/RouterServiceCapabilities';
import type { SnmpAgent } from '../../../snmp/SnmpAgent';
import type { SnmpValue } from '../../../snmp/types';
import { EemService, type EemAction, type EemApplet, type EemTrigger } from './EemService';
import { syslogFullLine } from '@/network/syslog/types';

const SYSLOG_SEVERITY_NAMES = [
  'emergencies', 'alerts', 'critical', 'errors',
  'warnings', 'notifications', 'informational', 'debugging',
] as const;

const POLL_INTERVAL_MS = 1000;

export interface EemActionOutput { readonly action: EemAction; readonly output: string }

export interface EemUsage { hits: number; lastAtMs?: number }

export interface EemHost {
  readonly id: string;
  getHostname(): string;
  executeCommand(command: string): Promise<string>;
  getSnmpAgent?(): SnmpAgent | undefined;
  /**
   * Écrire un message dans le journal de la machine — celui que
   * `show logging` montre.
   *
   * `action syslog msg "…"` ne faisait que PUBLIER sur le bus, sans
   * jamais toucher le tampon : l'applet se déclenchait, son compteur
   * montait, et le message n'était nulle part. Or c'est tout l'intérêt
   * de l'action — on écrit un log pour le relire.
   *
   * Optionnel pour que l'hôte qui n'a pas de journal (un test, un
   * équipement sans coquille) garde l'ancien chemin plutôt que de
   * perdre l'événement.
   */
  logSyslog?(severityNum: number, tag: string, mnemonic: string, message: string): void;
  localSecondOfDay?(): number;
  appletRan?(applet: EemApplet, outputs: readonly EemActionOutput[]): void;
}

interface TimerTriggerState {
  occurrences?: number[];
  lastRunAtMs?: number;
  wasBefore?: boolean;
  nextDueMs?: number;
  fired?: boolean;
  lastCronMinute?: number;
}

function severityName(n: number | undefined): typeof SYSLOG_SEVERITY_NAMES[number] {
  if (n === undefined || n < 0 || n > 7) return 'informational';
  return SYSLOG_SEVERITY_NAMES[n];
}

function compareActionIds(a: string, b: string): number {
  const na = Number.parseFloat(a);
  const nb = Number.parseFloat(b);
  if (!Number.isNaN(na) && !Number.isNaN(nb) && na !== nb) return na - nb;
  return a.localeCompare(b);
}

export class EemEngine {
  private readonly timerStates = new Map<string, TimerTriggerState>();
  private readonly runningApplets = new Set<string>();
  private subs: Unsubscribe[] = [];
  private pollHandle: TimerHandle | null = null;
  private running = false;

  private readonly usages = new WeakMap<EemTrigger | EemAction, EemUsage>();

  usageOf(part: EemTrigger | EemAction): EemUsage { return this.usages.get(part) ?? { hits: 0 }; }

  private use(part: EemTrigger | EemAction): void {
    this.usages.set(part, { hits: this.usageOf(part).hits + 1, lastAtMs: simulationNowMs() });
  }

  countdownLeftSec(applet: EemApplet, trigger: EemTrigger): number {
    const state = this.timerStates.get(this.timerKey(applet, applet.triggers.indexOf(trigger)));
    return state?.nextDueMs === undefined || state.fired === true ? 0 : Math.max(0, Math.ceil((state.nextDueMs - simulationNowMs()) / 1000));
  }

  forgetTimers(applet: EemApplet): void {
    for (const key of [...this.timerStates.keys()]) if (key.startsWith(`${applet.name}#`)) this.timerStates.delete(key);
  }

  noteMessage(id: number): void {
    const now = simulationNowMs();
    for (const applet of this.service.listApplets()) {
      applet.triggers.forEach((trigger, index) => {
        if (trigger.kind !== 'syslog.id' || id < trigger.from || id > trigger.to) return;
        const key = this.timerKey(applet, index);
        const state = this.timerStates.get(key) ?? {};
        this.timerStates.set(key, state);
        const window = trigger.periodSec * 1000;
        state.occurrences = [...(state.occurrences ?? []).filter((at) => window === 0 || now - at < window), now];
        if (state.occurrences.length < trigger.occurs || (window > 0 && state.lastRunAtMs !== undefined && now - state.lastRunAtMs < window)) return;
        state.occurrences = [];
        state.lastRunAtMs = now;
        void this.runTriggered(applet, trigger);
      });
    }
  }

  constructor(
    private readonly host: EemHost,
    private readonly service: EemService,
    private readonly getBus: () => IEventBus = ownBusProvider(),
    private readonly getScheduler: () => IScheduler = () => getDefaultScheduler(),
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    const bus = this.getBus();
    this.subs.push(
      bus.subscribeWhere(
        'device.syslog.entry',
        (p) => p.deviceId === this.host.id,
        // La ligne ENTIÈRE, préfixe compris : un motif EEM s'écrit sur
        // le mnémonique (`SYS-5-CONFIG_I`, `UPDOWN.*down`), qui n'existe
        // que là. Comparé au seul corps du message, aucun déclencheur
        // écrit normalement ne pouvait tirer.
        (e) => this.onSyslogEntry(syslogFullLine(e.payload)),
      ),
    );
    this.subs.push(
      bus.subscribeWhere(
        'snmp.trap.sent',
        (p) => p.deviceId === this.host.id,
        (e) => this.onSnmpTrapSent(e.payload.trapOid),
      ),
    );
    this.pollHandle = this.getScheduler().setInterval(() => this.evaluateTimers(), POLL_INTERVAL_MS);
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    for (const off of this.subs) off();
    this.subs = [];
    if (this.pollHandle !== null) {
      this.getScheduler().clear(this.pollHandle);
      this.pollHandle = null;
    }
    this.timerStates.clear();
  }

  runTriggered(applet: EemApplet, trigger: EemTrigger): Promise<void> {
    this.use(trigger);
    return this.runApplet(applet);
  }

  async runApplet(applet: EemApplet): Promise<void> {
    if (this.runningApplets.has(applet.name)) return;
    this.runningApplets.add(applet.name);
    try {
      applet.recordTriggerCount++;
      applet.lastTriggeredAtMs = simulationNowMs();
      const ordered = [...applet.actions].sort((a, b) => compareActionIds(a.id, b.id));
      const outputs: EemActionOutput[] = [];
      for (const action of ordered) {
        this.use(action);
        outputs.push({ action, output: await this.executeAction(applet, action) });
      }
      this.host.appletRan?.(applet, outputs);
    } finally {
      this.runningApplets.delete(applet.name);
    }
  }

  async runByName(appletName: string): Promise<boolean> {
    const applet = this.service.getApplet(appletName);
    if (!applet) return false;
    await this.runApplet(applet);
    return true;
  }

  private onSyslogEntry(message: string): void {
    for (const applet of this.service.listApplets()) {
      if (this.runningApplets.has(applet.name)) continue;
      for (const trig of applet.triggers) {
        if (trig.kind !== 'syslog') continue;
        if (this.matchesPattern(trig.pattern, message)) {
          this.derniereLigneSyslog = message;
          void this.runApplet(applet);
          break;
        }
      }
    }
  }

  /**
   * La ligne qui a déclenché le dernier applet syslog, pour `$_syslog_msg`.
   */
  private derniereLigneSyslog = '';

  /**
   * Les variables intégrées d'EEM dans le texte d'une action.
   *
   * Une variable qu'on ne sait pas résoudre est laissée TELLE QUELLE,
   * et c'est ce que fait le vrai EEM : `$_cli_username` n'est défini
   * que pour un déclencheur `event cli`, donc derrière un `event
   * syslog` il reste littéral sur une vraie machine aussi. Inventer une
   * valeur ferait passer pour résolu ce qui ne l'est pas.
   */
  private substituerVariables(texte: string, applet: EemApplet): string {
    const pub = applet.lastTriggeredAtMs ?? simulationNowMs();
    return texte
      .replace(/\$_event_pub_time\b/g, String(Math.floor(pub / 1000)))
      .replace(/\$_event_type_string\b/g, 'syslog')
      .replace(/\$_syslog_msg\b/g, this.derniereLigneSyslog);
  }

  private onSnmpTrapSent(trapOid: string): void {
    for (const applet of this.service.listApplets()) {
      if (this.runningApplets.has(applet.name)) continue;
      for (const trig of applet.triggers) {
        if (trig.kind !== 'snmp-notification') continue;
        if (trig.oid === trapOid) {
          void this.runApplet(applet);
          break;
        }
      }
    }
  }

  private evaluateTimers(): void {
    const now = simulationNowMs();
    for (const applet of this.service.listApplets()) {
      applet.triggers.forEach((trig, index) => {
        if (trig.kind === 'timer.watchdog' || trig.kind === 'timer.countdown') {
          this.evaluateIntervalTimer(applet, trig, index, now);
        } else if (trig.kind === 'timer.absolute') {
          this.evaluateAbsoluteTimer(applet, trig, index);
        } else if (trig.kind === 'timer.cron') {
          this.evaluateCronTimer(applet, trig, index, now);
        } else if (trig.kind === 'snmp-object') {
          this.evaluateSnmpObjectTrigger(applet, trig);
        }
      });
    }
  }

  private timerKey(applet: EemApplet, index: number): string {
    return `${applet.name}#${index}`;
  }

  private evaluateIntervalTimer(
    applet: EemApplet,
    trig: Extract<EemTrigger, { kind: 'timer.watchdog' | 'timer.countdown' }>,
    index: number,
    now: number,
  ): void {
    const key = this.timerKey(applet, index);
    let st = this.timerStates.get(key);
    if (!st) {
      st = { nextDueMs: now + trig.intervalSec * 1000 };
      this.timerStates.set(key, st);
      return;
    }
    if (trig.kind === 'timer.countdown' && st.fired) return;
    if (st.nextDueMs === undefined || now < st.nextDueMs) return;
    if (trig.kind === 'timer.watchdog') {
      st.nextDueMs = now + trig.intervalSec * 1000;
    } else {
      st.fired = true;
    }
    void this.runTriggered(applet, trig);
  }

  private evaluateAbsoluteTimer(applet: EemApplet, trig: Extract<EemTrigger, { kind: 'timer.absolute' }>, index: number): void {
    const second = this.host.localSecondOfDay?.();
    if (second === undefined) return;
    const key = this.timerKey(applet, index);
    const state = this.timerStates.get(key) ?? {};
    this.timerStates.set(key, state);
    const before = second < trig.secondOfDay;
    const reached = state.wasBefore === true && !before;
    state.wasBefore = before;
    if (!reached) return;
    void this.runTriggered(applet, trig);
  }

  private clockOffsetMinutes(): number {
    return getManagementService(this.host)?.getClock().offsetMin ?? 0;
  }

  private evaluateCronTimer(
    applet: EemApplet,
    trig: Extract<EemTrigger, { kind: 'timer.cron' }>,
    index: number,
    now: number,
  ): void {
    const schedule = CronSchedule.parse(trig.cronEntry);
    if (!schedule) return;
    const minute = Math.floor(now / 60_000);
    const key = this.timerKey(applet, index);
    let st = this.timerStates.get(key);
    if (!st) {
      st = {};
      this.timerStates.set(key, st);
    }
    if (st.lastCronMinute === minute) return;
    if (!schedule.isDue(partsAtOffset(this.clockOffsetMinutes(), now))) return;
    st.lastCronMinute = minute;
    void this.runApplet(applet);
  }

  private evaluateSnmpObjectTrigger(
    applet: EemApplet,
    trig: Extract<EemTrigger, { kind: 'snmp-object' }>,
  ): void {
    const agent = this.host.getSnmpAgent?.();
    if (!agent) return;
    const current = agent.getLocalOidValue(trig.oid);
    if (current === null) return;
    if (this.snmpObjectMatches(trig.op, current.value, trig.value)) {
      void this.runApplet(applet);
    }
  }

  private snmpObjectMatches(op: string, current: SnmpValue['value'], expected: string): boolean {
    const curNum = typeof current === 'number' ? current : Number.parseFloat(String(current));
    const expNum = Number.parseFloat(expected);
    const numeric = !Number.isNaN(curNum) && !Number.isNaN(expNum);
    switch (op) {
      case 'eq': case 'is': return numeric ? curNum === expNum : String(current) === expected;
      case 'ne': return numeric ? curNum !== expNum : String(current) !== expected;
      case 'lt': return numeric && curNum < expNum;
      case 'gt': return numeric && curNum > expNum;
      case 'le': return numeric && curNum <= expNum;
      case 'ge': return numeric && curNum >= expNum;
      default: return false;
    }
  }

  private matchesPattern(pattern: string, message: string): boolean {
    try {
      return new RegExp(pattern).test(message);
    } catch {
      return message.includes(pattern);
    }
  }

  private async executeAction(applet: EemApplet, action: EemAction): Promise<string> {
    switch (action.kind) {
      case 'cli':
        return this.host.executeCommand(action.command);
      case 'syslog':
        this.publishSyslog(action.severity, applet.name,
          this.substituerVariables(action.message, applet));
        break;
      case 'puts':
        this.publishSyslog(undefined, applet.name,
          this.substituerVariables(action.message, applet));
        break;
      case 'wait':
        await this.getScheduler().delay(action.seconds * 1000);
        break;
      case 'snmp-trap':
        this.host.getSnmpAgent?.()?.sendTrap(action.oid);
        break;
      case 'mail':
        this.publishSyslog(6, 'eem-mail', `mail to ${action.to}: ${action.subject} — ${action.body}`);
        break;
    }
    return '';
  }

  /**
   * IOS écrit `%HA_EM-<sev>-LOG: <applet>: <message>` — le nom de
   * l'applet est dans le CORPS, pas dans l'étiquette. La forme compte
   * ici plus qu'ailleurs : le tutoriel enchaîne un applet qui écrit un
   * log et un `show logging | include`, donc ce qui est écrit doit
   * être ce qui se relit.
   */
  private publishSyslog(severityNum: number | undefined, tag: string, message: string): void {
    const sev = severityNum !== undefined && severityNum >= 0 && severityNum <= 7 ? severityNum : 6;
    if (this.host.logSyslog) {
      // Le journal republie lui-même sur le bus : passer par lui donne
      // les deux, alors que publier ici n'en donnait qu'un.
      this.host.logSyslog(sev, 'HA_EM', 'LOG', `${tag}: ${message}`);
      return;
    }
    this.getBus().publish({
      topic: 'device.syslog.entry',
      payload: {
        deviceId: this.host.id,
        severity: severityName(severityNum),
        severityNum: severityNum !== undefined && severityNum >= 0 && severityNum <= 7 ? severityNum : 6,
        tag,
        message,
        ts: simulationNowMs(),
      },
    });
  }
}
