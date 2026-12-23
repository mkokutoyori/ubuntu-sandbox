import { choice, count, enable, refList, word, type FortiAttributeSpec, type FortiObjectView, type FortiRejection, type FortiTableSpec } from './types';
import { CUSTOM_CATEGORIES, FORTIGUARD_CATEGORIES } from '../../../inspection/UrlCategories';
import { quarantineSeconds } from '../../../policy/BannedSources';
import { invalidQuarantineExpiry } from './rejections';

const WEB_CATEGORY_ACTIONS = [
  { keyword: 'block', description: 'Block access.' },
  { keyword: 'authenticate', description: 'Authenticate user before allowing access.' },
  { keyword: 'monitor', description: 'Allow access while logging the action.' },
  { keyword: 'warning', description: 'Allow access after warning the user.' },
];

const DNS_CATEGORY_ACTIONS = [
  { keyword: 'block', description: 'Block DNS requests matching the category.' },
  { keyword: 'monitor', description: 'Allow DNS requests matching the category and log the result.' },
];

const WARNED_CATEGORIES = [2, 7, 8, 9, 11, 12, 13, 14, 15, 16, 0, 57, 63, 64, 65, 66, 67];
const BLOCKED_CATEGORIES = [26, 61, 86, 88, 90, 91, 96, 98, 99, 83];
const MONITORED_CATEGORIES = [4, 1, 3, 5, 59, 62, 6];
const MONITORED_ON_NEW_PROFILE = 12;
const DNS_BLOCKED_CATEGORIES = [26, 61, 86, 88];

type EntrySettings = Readonly<Record<string, readonly string[]>>;

function numbered(entries: readonly EntrySettings[]): Readonly<Record<string, EntrySettings>> {
  return Object.fromEntries(entries.map((settings, index) => [String(index + 1), settings]));
}

const categorySettings = (category: number, action?: string): EntrySettings =>
  ({ category: [String(category)], ...(action === undefined ? {} : { action: [action] }) });

const NEW_WEB_PROFILE_FILTERS = numbered([
  ...WARNED_CATEGORIES.map(category => categorySettings(category, category === MONITORED_ON_NEW_PROFILE ? undefined : 'warning')),
  ...BLOCKED_CATEGORIES.map(category => categorySettings(category, 'block')),
  ...MONITORED_CATEGORIES.map(category => categorySettings(category)),
]);

const NEW_DNS_PROFILE_FILTERS = numbered(DNS_BLOCKED_CATEGORIES.map(category => categorySettings(category, 'block')));

const DUPLICATE_CATEGORY = -617;
const INVALID_DNS_CATEGORY = -600;
const INVALID_WEB_CATEGORY = -89;
const INVALID_WARN_DURATION = -607;

const isCategory = (value: string): boolean => FORTIGUARD_CATEGORIES.has(Number(value)) || CUSTOM_CATEGORIES.has(Number(value));

function filterHoldingCategory(category: string, entry: FortiObjectView | undefined): FortiObjectView | undefined {
  return entry?.parentObject()?.childEntries('filters').find(other => other.key !== entry.key && field(other, 'category') === category);
}

function invalidWebCategory(value: string, entry?: FortiObjectView): FortiRejection | null {
  const refusal = `node_check_object fail! for category ${value}`;
  if (!isCategory(value)) return { lines: [`Invalid category ID: ${value}`, refusal], code: INVALID_WEB_CATEGORY };
  if (filterHoldingCategory(value, entry) === undefined) return null;
  return { lines: [`Invalid category ID '${value}': Duplicate or Group 'Fortiguard' not included.`, refusal], code: INVALID_WEB_CATEGORY };
}

