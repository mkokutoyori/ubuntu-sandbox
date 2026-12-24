import { poolAddressCount, type IpPool, type IpPoolAllocator } from '../../../nat/IpPool';
import { blocksPerAddress, type PortBlockTable, type PortBlockView } from '../../../nat/PortBlocks';

export interface BlockPoolView {
  readonly id: number;
  readonly pool: IpPool;
  readonly table: PortBlockTable;
}

const KERNEL_REFERENCES = 2;
const IDLE_POOL_REFERENCES = 3;

const VIEWS = ['summary', 'pba', 'nat-ip', 'user'] as const;

export type IppoolListView = typeof VIEWS[number];

export function isIppoolListView(word: string): word is IppoolListView {
  return (VIEWS as readonly string[]).includes(word);
}

export function blockPoolsOf(pools: IpPoolAllocator): readonly BlockPoolView[] {
  return pools.all().flatMap((pool, at) => {
    const table = pools.portBlocks(pool.name);
    return table === undefined ? [] : [{ id: at + 1, pool, table }];
  });
}

export function renderBlockPools(view: IppoolListView, pools: readonly BlockPoolView[], vdom: string): string {
  switch (view) {
    case 'pba': return each(pools, blocks => blocks.map(block =>
      `user ${block.user}, ${block.address}, ${block.firstPort}-${block.lastPort}, idx=${block.index}, use=${block.sessions + KERNEL_REFERENCES}`));
    case 'nat-ip': return each(pools, blocks => countedBy(blocks, block => block.address)
      .map(([address, held]) => `NAT-IP ${address}, pba=${held}, use=${held + KERNEL_REFERENCES}`));
    case 'user': return each(pools, blocks => countedBy(blocks, block => block.user)
      .map(([user, held]) => `User-IP ${user}, pba=${held}, use=${held + KERNEL_REFERENCES}`));
    default: return [`list ippool info:(vf=${vdom})`, ...pools.flatMap(summary)].join('\n');
  }
}

export function renderAllPools(pools: readonly IpPool[], vdom: string): string {
  return [`vdom:${vdom} owns ${pools.length} ippool(s)`,
    ...pools.flatMap(pool => [`name:${pool.name}  id: 0`, `type:${pool.type}`, `nat-ip-range:${pool.startIP}-${pool.endIP}`, ''])].join('\n');
}

function each(pools: readonly BlockPoolView[], lines: (blocks: readonly PortBlockView[]) => readonly string[]): string {
  return pools.flatMap(({ table }) => lines(table.blocks())).join('\n');
}

function countedBy(blocks: readonly PortBlockView[], keyOf: (block: PortBlockView) => string): readonly (readonly [string, number])[] {
  const counts = new Map<string, number>();
  for (const block of blocks) counts.set(keyOf(block), (counts.get(keyOf(block)) ?? 0) + 1);
  return [...counts];
}

function summary({ id, pool, table }: BlockPoolView): readonly string[] {
  const blocks = table.blocks();
  const inUse = blocks.filter(block => block.sessions > 0).length;
  const perAddress = blocksPerAddress(pool);
  const total = perAddress * poolAddressCount(pool);
  const clients = countedBy(blocks, block => block.user).length;
  const { allocations, reuses } = table.counters();
  return [
    `ippool ${pool.name}: id=${id}, block-sz=${pool.blockSize}, num-block=${pool.blocksPerUser}, fixed-port=no, use=${IDLE_POOL_REFERENCES + clients}`,
    `      nat ip-range=${pool.startIP}-${pool.endIP} start-port=${pool.startPort}, num-pba-per-ip=${perAddress}`,
    `      clients=${clients}, inuse-NAT-IPs=${countedBy(blocks, block => block.address).length}`,
    `      total-PBAs=${total}, inuse-PBAs=${inUse}, expiring-PBAs=${blocks.length - inUse}, free-PBAs=${(100 * (total - inUse) / total).toFixed(2)}%`,
    `      allocate-PBA-times=${allocations}, reuse-PBA-times=${reuses}`,
  ];
}
