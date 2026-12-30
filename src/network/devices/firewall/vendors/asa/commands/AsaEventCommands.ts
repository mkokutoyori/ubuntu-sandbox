import type { AsaEventHost } from '@/cli/vendors/asa/asaEventFamily';
import { EemEngine, type EemActionOutput } from '@/network/devices/router/eem/EemEngine';
import { EemService, type EemApplet, type EemTrigger } from '@/network/devices/router/eem/EemService';
import { simulationNowMs } from '@/network/core/SystemClock';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INVALID_INPUT } from '../AsaMessages';
import { WordCursor } from '../acl/WordCursor';

const LONGEST_NAME = 32;
const LAST_ACTION = 4294967295;
const LONGEST_TIMER = 604800;
const DAY_SECONDS = 86400;

type AsaEventOutput =
  | { readonly kind: 'none' | 'console' | 'new' }
  | { readonly kind: 'append' | 'overwrite'; readonly file: string }
  | { readonly kind: 'rotate'; readonly files: number };

const whole = (least: number, most: number) => (word: string): number | undefined => (/^\d{1,10}$/.test(word) && Number(word) >= least && Number(word) <= most ? Number(word) : undefined);

const timeTyped = (word: string): number | undefined => {
  const [, hours, minutes, seconds] = /^(\d{1,2}):(\d{2}):(\d{2})$/.exec(word) ?? [];
  if (hours === undefined || Number(hours) > 23 || Number(minutes) > 59 || Number(seconds) > 59) return undefined;
  return Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
};

const clockOf = (second: number): string => [second / 3600, (second % 3600) / 60, second % 60].map((part) => String(Math.floor(part)).padStart(2, '0')).join(':');

function triggerWords(trigger: EemTrigger): string {
  switch (trigger.kind) {
    case 'syslog.id': return `syslog id ${trigger.from}${trigger.to === trigger.from ? '' : `-${trigger.to}`}${trigger.occurs === 1 ? '' : ` occurs ${trigger.occurs}`}${trigger.periodSec === 0 ? '' : ` period ${trigger.periodSec}`}`;
    case 'timer.watchdog': return `timer watchdog time ${trigger.intervalSec}`;
    case 'timer.countdown': return `timer countdown time ${trigger.intervalSec}`;
    case 'timer.absolute': return `timer absolute time ${clockOf(trigger.secondOfDay)}`;
    default: return 'none';
  }
}

const outputWords = (output: AsaEventOutput): string => {
  switch (output.kind) {
    case 'none': case 'console': return output.kind;
    case 'new': return 'file new';
    case 'rotate': return `file rotate ${output.files}`;
    default: return `file ${output.kind} ${output.file}`;
  }
};

export class AsaEventManager {
  readonly service = new EemService();
  readonly engine: EemEngine;
  readonly outputs = new Map<string, AsaEventOutput>();
  readonly lastFiles = new Map<string, string>();
  private readonly consoleLines: string[] = [];

  constructor(private readonly fw: AsaFirewall) {
    this.engine = new EemEngine({
      id: fw.id, getHostname: () => fw.getHostname(), executeCommand: (command) => fw.runUnattended(command),
      localSecondOfDay: () => Math.floor(fw.localNow() / 1000) % DAY_SECONDS, appletRan: (applet, outputs) => { this.deliver(applet, outputs); },
    }, this.service, () => fw.getBus(), () => fw.scheduler());
  }

  settle(): void {
    if (this.service.listApplets().length === 0) this.engine.stop();
    else this.engine.start();
  }

  takeConsole(): readonly string[] { return this.consoleLines.splice(0); }

  private deliver({ name }: EemApplet, results: readonly EemActionOutput[]): void {
    const output = this.outputs.get(name) ?? { kind: 'none' };
    if (output.kind === 'none') return;
    const text = results.map((result) => result.output).filter(Boolean).join('\n');
    if (output.kind === 'console') { this.consoleLines.push(text); return; }
    this.fw.storeFile(this.target(name, output), output.kind === 'append' ? `${this.fw.flash().files.read(output.file) ?? ''}${text}\n` : `${text}\n`);
  }

