const PORTMAP_PORT = 111;
const RPC_VERSION = 2;
const MESSAGE_BYTES = 32;
const TRUNCATED = ' [|sunrpc]';

const PROCEDURES: Readonly<Record<number, string>> = { 0: 'null', 1: 'set', 2: 'unset', 3: 'getport', 4: 'dump', 5: 'call' };
const PROCEDURES_WITH_PROGRAM = new Set([1, 2, 3, 5]);

export interface SunrpcContext {
  readonly numeric: boolean;
  readonly source: string;
  readonly destination: string;
  readonly host: (address: string) => string;
  readonly program: (number: number) => string | null;
}

function word(bytes: readonly number[], at: number): number {
  return ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0;
}

export function sunrpcCallText(bytes: readonly number[], length: number, ctx: SunrpcContext): string {
  if (bytes.length < MESSAGE_BYTES) return TRUNCATED;
  const xid = `0x${word(bytes, 0).toString(16)}`;
  const destinationId = ctx.numeric ? `0x${PORTMAP_PORT.toString(16)}` : 'sunrpc';
  const procedure = word(bytes, 20);
  let text = `${ctx.host(ctx.source)}.${xid} > ${ctx.host(ctx.destination)}.${destinationId}: ${length}`;
  text += ` ${PROCEDURES[procedure] ?? ` proc #${procedure}`}`;
  const version = word(bytes, 8);
  if (version !== RPC_VERSION) text += ` [rpcver ${version}]`;
  if (PROCEDURES_WITH_PROGRAM.has(procedure)) {
    const program = word(bytes, 12);
    text += ` ${ctx.numeric ? program : ctx.program(program) ?? `#${program}`}.${word(bytes, 16)}`;
  }
  return text;
}
