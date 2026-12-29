import { unitNameUnescape } from './UnitName';

const POSSIBLE_SPECIFIERS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ%';

export interface SpecifierHost {
  hostname(): string;
  machineId(): string;
  bootId(): string;
  kernelRelease(): string;
  architecture(): string;
}

interface UnitNameParts {
  readonly id: string;
  readonly withoutSuffix: string;
  readonly prefix: string;
  readonly instance: string;
}

function partsOf(id: string): UnitNameParts {
  const withoutSuffix = id.slice(0, id.lastIndexOf('.'));
  const at = withoutSuffix.indexOf('@');
  return at < 0
    ? { id, withoutSuffix, prefix: withoutSuffix, instance: '' }
    : { id, withoutSuffix, prefix: withoutSuffix.slice(0, at), instance: withoutSuffix.slice(at + 1) };
}

const lastComponent = (prefix: string): string => prefix.slice(prefix.lastIndexOf('-') + 1);

function lookup(specifier: string, unit: UnitNameParts, host: SpecifierHost): string | null {
  switch (specifier) {
    case 'i': return unit.instance;
    case 'I': return unitNameUnescape(unit.instance);
    case 'j': return lastComponent(unit.prefix);
    case 'J': return unitNameUnescape(lastComponent(unit.prefix));
    case 'n': return unit.id;
    case 'N': return unit.withoutSuffix;
    case 'p': return unit.prefix;
    case 'P': return unitNameUnescape(unit.prefix);
    case 'f': return `/${unitNameUnescape(unit.instance === '' ? unit.prefix : unit.instance)}`;
    case 'C': return '/var/cache';
    case 'E': return '/etc';
    case 'L': return '/var/log';
    case 'S': return '/var/lib';
    case 't': return '/run';
    case 'T': return '/tmp';
    case 'V': return '/var/tmp';
    case 'h': return '/root';
    case 's': return '/bin/bash';
    case 'u': case 'g': return 'root';
    case 'U': case 'G': return '0';
    case 'H': return host.hostname();
    case 'l': return host.hostname().split('.')[0];
    case 'm': return host.machineId();
    case 'b': return host.bootId();
    case 'v': return host.kernelRelease();
    case 'a': return host.architecture();
    default: return null;
  }
}

export function expandSpecifiers(text: string, unitId: string, host: SpecifierHost): string | null {
  if (!text.includes('%')) return text;
  const unit = partsOf(unitId);
  let expanded = '';
  for (let at = 0; at < text.length; at++) {
    if (text[at] !== '%' || at + 1 === text.length) {
      expanded += text[at];
      continue;
    }
    const specifier = text[++at];
    if (specifier === '%') {
      expanded += '%';
      continue;
    }
    const value = lookup(specifier, unit, host);
    if (value === null && POSSIBLE_SPECIFIERS.includes(specifier)) return null;
    expanded += value ?? `%${specifier}`;
  }
  return expanded;
}