  private target(name: string, output: Exclude<AsaEventOutput, { kind: 'none' | 'console' }> | AsaEventOutput): string {
    const path = output.kind === 'append' || output.kind === 'overwrite' ? output.file : output.kind === 'rotate' ? this.rotated(name, output.files) : `eem-${name}-${stamp(this.fw.localNow())}.log`;
    this.lastFiles.set(name, path);
    return path;
  }

  private rotated(name: string, files: number): string {
    const store = this.fw.flash().files;
    const fileOf = (at: number): string => `eem-${name}-${at}.log`;
    store.remove(fileOf(files - 1));
    for (let at = files - 2; at >= 0; at--) store.rename(fileOf(at), fileOf(at + 1));
    return fileOf(0);
  }
}

function stamp(localMs: number): string {
  const [date, time] = new Date(localMs).toISOString().split('T');
  return `${date.replace(/-/g, '')}-${time.slice(0, 8).replace(/:/g, '')}`;
}

export class AsaEventCommands implements AsaEventHost {
  private selected?: string;

  constructor(private readonly fw: AsaFirewall, private readonly shell: { readonly enter: (mode: string) => void; readonly later: (run: Promise<string>) => string }) {}

  private get manager(): AsaEventManager { return this.fw.eventManager(); }

  applet(name: string, present: boolean): string {
    if (name.length > LONGEST_NAME) return ASA_INVALID_INPUT;
    const { service, outputs, engine } = this.manager;
    if (!present) {
      const held = service.getApplet(name);
      if (held === undefined) return ASA_INVALID_INPUT;
      engine.forgetTimers(held);
      service.removeApplet(name);
      outputs.delete(name);
    } else {
      service.ensureApplet(name);
      this.selected = name;
      this.shell.enter('config-applet');
    }
    this.manager.settle();
    return '';
  }

  private onApplet(change: (applet: EemApplet) => string): string {
    const applet = this.selected === undefined ? undefined : this.manager.service.getApplet(this.selected);
    return applet === undefined ? ASA_INVALID_INPUT : change(applet);
  }

  describe(text: string | undefined): string { return this.onApplet((applet) => { applet.description = text; return ''; }); }

  event(text: string, present: boolean): string {
    const words = WordCursor.of(text);
    const trigger = this.triggerTyped(words);
    words.finish();
    return this.onApplet((applet) => {
      const wanted = trigger === undefined ? '' : triggerWords(trigger);
      const at = applet.triggers.findIndex((held) => triggerWords(held) === wanted);
      if (!present && at < 0) return ASA_INVALID_INPUT;
      this.manager.engine.forgetTimers(applet);
      if (at >= 0) applet.triggers.splice(at, 1);
      if (present && trigger !== undefined) applet.triggers.push(trigger);
      return '';
    });
  }

  private triggerTyped(words: WordCursor): EemTrigger | undefined {
    if (words.accept('none')) return { kind: 'none' };
    if (words.accept('syslog')) {
      words.expect('id');
      const [from, to] = words.require((word) => { const [, first, last] = /^(\d{6})(?:-(\d{6}))?$/.exec(word) ?? []; return first === undefined ? undefined : [Number(first), Number(last ?? first)] as const; });
      if (to < from) words.refuse();
      const occurs = words.accept('occurs') ? words.require(whole(1, LAST_ACTION)) : 1;
      return { kind: 'syslog.id', from, to, occurs, periodSec: words.accept('period') ? words.require(whole(0, LONGEST_TIMER)) : 0 };
    }
    words.expect('timer');
    const kind = words.require((word) => (['watchdog', 'countdown', 'absolute'].includes(word) ? word : undefined));
    words.expect('time');
    if (kind === 'absolute') return { kind: 'timer.absolute', secondOfDay: words.require(timeTyped) };
    const intervalSec = words.require(whole(0, LONGEST_TIMER));
    return intervalSec === 0 ? undefined : { kind: kind === 'watchdog' ? 'timer.watchdog' : 'timer.countdown', intervalSec };
  }

