import type { ResultSet } from '../../engine/executor/ResultSet';
import type { DescribedColumn } from '../commands/RelationColumns';
import type { DirectPathReply, DirectPathRequest } from './DirectPathLoad';

export interface LoadServer {
  readonly schema: string;
  query(sql: string, cursorText?: string): ResultSet;
  describe(relation: string): readonly DescribedColumn[] | null;
  directPath(request: DirectPathRequest): DirectPathReply;
}
