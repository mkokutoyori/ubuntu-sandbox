export function channelTally(index: number, count: number, channels: number): number | undefined {
  return index + channels < count ? undefined : Math.floor(index / channels) + 1;
}

export function withChannelTallies(objects: ReadonlyArray<ReadonlyArray<string>>, channels: number, closing: (count: number) => string): string[] {
  return objects.flatMap((lines, index) => {
    const tally = channelTally(index, objects.length, channels);
    return tally === undefined ? lines : [...lines, closing(tally), ''];
  });
}