  action(id: string, text: string | undefined): string {
    if (whole(0, LAST_ACTION)(id) === undefined) return ASA_INVALID_INPUT;
    return this.onApplet((applet) => {
      const at = applet.actions.findIndex((held) => held.id === id);
      if (text === undefined) {
        if (at < 0) return ASA_INVALID_INPUT;
        applet.actions.splice(at, 1);
        return '';
      }
      const [, quoted, single] = /^cli\s+command\s+(?:"([^"]+)"|(\S+))$/.exec(text.trim()) ?? [];
      const command = quoted ?? single;
      if (command === undefined) return ASA_INVALID_INPUT;
      if (at >= 0) applet.actions.splice(at, 1);
      applet.actions.push({ id, kind: 'cli', command });
      applet.actions.sort((left, right) => Number(left.id) - Number(right.id));
      return '';
    });
  }

  output(text: string, present: boolean): string {
    const words = WordCursor.of(text);
    const output = this.outputTyped(words);
    words.finish();
    if (output === undefined) return ASA_INVALID_INPUT;
    return this.onApplet(({ name }) => {
      if (present) this.manager.outputs.set(name, output);
      else if (!this.manager.outputs.delete(name)) return ASA_INVALID_INPUT;
      return '';
    });
  }

  private outputTyped(words: WordCursor): AsaEventOutput | undefined {
    if (words.accept('none')) return { kind: 'none' };
    if (words.accept('console')) return { kind: 'console' };
    words.expect('file');
    if (words.accept('new')) return { kind: 'new' };
    if (words.accept('rotate')) return { kind: 'rotate', files: words.require(whole(2, 100)) };
    const kind = words.require((word) => (word === 'append' || word === 'overwrite' ? word : undefined));
    const file = this.fw.flash().resolve(words.take(), '');
    return file === undefined || file === '' ? undefined : { kind, file };
  }

  run(name: string): string {
    const applet = this.manager.service.getApplet(name);
    const trigger = applet?.triggers.find(({ kind }) => kind === 'none');
    if (applet === undefined || trigger === undefined) return ASA_INVALID_INPUT;
    return this.shell.later(this.manager.engine.runTriggered(applet, trigger).then(() => this.manager.takeConsole().join('\n')));
  }

  lines(): string[] {
    const { service, outputs } = this.manager;
    return service.listApplets().flatMap((applet) => [
      `event manager applet ${applet.name}`, ...(applet.description === undefined ? [] : [` description ${applet.description}`]),
      ...applet.triggers.map((trigger) => ` event ${triggerWords(trigger)}`),
      ...applet.actions.flatMap((action) => (action.kind === 'cli' ? [` action ${action.id} cli command "${action.command}"`] : [])),
      ...(outputs.has(applet.name) ? [` output ${outputWords(outputs.get(applet.name)!)}`] : []),
    ]);
  }

  clear(): void {
    const { service, outputs } = this.manager;
    for (const { name } of [...service.listApplets()]) this.applet(name, false);
    outputs.clear();
  }

  show(): string {
    const { service, engine, lastFiles } = this.manager;
    const used = (hits: number, lastAtMs: number | undefined): string => `hits ${hits}${lastAtMs === undefined ? '' : `, last ${this.when(lastAtMs)}`}`;
    const described = (applet: EemApplet, trigger: EemTrigger): string => {
      if (trigger.kind === 'timer.countdown') return `countdown ${trigger.intervalSec} secs, left ${engine.countdownLeftSec(applet, trigger)} secs`;
      if (trigger.kind === 'timer.watchdog') return `watchdog ${trigger.intervalSec} secs, left ${engine.countdownLeftSec(applet, trigger)} secs`;
      return triggerWords(trigger).replace(/^timer /, '');
    };
    return service.listApplets().flatMap((applet) => [
      `event manager applet ${applet.name}, ${used(applet.recordTriggerCount, applet.lastTriggeredAtMs)}`,
      ...(lastFiles.has(applet.name) ? [` last file disk0:/${lastFiles.get(applet.name)}`] : []),
      ...applet.triggers.map((trigger) => { const { hits, lastAtMs } = engine.usageOf(trigger); return ` event ${described(applet, trigger)}, ${used(hits, lastAtMs)}`; }),
      ...applet.actions.flatMap((action) => { const { hits, lastAtMs } = engine.usageOf(action); return action.kind === 'cli' ? [` action ${action.id} cli command "${action.command}", ${used(hits, lastAtMs)}`] : []; }),
    ]).join('\n');
  }

  private when(atMs: number): string {
    const [date, time] = new Date(this.fw.deviceClock().localMs(atMs + this.fw.getSystemClockMs() - simulationNowMs())).toISOString().split('T');
    return `${date.replace(/-/g, '/')} ${time.slice(0, 8)}`;
  }
}
