export function greetingLinesOf(channel: { initialMotd?(): string | null }): string[] {
  const greeting = channel.initialMotd?.() ?? '';
  return greeting === '' ? [] : greeting.replace(/\n$/, '').split('\n');
}
