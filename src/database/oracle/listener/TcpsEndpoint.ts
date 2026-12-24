export interface TcpsEndpoint {
  readonly port: number;
  readonly walletDirectory: string;
}

function squeeze(text: string): string {
  return text.replace(/\s+/g, '').toUpperCase();
}

export function parseTcpsEndpoint(listenerOra: string): TcpsEndpoint | null {
  const compact = squeeze(listenerOra);
  const address = /\(ADDRESS=\(PROTOCOL=TCPS\)[^]*?\(PORT=(\d+)\)\)|\(ADDRESS=\([^()]*\)*?\(PORT=(\d+)\)\(PROTOCOL=TCPS\)\)/.exec(compact);
  const port = address === null ? null : Number.parseInt(address[1] ?? address[2], 10);
  const raw = /WALLET_LOCATION\s*=\s*\(\s*SOURCE\s*=\s*\(\s*METHOD\s*=\s*FILE\s*\)\s*\(\s*METHOD_DATA\s*=\s*\(\s*DIRECTORY\s*=\s*([^)\s]+)\s*\)/i.exec(listenerOra);
  if (port === null || Number.isNaN(port) || raw === null) return null;
  return { port, walletDirectory: raw[1] };
}
