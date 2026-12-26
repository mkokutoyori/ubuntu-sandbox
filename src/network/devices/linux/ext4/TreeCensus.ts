export interface TreeCensus {
  regular: number;
  directories: number;
  characterDevices: number;
  blockDevices: number;
  fifos: number;
  symbolicLinks: number;
  fastSymbolicLinks: number;
  sockets: number;
  extraLinks: number;
}

export const emptyCensus = (): TreeCensus => (
  { regular: 0, directories: 0, characterDevices: 0, blockDevices: 0, fifos: 0, symbolicLinks: 0, fastSymbolicLinks: 0, sockets: 0, extraLinks: 0 });

export const inodesOf = (census: TreeCensus): number => (
  census.regular + census.directories + census.characterDevices + census.blockDevices + census.fifos + census.symbolicLinks + census.sockets);
