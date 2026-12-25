export interface FileBlock {
  readonly fileNo: number;
  readonly block: number;
}

export function fileBlocksText(blocks: ReadonlyArray<FileBlock>): string {
  return blocks.map(({ fileNo, block }) => `${fileNo}:${block}`).join(',');
}

export function parseFileBlocks(text: string | undefined): FileBlock[] {
  return (text ?? '').split(',').filter(entry => entry !== '').map(entry => {
    const [fileNo, block] = entry.split(':').map(Number);
    return { fileNo, block };
  });
}
