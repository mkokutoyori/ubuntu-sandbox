import type { CommandHandler, CommandSpec } from '@/cli/CommandTable';
import { CliInvalidInput } from '../cli/CliDiagnostic';
import {
  criterionLine, parseMapDate, type CertificateCriterion, type CertificateMap, type DateField, type DateOperator, type NameField, type NameOperator,
} from '../../router/pki/CertificateMap';

export const CERTIFICATE_MAP_MODE = 'config-ca-certificate-map';

export interface CertificateMapHost {
  maps(): CertificateMap[];
  replace(maps: CertificateMap[]): void;
  select(map: CertificateMap | null): void;
  selected(): CertificateMap | null;
  clockOffsetMinutes(): number;
}

const NAME_FIELDS: Readonly<Record<NameField, string>> = {
  'alt-subject-name': 'Subject alternative name', 'issuer-name': 'Issuer name', name: 'Any subject name', 'serial-number': 'Certificate serial number',
  'subject-name': 'Subject name', 'unstructured-subject-name': 'Unstructured subject name',
};
const DATE_FIELDS: Readonly<Record<DateField, string>> = { 'expires-on': 'Date at which the certificate expires', 'valid-start': 'Date at which the certificate becomes valid' };
const NAME_OPERATORS: Readonly<Record<NameOperator, string>> = { co: 'contains', eq: 'equal', nc: 'does not contain', ne: 'not equal' };
const DATE_OPERATORS: Readonly<Record<DateOperator, string>> = { eq: 'equal', ge: 'greater than or equal to', lt: 'less than', ne: 'not equal' };

const entries = <K extends string>(table: Readonly<Record<K, string>>): [K, string][] => Object.entries(table) as [K, string][];

export function certificateMapSpecs(host: () => CertificateMapHost): CommandSpec[] {
  const criterion = (field: string, about: string, operator: string, meaning: string, read: (text: string) => CertificateCriterion | null): CommandSpec => {
    const change = (keep: boolean): CommandHandler => (_session, args) => {
      const wanted = read(args.value.trim());
      if (wanted === null) throw new CliInvalidInput({ token: args.value });
      const criteria = host().selected()?.criteria;
      const at = criteria?.findIndex((known) => criterionLine(known) === criterionLine(wanted)) ?? -1;
      if (at >= 0 && !keep) criteria?.splice(at, 1);
      if (at < 0 && keep) criteria?.push(wanted);
      return '';
    };
    return {
      id: `certificate-map-${field}-${operator}`, modes: [CERTIFICATE_MAP_MODE], minPrivilege: 15, description: meaning,
      path: [field, operator, { name: 'value', type: 'REST', literal: 'LINE', description: 'Value to compare with' }],
      run: change(true), undo: change(false),
    };
  };
  return [
    {
      id: 'crypto-pki-certificate-map', modes: ['config'], minPrivilege: 15, enters: CERTIFICATE_MAP_MODE,
      path: ['crypto', 'pki', 'certificate', 'map', { name: 'label', type: 'WORD', description: 'Certificate map label' },
        { name: 'sequence', type: 'INT', range: [1, 65535], description: 'Sequence to insert to/delete from existing certificate map entry' }],
      description: 'Define certificate attributes map',
      run: (_session, args) => {
        const sequence = Number(args.sequence);
        const known = host().maps().find((map) => map.label === args.label && map.sequence === sequence);
        const map = known ?? { label: args.label, sequence, criteria: [] };
        if (!known) host().replace([...host().maps(), map].sort((a, b) => (a.label === b.label ? a.sequence - b.sequence : 0)));
        host().select(map);
        return '';
      },
      undo: (_session, args) => {
        host().replace(host().maps().filter((map) => map.label !== args.label || map.sequence !== Number(args.sequence)));
        return '';
      },
    },
    ...entries(NAME_FIELDS).flatMap(([field, about]) => entries(NAME_OPERATORS).map(([operator, meaning]) =>
      criterion(field, about, operator, meaning, (value) => ({ kind: 'name', field, operator, value })))),
    ...entries(DATE_FIELDS).flatMap(([field, about]) => entries(DATE_OPERATORS).map(([operator, meaning]) =>
      criterion(field, about, operator, meaning, (value) => {
        const atMs = parseMapDate(value, host().clockOffsetMinutes());
        return atMs === null ? null : { kind: 'date', field, operator, value, atMs };
      }))),
  ];
}