function invalidDnsCategory(value: string, entry?: FortiObjectView): FortiRejection | null {
  const refusal = `node_check_object fail! for category ${value}`;
  if (!isCategory(value)) return { lines: [`Error: category '${value}' is not a valid category ID.`, refusal], code: INVALID_DNS_CATEGORY };
  if (filterHoldingCategory(value, entry) === undefined) return null;
  return { lines: ['Error: the category is already set in another filter.', refusal], code: DUPLICATE_CATEGORY };
}

function invalidWarnDuration(value: string): FortiRejection | null {
  return invalidQuarantineExpiry(value) === null && quarantineSeconds(value) > 0 ? null
    : { lines: [`node_check_object fail! for warn-duration ${value}`], code: INVALID_WARN_DURATION };
}

const field = (entry: FortiObjectView, name: string): string => entry.effective(name)[0] ?? '';

const filterActs = (...actions: readonly string[]) => (object: FortiObjectView): boolean => actions.includes(field(object, 'action'));

function filterCategories(renderOrder: number, attributes: readonly FortiAttributeSpec[], createdEntries: Readonly<Record<string, EntrySettings>>): FortiTableSpec {
  return {
    path: ['filters'],
    kind: 'table',
    keyType: 'integer',
    ordered: true,
    scope: 'vdom',
    accessGroup: 'utmgrp',
    renderOrder,
    help: 'FortiGuard category filter table.',
    createdEntries,
    attributes: [
      { name: 'id', help: 'ID number.', quoted: false, readOnly: true, parts: [{ name: 'id', type: 'INT', description: 'ID number.', range: [0, 255] }] },
      ...attributes,
    ],
    onCommit(object) {
      const category = field(object, 'category') || '0';
      const holder = filterHoldingCategory(category, object);
      if (holder !== undefined) return `Error: the category ${category} is already set in another filter id=${holder.key}.\nobject check operator error, ${DUPLICATE_CATEGORY}, discard the setting`;
      if (field(object, 'action') === 'authenticate' && object.effective('auth-usr-grp').length === 0) return 'object check operator error, -149, discard the setting';
      return undefined;
    },
  };
}

export const WEB_CATEGORY_FILTERS = filterCategories(413, [
  { ...count('category', 'Categories and groups the filter examines.', 0, 255, 0), rejects: invalidWebCategory },
  choice('action', 'Action to take for matches.', WEB_CATEGORY_ACTIONS, 'monitor'),
  { ...word('warn-duration', 'Duration of warnings.', '5m'), quoted: false, availableWhen: filterActs('warning', 'authenticate'), rejects: invalidWarnDuration },
  { ...refList('auth-usr-grp', 'Groups with permission to authenticate.', ['user group']), datasourceReference: true, availableWhen: filterActs('authenticate') },
  enable('log', 'Enable/disable logging.', true),
  { ...choice('warning-prompt', 'Warning prompts in each category or each domain.', [
    { keyword: 'per-domain', description: 'Per-domain warnings.' },
    { keyword: 'per-category', description: 'Per-category warnings.' },
  ], 'per-category'), availableWhen: filterActs('warning') },
  { ...choice('warning-duration-type', 'Re-display warning after closing browser or after a timeout.', [
    { keyword: 'session', description: 'After session ends.' },
    { keyword: 'timeout', description: 'After timeout occurs.' },
  ], 'timeout'),
  availableWhen: object => field(object, 'action') === 'warning' && field(object, 'warning-prompt') === 'per-domain',
  unimplementedValues: { session: 'the browser session of a client is not observable from the firewall here, so the warning could not come back when it closes.' } },
], NEW_WEB_PROFILE_FILTERS);

export const DNS_CATEGORY_FILTERS = filterCategories(423, [
  { ...count('category', 'Category number.', 0, 255, 0), rejects: invalidDnsCategory },
  choice('action', 'Action to take for DNS requests matching the category.', DNS_CATEGORY_ACTIONS, 'monitor'),
  { ...enable('log', 'Enable/disable DNS filter logging for this DNS profile.', true), availableWhen: filterActs('block') },
], NEW_DNS_PROFILE_FILTERS);
