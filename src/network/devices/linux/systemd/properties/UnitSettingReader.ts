import { parseBoolean, wordsOf } from '../ConfigFiles';
import { parseSec } from '../SystemdTime';
import { parseSize } from '../ParseSize';
import { parsePermyriad, parsePermyriadUnbounded } from '../PercentScale';
import { safeAtoi } from '../SafeNumbers';
import type { SettingSource } from '../ServiceSettings';
import { SYSCALL_FILTER_SETS } from './SyscallFilterSets';
import { CAPABILITY_NAMES } from '../../pam/PamLinuxHost';

export interface FilterList {
  readonly allowList: boolean;
  readonly names: readonly string[];
}

const SETTING_SECTIONS: ReadonlySet<string> = new Set(['Unit', 'Service', 'Socket', 'Timer']);
const USEC_PER_SEC = 1_000_000;
const PERMYRIAD = 10_000;

export class UnitSettingReader {
  private readonly values = new Map<string, string[]>();
  private readonly assignments: readonly SettingSource[];

  constructor(assignments: Iterable<SettingSource>, private readonly expand: (text: string) => string | null) {
    this.assignments = [...assignments].filter(({ section }) => SETTING_SECTIONS.has(section));
    for (const { key, value } of this.assignments) {
      this.values.set(key, [...(this.values.get(key) ?? []), value]);
    }
  }

  private lastParsed<T>(key: string, fallback: T, parse: (value: string) => T | null): T {
    return (this.values.get(key) ?? []).reduce<T>((current, value) => (value === '' ? fallback : parse(value) ?? current), fallback);
  }

  has(key: string): boolean {
    return this.text(key) !== '';
  }

  text(key: string, fallback = ''): string {
    return this.lastParsed(key, fallback, (value) => this.expand(value));
  }

  choice(key: string, fallback: string, choices: readonly string[]): string {
    return this.lastParsed(key, fallback, (value) => {
      const yes = parseBoolean(value);
      const named = yes !== null && !choices.includes(value) ? (yes ? 'yes' : 'no') : value;
      return choices.includes(named) ? named : null;
    });
  }

  boolean(key: string, fallback: boolean): boolean {
    return this.lastParsed(key, fallback, parseBoolean);
  }

  integer(key: string, fallback: number): number {
    return this.lastParsed(key, fallback, (value) => {
      const parsed = safeAtoi(value);
      return typeof parsed === 'number' ? parsed : null;
    });
  }

  mode(key: string, fallback: number): number {
    return this.lastParsed(key, fallback, (value) => (/^[0-7]+$/.test(value) && parseInt(value, 8) <= 0o7777 ? parseInt(value, 8) : null));
  }

  span(key: string, fallback: number): number {
    return this.lastParsed(key, fallback, (value) => {
      const parsed = parseSec(value);
      return parsed.ok ? parsed.usec : null;
    });
  }

  limitedSpan(key: string): number {
    return this.lastParsed(key, Infinity, (value) => {
      const parsed = parseSec(value);
      return parsed.ok ? parsed.usec || Infinity : null;
    });
  }

  size(key: string, fallback: number, percentOf: number): number {
    return this.lastParsed(key, fallback, (value) => {
      if (value === 'infinity') return Infinity;
      const share = parsePermyriad(value);
      return typeof share === 'number' ? Math.floor((percentOf * share) / PERMYRIAD) : parseSize(value, 1024);
    });
  }

  cpuQuota(): number {
    return this.lastParsed('CPUQuota', Infinity, (value) => {
      const share = parsePermyriadUnbounded(value);
      return typeof share === 'number' && share > 0 ? (share * USEC_PER_SEC) / PERMYRIAD : null;
    });
  }

  weight(key: string, minimum: number, maximum: number): number {
    return this.lastParsed(key, Infinity, (value) => (/^\d+$/.test(value) && Number(value) >= minimum && Number(value) <= maximum ? Number(value) : null));
  }

  words(key: string): string[] {
    return (this.values.get(key) ?? []).reduce<string[]>(
      (list, value) => (value === '' ? [] : [...list, ...wordsOf(value, true, true).flatMap((word) => this.expand(word) ?? [])]), []);
  }

