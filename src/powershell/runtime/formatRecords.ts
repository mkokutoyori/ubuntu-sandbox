import type { PSValue } from './PSEnvironment';
import { declaredAs } from './PSExpansion';
import { PSRuntimeError } from './PSRuntimeError';

const FORMAT_NAMESPACE = 'Microsoft.PowerShell.Commands.Internal.Format';
const CLASS_ID = 'ClassId2e4f51ef21dd47e99d3c952918aff9cd';

const CLASS_IDS = {
  FormatStartData: '033ecb2bc07a4d43b5ef94ed5a35d280',
  GroupStartData: '9e210fe47d09416682b841769c78b8a3',
  FormatEntryData: '27c87ef9bbda4f709f6b4002fa4af63c',
  GroupEndData: '4ec4f0187cb04f4cb6973460dfe252df',
  FormatEndData: 'cf522b78d86c486691226b40aa69e95c',
} as const;

type FormatRecordKind = keyof typeof CLASS_IDS;

interface FormatShape {
  readonly headerInfo: string;
  readonly command: string;
}

const SHAPES: ReadonlyMap<string, FormatShape> = new Map([
  ['format-table', { headerInfo: 'TableHeaderInfo', command: 'format-table' }],
  ['format-list', { headerInfo: 'ListViewHeaderInfo', command: 'format-list' }],
  ['format-wide', { headerInfo: 'WideViewHeaderInfo', command: 'format-wide' }],
  ['format-custom', { headerInfo: 'ComplexViewHeaderInfo', command: 'format-complex' }],
]);

interface FormatRecordOrigin {
  readonly kind: FormatRecordKind;
  readonly rendered: string;
  readonly length: number;
  readonly command: string;
}

const origins = new WeakMap<object, FormatRecordOrigin>();

const READS_FORMATTED_TEXT = /^(?:out-|format-|tee-object$)/;

export const isFormatCommand = (name: string): boolean => SHAPES.has(name);

export const readsFormattedText = (name: string): boolean => READS_FORMATTED_TEXT.test(name);

export function formatRecords(formatCommand: string, rendered: string, entries: number): PSValue[] {
  const shape = SHAPES.get(formatCommand)!;
  const length = entries + 4;
  const record = (kind: FormatRecordKind): Record<string, PSValue> => {
    const shapeInfo = kind === 'FormatStartData' ? `${FORMAT_NAMESPACE}.${shape.headerInfo}` : null;
    const fields: Record<string, PSValue> = kind === 'FormatEntryData'
      ? { [CLASS_ID]: CLASS_IDS[kind], formatEntryInfo: null, outOfBand: false, writeStream: 'None' }
      : {
        [CLASS_ID]: CLASS_IDS[kind],
        ...(kind === 'FormatStartData' ? { pageHeaderEntry: null, pageFooterEntry: null, autosizeInfo: null } : {}),
        ...(kind === 'FormatStartData' || kind === 'GroupStartData' ? { shapeInfo } : {}),
        groupingEntry: null,
      };
    const typed = declaredAs(fields, `${FORMAT_NAMESPACE}.${kind}`);
    origins.set(typed, { kind, rendered, length, command: kind === 'FormatStartData' ? shape.command : 'format-*' });
    return typed;
  };
  return [
    record('FormatStartData'), record('GroupStartData'),
    ...Array.from({ length: entries }, () => record('FormatEntryData')),
    record('GroupEndData'), record('FormatEndData'),
  ];
}

const originOf = (value: PSValue): FormatRecordOrigin | undefined =>
  value !== null && typeof value === 'object' ? origins.get(value) : undefined;

const EXPECTED_STATE: Record<FormatRecordKind, readonly [string, string]> = {
  FormatStartData: ['reset', 'formatting'],
  GroupStartData: ['formatting', 'group'],
  FormatEntryData: ['group', 'group'],
  GroupEndData: ['group', 'formatting'],
  FormatEndData: ['formatting', 'reset'],
};

export function displayedFormatRecords(result: PSValue): PSValue {
  const items = Array.isArray(result) ? result : [result];
  const first = originOf(items[0]);
  if (first === undefined || !items.every((item) => originOf(item) !== undefined)) return result;
  let state = 'reset';
  for (const item of items) {
    const { kind, command } = originOf(item)!;
    const [expected, next] = EXPECTED_STATE[kind];
    if (state !== expected) {
      throw new PSRuntimeError(`out-lineoutput: The object of type "${FORMAT_NAMESPACE}.${kind}" is not valid or not in the correct sequence. This is likely caused by a user-specified "${command}" command which is conflicting with the default formatting.`);
    }
    state = next;
  }
  return items.length === first.length ? first.rendered : result;
}
