const TEXT_WIDTH = 72;

export function wrappedText(text: string): string[] {
  const lines: string[] = [];
  let rest = text;
  while (rest.length > TEXT_WIDTH) {
    const lastSpace = rest.lastIndexOf(' ', TEXT_WIDTH - 1) + 1;
    const end = lastSpace >= TEXT_WIDTH / 2 ? lastSpace : TEXT_WIDTH;
    lines.push(rest.slice(0, end));
    rest = rest.slice(end);
  }
  return [...lines, rest];
}
