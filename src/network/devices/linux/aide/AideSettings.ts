import { PcrePattern } from '../regex/PcrePattern';
import {
  ATTRIBUTES, AVAILABLE_HASHES, attributeBit, attributeSet, type AttributeSet,
} from './AideAttributes';
import type { ConfigPlace } from './AideLog';
import type { AideUrl } from './AideUrl';

export const REPORT_LEVELS = [
  'minimal', 'summary', 'database_attributes', 'list_entries', 'changed_attributes', 'added_removed_attributes', 'added_removed_entries',
] as const;

export type ReportLevel = (typeof REPORT_LEVELS)[number];

export const reportRank = (level: ReportLevel): number => REPORT_LEVELS.indexOf(level);

export interface ReportOptions {
  level: ReportLevel;
  detailedInit: boolean;
  base16: boolean;
  quiet: boolean;
  append: boolean;
  summarizeChanges: boolean;
  grouped: boolean;
  ignoredFlags: number;
  ignoredAdded: AttributeSet;
  ignoredRemoved: AttributeSet;
  ignoredChanged: AttributeSet;
  forced: AttributeSet;
}

export interface ReportTarget extends Readonly<ReportOptions> {
  readonly url: AideUrl;
  readonly place: ConfigPlace;
}

export interface DatabaseTarget {
  readonly url: AideUrl;
  readonly place: ConfigPlace;
}

export type DatabaseRole = 'database_in' | 'database_out' | 'database_new';

const EXTENDED = attributeSet('acl', 'selinux', 'xattrs', 'e2fsattrs', 'capabilities');
const COMMON = attributeSet('perm', 'ftype', 'inode', 'linkcount', 'uid', 'gid') | EXTENDED;

export class AideSettings {
  readonly databases: Partial<Record<DatabaseRole, DatabaseTarget>> = {};
  readonly reports: ReportTarget[] = [];
  readonly groups = new Map<string, AttributeSet>();
  readonly definitions = new Map<string, string | null>();
  readonly includeEnvironment = new Map<string, string>();
  readonly report: ReportOptions = {
    level: 'changed_attributes', detailedInit: false, base16: false, quiet: false, append: false, summarizeChanges: true, grouped: true,
    ignoredFlags: 0, ignoredAdded: 0n, ignoredRemoved: 0n, ignoredChanged: 0n, forced: 0n,
  };
  storedAttributes: AttributeSet = attributeSet('filename', 'attr', 'perm', 'inode');
  databaseHashes: AttributeSet = AVAILABLE_HASHES;
  databaseMetadata = true;
  gzipDatabase = false;
  warnsDeadSymlinks = false;
  keepsSymlinkAcl = false;
  rootPrefix: string | null = null;
  version: string | null = null;
  limit: PcrePattern | null = null;

  constructor() {
    for (const entry of ATTRIBUTES) if (entry.configName !== null) this.groups.set(entry.configName, attributeBit(entry.key));
    this.groups.set('R', COMMON | attributeSet('size', 'linkname', 'mtime', 'ctime', 'md5'));
    this.groups.set('L', COMMON | attributeSet('linkname'));
    this.groups.set('>', COMMON | attributeSet('sizeg', 'linkname'));
    this.groups.set('H', AVAILABLE_HASHES);
    this.groups.set('X', EXTENDED);
    this.groups.set('E', 0n);
  }

  get prefix(): string {
    return this.rootPrefix ?? '';
  }
}
