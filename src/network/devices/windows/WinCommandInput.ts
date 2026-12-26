import type { CommandInput } from './WinFileCommands';

export async function askLine(
  ctx: { readonly ask: CommandInput }, output: string[], text: string, secret = false,
): Promise<string | null> {
  const preceding = output.length > 0 ? output.splice(0).join('\n') : undefined;
  const asked = await ctx.ask(text, preceding, secret);
  if (!asked.flushed) output.push(...(preceding === undefined ? [] : [preceding]), text);
  return asked.answer;
}
