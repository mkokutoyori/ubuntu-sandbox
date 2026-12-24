export type JsonFormat = 'off' | 'pretty' | 'short';

export type JsonArgument =
  | { readonly kind: 'format'; readonly format: JsonFormat }
  | { readonly kind: 'help'; readonly text: string }
  | { readonly kind: 'invalid'; readonly message: string };

const FORMATS: readonly JsonFormat[] = ['pretty', 'short', 'off'];

export function parseJsonArgument(value: string): JsonArgument {
  const format = FORMATS.find((candidate) => candidate === value);
  if (format !== undefined) return { kind: 'format', format };
  if (value === 'help') return { kind: 'help', text: `${FORMATS.join('\n')}\n` };
  return { kind: 'invalid', message: `Unknown argument to --json= switch: ${value}` };
}
