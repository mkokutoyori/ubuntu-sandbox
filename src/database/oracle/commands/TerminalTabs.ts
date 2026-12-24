const TAB_STOP = 8;

const INTERIOR_BLANKS = / {2,}(?=\S)/g;

const nextTabStop = (column: number): number => (Math.floor(column / TAB_STOP) + 1) * TAB_STOP;

export function blanksToTabs(line: string): string {
  return line.replace(INTERIOR_BLANKS, (run: string, offset: number) => {
    const end = offset + run.length;
    let written = '';
    let column = offset;
    for (let stop = nextTabStop(column); stop <= end; stop = nextTabStop(column)) {
      written += stop - column >= 2 ? '\t' : ' ';
      column = stop;
    }
    return written + ' '.repeat(end - column);
  });
}
