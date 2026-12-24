export interface NetParameter {
  readonly name: string;
  readonly value: string;
}

function balance(text: string): number {
  let depth = 0;
  for (const character of text) depth += character === '(' ? 1 : character === ')' ? -1 : 0;
  return depth;
}

export function readNetParameters(content: string): NetParameter[] {
  const parameters: { name: string; lines: string[]; depth: number }[] = [];
  for (const line of content.split('\n')) {
    if (/^\s*#/.test(line)) continue;
    const current = parameters[parameters.length - 1];
    const opening = current === undefined || current.depth <= 0 ? /^\s*([A-Za-z][\w.$\-, ]*?)\s*=(.*)$/.exec(line) : null;
    if (opening !== null) {
      parameters.push({ name: opening[1], lines: [opening[2]], depth: balance(opening[2]) });
    } else if (current !== undefined) {
      current.lines.push(line);
      current.depth += balance(line);
    }
  }
  return parameters.map(({ name, lines }) => ({ name, value: lines.join('\n').trim() }));
}

export function netParameter(content: string, name: string): NetParameter | undefined {
  const wanted = name.toUpperCase();
  return readNetParameters(content).find((parameter) => parameter.name.toUpperCase().split(/\s*,\s*/).includes(wanted));
}

export function withoutBlanks(descriptor: string): string {
  return descriptor.replace(/\s+/g, '');
}

export function onOneLine(descriptor: string): string {
  return descriptor.trim().replace(/\s*\n\s*/g, ' ').replace(/ \)/g, ')');
}
