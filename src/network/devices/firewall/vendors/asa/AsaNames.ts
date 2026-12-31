const ADDRESS = /(?<![\d.])\d{1,3}(?:\.\d{1,3}){3}(?!\d|\.\d)/g;
const LISTS_ADDRESSES = /^\s*name /;
const TAKES_NAMES = /^\s*(?:ip address|route) /;

function rewritten(text: string, names: ReadonlyMap<string, string>, applies: (line: string) => boolean): string {
  const byAddress = new Map([...names].map(([name, address]) => [address, name]));
  return text.split('\n').map((line) => (applies(line) ? line.replace(ADDRESS, (address) => byAddress.get(address) ?? address) : line)).join('\n');
}

export function namesInstead(text: string, names: ReadonlyMap<string, string>): string {
  return rewritten(text, names, (line) => !LISTS_ADDRESSES.test(line));
}

export function namesInConfiguration(text: string, names: ReadonlyMap<string, string>): string {
  return rewritten(text, names, (line) => TAKES_NAMES.test(line));
}
