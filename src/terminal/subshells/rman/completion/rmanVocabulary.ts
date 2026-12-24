const MOST_TYPED = [
  'backup restore recover list report crosscheck delete change validate configure show run connect exit quit',
  'catalog sql switch duplicate allocate release set spool host startup shutdown register unregister resync reset',
  'create replace print execute alter select describe',
  'database tablespace datafile archivelog controlfile spfile current incremental redundancy recovery backupset copy datafilecopy backuppiece',
  'disk window none on off all schema obsolete need unrecoverable summary by failure incarnation expired',
  'as compressed level cumulative plus input tag format keep until scn sequence time preview validate from to of',
  'retention default device channel autobackup optimization encryption compression parallelism maxsetsize exclude snapshot',
  'available unavailable crosscheck uncatalog noprompt force target auxiliary',
].join(' ').split(' ');

const ABSENT_FROM_THE_REFERENCE: ReadonlySet<string> = new Set([
  'adviseid affinity atall availability cancel catalog_restricted chname clone_cf define display event fail final get idr io job',
  'krb krmtest libparm library link machine mask method misc nocatfov nocfau nodevals noremove notts packages parallelmediarestore',
  'passwordfile plsql rcvman reload renormalize repairid restart rpctest seconds server setlimit shortbanner slaxdebug sleep step',
  'targetfile tdes168 tracking raftlog',
].join(' ').split(' '));

const RANKS: ReadonlyMap<string, number> = new Map([...new Set(MOST_TYPED)].map((word, rank) => [word, rank]));

export function inTypingOrder(words: readonly string[], unlisted: readonly string[]): string[] {
  const rankOf = (word: string): number => RANKS.get(word) ?? RANKS.size;
  return words
    .filter(word => !ABSENT_FROM_THE_REFERENCE.has(word) && (RANKS.has(word) || !unlisted.includes(word)))
    .sort((left, right) => rankOf(left) - rankOf(right) || left.localeCompare(right));
}
