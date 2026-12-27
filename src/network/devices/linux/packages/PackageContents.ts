import { JAMMY_PACKAGE_CONTENTS } from './JammyPackageContents';

const decoded = new Map<string, readonly string[]>();

export function decodedPaths(coded: string): string[] {
  let previous = '';
  return coded.split('\n').map((line) => {
    const cut = line.indexOf(' ');
    previous = previous.slice(0, Number(line.slice(0, cut))) + line.slice(cut + 1);
    return previous;
  });
}

export function packageContents(name: string): readonly string[] | null {
  const known = decoded.get(name);
  if (known !== undefined) return known;
  const coded = JAMMY_PACKAGE_CONTENTS[name];
  if (coded === undefined) return null;
  const paths = decodedPaths(coded);
  decoded.set(name, Object.freeze(paths));
  return paths;
}
