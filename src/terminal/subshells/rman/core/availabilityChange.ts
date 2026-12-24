import { withChannelTallies } from './channelTally';
import { RMAN_ERRORS, rmanMessage } from './RmanMessages';
import type { BackupPiece, BackupSet } from '../catalog/types';

export type AvailabilityStatus = 'AVAILABLE' | 'UNAVAILABLE';
export type RepositoryObjectKind = 'backup piece' | 'archived log' | 'datafile copy' | 'control file copy';

export interface AvailabilityObject {
  readonly kind: RepositoryObjectKind;
  readonly path: string;
  readonly identity: string;
  readonly present: boolean;
  readonly change: (status: AvailabilityStatus | 'EXPIRED') => void;
}

const MISSING_FILE_WARNING: Readonly<Record<RepositoryObjectKind, string>> = {
  'backup piece': RMAN_ERRORS.RMAN_06481,
  'archived log': RMAN_ERRORS.RMAN_06480,
  'datafile copy': RMAN_ERRORS.RMAN_06478,
  'control file copy': RMAN_ERRORS.RMAN_06479,
};

const nameOf = (object: AvailabilityObject): string => `${object.kind} ${object.kind === 'backup piece' ? 'handle' : 'file name'}=${object.path} ${object.identity}`;

export function isCrosscheckable(piece: Pick<BackupPiece, 'status'>): boolean {
  return piece.status !== 'UNAVAILABLE';
}

export function crosscheckableSets(sets: readonly BackupSet[]): BackupSet[] {
  return sets.filter(set => set.pieces.some(isCrosscheckable));
}

export function changeAvailability(objects: readonly AvailabilityObject[], status: AvailabilityStatus, channels: number): string[] {
  const missing = status === 'AVAILABLE' ? objects.filter(object => !object.present) : [];
  const changed = objects.filter(object => !missing.includes(object));
  missing.forEach(object => object.change('EXPIRED'));
  changed.forEach(object => object.change(status));
  return [
    ...missing.map(object => rmanMessage(MISSING_FILE_WARNING[object.kind], object.path)),
    ...missing.flatMap(object => [`changed ${object.kind} expired`, nameOf(object)]),
    ...withChannelTallies(changed.map(object => [`changed ${object.kind} ${status.toLowerCase()}`, nameOf(object)]), channels, count => `Changed ${count} objects to ${status} status`),
    ...(changed.length === 0 ? [''] : []),
  ];
}
