import { padToWidth } from '@/network/devices/shells/cli/TextTable';

const PADDED = 39;

export type LabelledValue = readonly [string, string | number];

export const cell = (left: LabelledValue, right?: LabelledValue): string => {
  const written = ([label, value]: LabelledValue): string => `${padToWidth(label, 13)}: ${value}`;
  return right === undefined ? written(left) : `${padToWidth(written(left), PADDED)}${written(right)}`;
};

export function sessionDuration(milliseconds: number): string {
  const total = Math.max(0, Math.floor(milliseconds / 1000));
  const padded = (value: number): string => String(value).padStart(2, '0');
  const days = Math.floor(total / 86400);
  return `${days > 0 ? `${days}d ` : ''}${Math.floor((total % 86400) / 3600)}h:${padded(Math.floor((total % 3600) / 60))}m:${padded(total % 60)}s`;
}
