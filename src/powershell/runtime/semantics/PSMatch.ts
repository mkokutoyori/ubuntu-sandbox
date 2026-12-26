import type { PSValue } from '../PSEnvironment';

type Capture = Record<string, PSValue>;

const displayedAsItsValue = (fields: Capture): PSValue =>
  Object.defineProperty(fields, 'toString', { value: () => String(fields.Value), enumerable: false }) as unknown as PSValue;

function groupObject(name: string, value: string | undefined, index: number): PSValue {
  const captured = { Index: value === undefined ? 0 : index, Length: value?.length ?? 0, Value: value ?? '' };
  return displayedAsItsValue({
    Success: value !== undefined, Name: name, Captures: (value === undefined ? [] : [displayedAsItsValue({ ...captured })]) as PSValue, ...captured,
  });
}

export const NO_MATCH = (): PSValue => displayedAsItsValue({ Groups: [] as PSValue, Success: false, Name: '0', Captures: [] as PSValue, Index: 0, Length: 0, Value: '' });

export function matchObject(match: RegExpExecArray | RegExpMatchArray): PSValue {
  const start = match.index ?? 0;
  const names = Object.keys(match.groups ?? {});
  const unnamed = match.length - names.length;
  const nameOf = (position: number): string => (position < unnamed ? String(position) : names[position - unnamed]);
  const groups = [...match].map((value, position) =>
    groupObject(nameOf(position), value, start + Math.max(0, match[0].indexOf(value ?? ''))));
  for (const name of names) {
    Object.defineProperty(groups, name, { value: groupObject(name, match.groups?.[name], start + Math.max(0, match[0].indexOf(match.groups?.[name] ?? ''))), enumerable: false });
  }
  const own = { Index: start, Length: match[0].length, Value: match[0] };
  return displayedAsItsValue({ Groups: groups as PSValue, Success: true, Name: '0', Captures: [displayedAsItsValue({ ...own })] as PSValue, ...own });
}
