export interface SegmentPlage {
  readonly premier: string;
  readonly dernier: string | null;
}

export function decouperPlages(brut: string, separateur: '-' | 'to'): SegmentPlage[] | null {
  const segments = brut.split(',').map(s => s.trim()).filter(s => s.length > 0);
  if (segments.length === 0) return null;
  const out: SegmentPlage[] = [];
  for (const segment of segments) {
    const parties = separateur === '-'
      ? segment.split('-').map(s => s.trim())
      : segment.split(/\s+to\s+/i).map(s => s.trim());
    if (parties.length === 1) {
      if (!parties[0]) return null;
      out.push({ premier: parties[0], dernier: null });
      continue;
    }
    if (parties.length !== 2 || !parties[0] || !parties[1]) return null;
    out.push({ premier: parties[0], dernier: parties[1] });
  }
  return out;
}

export function completerBorne(premier: string, dernier: string): string {
  if (/[a-zA-Z]/.test(dernier)) return dernier;
  const tete = premier.match(/^(.*?)(\d+)$/);
  if (!tete) return dernier;
  return `${tete[1]}${dernier}`;
}

function splitTrailingNumber(name: string): { stem: string; index: number } | null {
  const parts = name.match(/^(.*?)(\d+)$/);
  return parts ? { stem: parts[1], index: Number(parts[2]) } : null;
}

function numberedMembers(
  names: readonly string[], first: string, last: string | null,
): string[] | null {
  if (last === null || !names.includes(first) || !names.includes(last)) return null;
  const from = splitTrailingNumber(first);
  const to = splitTrailingNumber(last);
  if (!from || !to || from.stem !== to.stem) return null;
  return names
    .map((name) => ({ name, at: splitTrailingNumber(name) }))
    .filter(({ at }) => at?.stem === from.stem && at.index >= from.index && at.index <= to.index)
    .sort((a, b) => a.at!.index - b.at!.index)
    .map(({ name }) => name);
}

const MAX_SUBINTERFACES_PER_RANGE = 4094;

export interface SubinterfaceRange { parent: string; first: number; last: number }

export function parseSubinterfaceRange(segment: SegmentPlage): SubinterfaceRange | null {
  const first = segment.premier.match(/^(.*\d)\.(\d+)$/);
  if (!first) return null;
  const end = segment.dernier === null
    ? first
    : completerBorne(segment.premier, segment.dernier).match(/^(.*\d)\.(\d+)$/);
  if (!end || end[1].replace(/\s+/g, '').toLowerCase() !== first[1].replace(/\s+/g, '').toLowerCase()) return null;
  const range = { parent: first[1], first: Number(first[2]), last: Number(end[2]) };
  const count = range.last - range.first + 1;
  return count >= 1 && count <= MAX_SUBINTERFACES_PER_RANGE ? range : null;
}

export function distinctOutput(outputs: readonly string[]): string {
  return [...new Set(outputs.filter((output) => output.trim() !== ''))].join('\n');
}

export function encapsulationForMember(line: string, member: string, firstMember: string): string {
  const typed = line.match(/^(\s*enc[a-z]*\s+dot1q\s+)(\d+)(.*)$/i);
  const at = member.match(/\.(\d+)$/);
  const start = firstMember.match(/\.(\d+)$/);
  if (!typed || !at || !start) return line;
  return `${typed[1]}${Number(typed[2]) + Number(at[1]) - Number(start[1])}${typed[3]}`;
}

export function etendreEntre(
  noms: readonly string[], premier: string, dernier: string | null,
): string[] | null {
  const numbered = numberedMembers(noms, premier, dernier);
  if (numbered) return numbered.length > 0 ? numbered : null;
  const debut = noms.indexOf(premier);
  if (debut < 0) return null;
  if (dernier === null) return [premier];
  const fin = noms.indexOf(dernier);
  if (fin < 0 || fin < debut) return null;
  return noms.slice(debut, fin + 1);
}
