import type { OfferedUpdate } from './WindowsUpdateAgent';

type Criterion = (update: OfferedUpdate) => boolean;

const flag = (read: (update: OfferedUpdate) => boolean) => (value: string): Criterion => (update) => read(update) === (value === '1');
const text = (read: (update: OfferedUpdate) => string) => (value: string): Criterion => (update) => read(update).toLowerCase() === value.toLowerCase();

const CRITERIA: Readonly<Record<string, { readonly quoted: boolean; readonly build: (value: string) => Criterion }>> = {
  type: { quoted: true, build: text(() => 'Software') },
  deploymentaction: { quoted: true, build: text(() => 'Installation') },
  updateid: { quoted: true, build: text((update) => update.updateId) },
  isassigned: { quoted: false, build: flag(() => true) },
  browseonly: { quoted: false, build: flag(() => false) },
  autoselectonwebsites: { quoted: false, build: flag(() => true) },
  revisionnumber: { quoted: false, build: (value) => () => value === '1' },
  isinstalled: { quoted: false, build: flag((update) => update.installed) },
  ishidden: { quoted: false, build: flag(() => false) },
  ispresent: { quoted: false, build: flag((update) => update.installed || update.rebootRequired) },
  rebootrequired: { quoted: false, build: flag((update) => update.rebootRequired) },
};

const TERM = /^(\w+)\s*(!?=)\s*(?:'([^']*)'|(\d+))$/;
const CATEGORY_TERM = /^CategoryIDs\s+contains\s+'([^']*)'$/i;

function parseTerm(term: string): Criterion | null {
  const category = CATEGORY_TERM.exec(term);
  if (category !== null) return (update) => update.categoryId.toLowerCase() === category[1].toLowerCase();
  const [, name, operator, quoted, number] = TERM.exec(term) ?? [];
  const known = name === undefined ? undefined : CRITERIA[name.toLowerCase()];
  if (known === undefined || known.quoted !== (quoted !== undefined)) return null;
  if (operator === '!=' && name.toLowerCase() !== 'type') return null;
  const criterion = known.build(quoted ?? number);
  return operator === '=' ? criterion : (update) => !criterion(update);
}

export function parseUpdateCriteria(criteria: string): Criterion | null {
  const alternatives = criteria.split(/\s+or\s+/i).map((branch) => {
    const bare = branch.trim().replace(/^\((.*)\)$/, '$1');
    const terms = bare.split(/\s+and\s+/i).map((term) => parseTerm(term.trim()));
    return terms.includes(null) ? null : (terms as Criterion[]);
  });
  if (alternatives.includes(null)) return null;
  return (update) => (alternatives as Criterion[][]).some((terms) => terms.every((term) => term(update)));
}