  lines(key: string): string[] {
    return (this.values.get(key) ?? []).reduce<string[]>((list, value) => (value === '' ? [] : [...list, ...[this.expand(value)].filter((line) => line !== null)]), []);
  }

  sequence(keys: readonly string[]): Array<{ key: string; line: string }> {
    return this.assignments.filter(({ key }) => keys.includes(key)).reduce<Array<{ key: string; line: string }>>((list, { key, value }) => {
      const line = value === '' ? null : this.expand(value);
      return value === '' ? [] : line === null ? list : [...list, { key, line }];
    }, []);
  }

  cpuSet(key: string): string {
    const members = new Set<number>();
    for (const value of this.values.get(key) ?? []) {
      if (value === '') members.clear();
      for (const word of value.split(/[\s,]+/).filter(Boolean)) {
        const range = /^(\d+)(?:-(\d+))?$/.exec(word);
        for (let cpu = Number(range?.[1] ?? 1); range !== null && cpu <= Number(range[2] ?? range[1]); cpu++) members.add(cpu);
      }
    }
    return rangesOf([...members].sort((a, b) => a - b));
  }

  capabilities(key: string, initial: readonly string[]): string[] {
    let current = new Set(initial);
    for (const value of this.values.get(key) ?? []) {
      const inverted = value.startsWith('~');
      const named = new Set(wordsOf(inverted ? value.slice(1) : value, true).map((word) => word.toLowerCase()));
      const chosen = CAPABILITY_NAMES.filter((name) => named.has(name));
      const others = CAPABILITY_NAMES.filter((name) => !named.has(name));
      const untouched = current.size === initial.length;
      if (chosen.length === 0 || untouched) current = new Set(inverted ? others : chosen);
      else current = new Set(CAPABILITY_NAMES.filter((name) => (inverted ? current.has(name) && !named.has(name) : current.has(name) || named.has(name))));
    }
    return CAPABILITY_NAMES.filter((name) => current.has(name));
  }

  addressFamilies(): FilterList {
    let families: Set<string> | null = null;
    let allowList = false;
    for (const value of this.values.get('RestrictAddressFamilies') ?? []) {
      if (value === '' || value === 'none') {
        families = null;
        allowList = value === 'none';
        continue;
      }
      const inverted = value.startsWith('~');
      if (families === null) {
        families = new Set();
        allowList = !inverted;
      }
      for (const word of wordsOf(inverted ? value.slice(1) : value, true)) {
        if (inverted !== allowList) families.add(word);
        else families.delete(word);
      }
    }
    return { allowList, names: [...(families ?? [])].sort() };
  }

  systemCalls(key: 'SystemCallFilter' | 'SystemCallLog'): FilterList {
    let calls: Map<string, string> | null = null;
    let allowList = false;
    for (const value of this.values.get(key) ?? []) {
      if (value === '') {
        calls = null;
        allowList = false;
        continue;
      }
      const inverted = value.startsWith('~');
      if (calls === null) {
        calls = new Map();
        allowList = !inverted;
        if (allowList && key === 'SystemCallFilter') for (const name of expandedSystemCalls('@default')) calls.set(name, name);
      }
      for (const word of wordsOf(inverted ? value.slice(1) : value, false)) {
        const [name, action] = word.split(':');
        if (!inverted && action !== undefined) continue;
        for (const call of expandedSystemCalls(name)) {
          if (inverted !== allowList) calls.set(call, action === undefined ? call : `${call}:${action}`);
          else calls.delete(call);
        }
      }
    }
    return { allowList, names: [...(calls?.values() ?? [])].sort() };
  }
}

function expandedSystemCalls(name: string): string[] {
  if (!name.startsWith('@')) return [name];
  return (SYSCALL_FILTER_SETS[name] ?? []).flatMap(expandedSystemCalls);
}

function rangesOf(members: readonly number[]): string {
  const ranges: Array<[number, number]> = [];
  for (const member of members) {
    const last = ranges[ranges.length - 1];
    if (last !== undefined && last[1] === member - 1) last[1] = member;
    else ranges.push([member, member]);
  }
  return ranges.map(([from, to]) => (from === to ? String(from) : `${from}-${to}`)).join(' ');
}
