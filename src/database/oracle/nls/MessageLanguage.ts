import { KUP_ERRORS, ORACLE_ERRORS } from '../OracleConfig';
import { FRENCH_CARTRIDGE_ERRORS, FRENCH_CLIENT_TEXTS, FRENCH_ERRORS, FRENCH_FEEDBACK, FRENCH_UNCATALOGUED_ERRORS, FRENCH_VALUE_ERROR_CAUSES, type MessagePair } from './messages/frenchMessages';

export const DEFAULT_MESSAGE_LANGUAGE = 'AMERICAN';

const PLACEHOLDER = '%s';
const ERROR_CODE = /^(?:ORA|PLS|SP2|KUP)-\d{4,5}: /;
const CLIENT_ERROR = /^SP2-/;
const CAUSE_PREFIX = ': ';

class MessageTemplate {
  private readonly pattern: RegExp;
  private readonly translatedParts: readonly string[];

  constructor(english: string, translated: string) {
    const parts = english.split(PLACEHOLDER).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    this.pattern = new RegExp(`^${parts.join('([\\s\\S]*?)')}$`);
    this.translatedParts = translated.split(PLACEHOLDER);
  }

  translate(text: string, translateValue: (value: string) => string): string | null {
    const values = this.pattern.exec(text);
    if (values === null) return null;
    return this.translatedParts.map((part, index) => (index === 0 ? part : translateValue(values[index] ?? '') + part)).join('');
  }
}

function templatesOf(pairs: readonly MessagePair[]): MessageTemplate[] {
  return pairs.map(([english, translated]) => new MessageTemplate(english, translated));
}

function firstTranslation(templates: readonly MessageTemplate[], text: string, translateValue: (value: string) => string = (value) => value): string {
  for (const template of templates) {
    const translated = template.translate(text, translateValue);
    if (translated !== null) return translated;
  }
  return text;
}

export class MessageTranslator {
  private readonly errors = new Map<string, MessageTemplate[]>();
  private readonly causes: ReadonlyMap<string, string>;
  private readonly feedbackTemplates: readonly MessageTemplate[];
  private readonly clientTemplates: readonly MessageTemplate[];

  constructor(errors: readonly MessagePair[], causes: readonly MessagePair[], feedback: readonly MessagePair[], clientTexts: readonly MessagePair[]) {
    for (const [english, translated] of errors) {
      const code = ERROR_CODE.exec(english)?.[0] ?? '';
      const known = this.errors.get(code) ?? [];
      known.push(new MessageTemplate(english, translated));
      this.errors.set(code, known);
    }
    this.causes = new Map(causes);
    this.feedbackTemplates = templatesOf(feedback);
    this.clientTemplates = templatesOf(clientTexts);
  }

  error(message: string): string {
    const entries: string[] = [];
    for (const line of message.split('\n')) {
      if (entries.length === 0 || ERROR_CODE.test(line)) entries.push(line);
      else entries[entries.length - 1] += `\n${line}`;
    }
    return entries.map((entry) => this.errorEntry(entry)).join('\n');
  }

  feedback(text: string): string {
    return firstTranslation(this.feedbackTemplates, text);
  }

  clientText(text: string): string {
    return CLIENT_ERROR.test(text) ? this.error(text) : firstTranslation(this.clientTemplates, text);
  }

  private errorEntry(entry: string): string {
    const templates = this.errors.get(ERROR_CODE.exec(entry)?.[0] ?? '');
    if (templates === undefined) return entry;
    const translateValue = (value: string): string => this.causeAfterColon(value);
    const whole = firstTranslation(templates, entry, translateValue);
    if (whole !== entry) return whole;
    const [first, ...rest] = entry.split('\n');
    return [firstTranslation(templates, first, translateValue), ...rest].join('\n');
  }

  private causeAfterColon(value: string): string {
    if (!value.startsWith(CAUSE_PREFIX)) return value;
    const cause = this.causes.get(value.slice(CAUSE_PREFIX.length));
    return cause === undefined ? value : `${CAUSE_PREFIX}${cause}`;
  }
}

const UNTRANSLATED = new MessageTranslator([], [], [], []);

function codeOfKey(english: string): string {
  return ERROR_CODE.exec(english)?.[0] ?? '';
}

function frenchTranslator(): MessageTranslator {
  const paired = <Key extends string>(catalogue: Readonly<Record<Key, string>>, translations: Readonly<Partial<Record<Key, string>>>): MessagePair[] =>
    (Object.entries(translations) as [Key, string][]).map(([key, translated]) => [catalogue[key], `${codeOfKey(catalogue[key])}${translated}`]);
  return new MessageTranslator([...paired(ORACLE_ERRORS, FRENCH_ERRORS), ...paired(KUP_ERRORS, FRENCH_CARTRIDGE_ERRORS), ...FRENCH_UNCATALOGUED_ERRORS], FRENCH_VALUE_ERROR_CAUSES, FRENCH_FEEDBACK, FRENCH_CLIENT_TEXTS);
}

const TRANSLATOR_FACTORIES: Readonly<Record<string, () => MessageTranslator>> = { FRENCH: frenchTranslator };
const translators = new Map<string, MessageTranslator>();

export function messageTranslatorOf(language: string): MessageTranslator {
  const factory = TRANSLATOR_FACTORIES[language];
  if (factory === undefined) return UNTRANSLATED;
  const known = translators.get(language) ?? factory();
  translators.set(language, known);
  return known;
}
