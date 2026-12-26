import { renderDistinguishedName, type NameAttribute } from '@/network/pki/der/DistinguishedName';
import { objectByText } from '@/network/pki/der/objectIdentifiers';

const MULTIVALUED_HINT = "Hint: a '+' in a value string needs be escaped using '\\' else a new member of a multi-valued RDN is expected";

export function nameFromOption(prog: string, text: string, what = 'subject'): { readonly subject: string; readonly warnings: readonly string[] } | { readonly refusal: string } {
  if (!text.startsWith('/')) {
    return {
      refusal: `${prog}: ${what} name is expected to be in the format /type0=value0/type1=value1/type2=... where characters may be escaped by \\. `
        + `This name is not in that format: '${text}'`,
    };
  }
  const names: NameAttribute[] = [];
  const warnings: string[] = [];
  let follows = false;
  let at = 1;
  while (at < text.length) {
    const equals = text.indexOf('=', at);
    if (equals < 0) return { refusal: [...warnings, `${prog}: Missing '=' after RDN type string '${text.slice(at)}' in ${what} name string`].join('\n') };
    const type = text.slice(at, equals);
    let value = '';
    for (at = equals + 1; at < text.length && text[at] !== '/' && text[at] !== '+'; at++) {
      if (text[at] === '\\' && ++at >= text.length) return { refusal: [...warnings, `${prog}: Escape character at end of ${what} name string`].join('\n') };
      value += text[at];
    }
    const joined = follows;
    follows = text[at] === '+';
    at++;
    const known = objectByText(type)?.shortName;
    if (known === undefined) {
      warnings.push(`${prog}: Skipping unknown ${what} name attribute "${type}"`, ...(joined ? [MULTIVALUED_HINT] : []));
    } else if (value === '') warnings.push(`${prog}: No value provided for ${what} name attribute "${type}", skipped`);
    else names.push({ type: known, value, ...(joined ? { joined } : {}) });
  }
  return { subject: renderDistinguishedName(names), warnings };
}
