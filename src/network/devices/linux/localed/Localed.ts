import type { X11Keyboard } from '../../host/identity/SystemIdentity';
import { SET_KEYBOARD, SET_LOCALE } from '../polkit/PolkitPolicies';
import { FAILED, busError, invalidArgument, polkitRefusal, type Authorizer, type BusError } from '../systemd/BusError';
import { LOCALE_VARIABLES, localeAssignments, simplifiedLocale, type LocaleSettings, type LocaleVariable } from './LocaleVariables';

export interface LocaledPlatform {
  readonly authorize: Authorizer;
  readonly installedLocales: readonly string[];
  readonly installedKeymaps: readonly string[];
  locale(): LocaleSettings;
  setLocale(settings: LocaleSettings): void;
  keymap(): string;
  setKeymap(name: string): void;
  x11Keyboard(): X11Keyboard;
  setX11Keyboard(keyboard: X11Keyboard): void;
  journal(message: string): void;
}

const looksLikeLocale = (value: string): boolean => value.length > 0 && !value.includes('/') && /^[\x20-\x7e]+$/.test(value);

const UNSAFE_CHARACTER = /[\x00-\x1f"'\\\x7f]/;

export class Localed {
  constructor(private readonly platform: LocaledPlatform) {}

  private isInstalled(locale: string): boolean {
    return this.platform.installedLocales.some((installed) => installed.toLowerCase() === locale.toLowerCase());
  }

  private requestedLocale(words: readonly string[]): LocaleSettings | BusError {
    if (words.length === 1 && !words[0].includes('=')) {
      if (!looksLikeLocale(words[0])) return invalidArgument(`Invalid locale specification: ${words[0]}`);
      if (!this.isInstalled(words[0])) return invalidArgument(`Specified locale is not installed: ${words[0]}`);
      return new Map([['LANG', words[0]]]);
    }
    const requested = new Map<LocaleVariable, string>();
    for (const assignment of words) {
      const name = LOCALE_VARIABLES.find((candidate) => assignment.startsWith(`${candidate}=`));
      if (name === undefined) return invalidArgument(`Locale assignment ${assignment} not valid, refusing.`);
      const value = assignment.slice(name.length + 1);
      if (!looksLikeLocale(value)) return invalidArgument(`Locale ${value} is not valid, refusing.`);
      if (!this.isInstalled(value)) return invalidArgument(`Locale ${value} not installed, refusing.`);
      if (requested.has(name)) return invalidArgument(`Locale variable ${name} set twice, refusing.`);
      requested.set(name, value);
    }
    return requested;
  }

  setLocale(words: readonly string[], interactive: boolean): BusError | null {
    const requested = this.requestedLocale(words);
    if ('message' in requested) return requested;
    const current = this.platform.locale();
    const settings = simplifiedLocale(new Map([...current, ...requested]));
    const line = localeAssignments(settings).join(', ');
    if (line === localeAssignments(current).join(', ')) return null;
    const refused = polkitRefusal(this.platform.authorize(SET_LOCALE, interactive));
    if (refused !== null) return refused;
    this.platform.setLocale(settings);
    this.platform.journal(`Changed locale to ${line}.`);
    return null;
  }

  setX11Keyboard(keyboard: X11Keyboard, interactive: boolean): BusError | null {
    const { layout, model, variant, options } = keyboard;
    const current = this.platform.x11Keyboard();
    if (layout === current.layout && model === current.model && variant === current.variant && options === current.options) return null;
    if ([layout, model, variant, options].some((value) => UNSAFE_CHARACTER.test(value))) return invalidArgument('Received invalid keyboard data');
    const refused = polkitRefusal(this.platform.authorize(SET_KEYBOARD, interactive));
    if (refused !== null) return refused;
    this.platform.setX11Keyboard(keyboard);
    this.platform.journal(`Changed X11 keyboard layout to '${layout}' model '${model}' variant '${variant}' options '${options}'`);
    return null;
  }

  setKeymap(name: string, interactive: boolean): BusError | null {
    if (!this.platform.installedKeymaps.includes(name)) return busError(FAILED, `Keymap ${name} is not installed.`);
    if (name === this.platform.keymap()) return null;
    const refused = polkitRefusal(this.platform.authorize(SET_KEYBOARD, interactive));
    if (refused !== null) return refused;
    this.platform.setKeymap(name);
    this.platform.journal(`Changed virtual console keymap to '${name}' toggle ''`);
    return null;
  }
}
