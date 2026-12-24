import { ORACLE_CONFIG } from '@/database/oracle/OracleConfig';
import { likeRegExp } from '@/database/oracle/functions/likePattern';
import { selectDatafileCopies } from './datafileCopyListing';
import { RMAN_ERRORS, rmanMessage } from './RmanMessages';
import type { BackupSet } from '../catalog/types';
import type { IRmanOracleContext } from '../integration/IRmanOracleContext';

export type DatafileCopyChoice =
  | { readonly copies: readonly BackupSet[] }
  | { readonly refusal: readonly string[] };

const ITEM = /\d+|'[^']*'|"[^"]*"/g;
const unquoted = (text: string): string => text.trim().replace(/^(['"])(.*)\1$/, '$2');

export function requiredDatafileCopies(specification: string, sets: readonly BackupSet[], ctx: IRmanOracleContext): DatafileCopyChoice {
  const choice = chosenDatafileCopies(specification, sets, ctx);
  return 'copies' in choice && choice.copies.length === 0 ? { refusal: [RMAN_ERRORS.RMAN_20230] } : choice;
}

export function chosenDatafileCopies(specification: string, sets: readonly BackupSet[], ctx: IRmanOracleContext): DatafileCopyChoice {
  const all = selectDatafileCopies(sets, ctx, {});
  const tag = /^TAG\s+(.+)$/i.exec(specification)?.[1];
  if (tag !== undefined) {
    const copies = selectDatafileCopies(sets, ctx, { tag: unquoted(tag).toUpperCase() });
    return copies.length === 0 ? { refusal: [RMAN_ERRORS.RMAN_20232] } : { copies };
  }
  const like = /^LIKE\s+(.+)$/i.exec(specification)?.[1];
  if (like !== undefined) {
    const pattern = likeRegExp(unquoted(like));
    return { copies: all.filter(set => set.pieces.some(piece => pattern.test(piece.path))) };
  }
  if (/^ALL$/i.test(specification)) return { copies: all };
  const copies: BackupSet[] = [];
  for (const item of specification.match(ITEM) ?? []) {
    const name = /^\d+$/.test(item) ? null : unquoted(item);
    const path = name === null || name.startsWith('/') ? name : `${ORACLE_CONFIG.HOME}/dbs/${name}`;
    const found = all.filter(set => (path === null ? set.bsKey === Number(item) : set.pieces.some(piece => piece.path === path)));
    if (found.length === 0) return { refusal: [RMAN_ERRORS.RMAN_20230, ...(path === null ? [] : [rmanMessage(RMAN_ERRORS.RMAN_06015, path)])] };
    copies.push(...found.filter(set => !copies.includes(set)));
  }
  return { copies };
}
