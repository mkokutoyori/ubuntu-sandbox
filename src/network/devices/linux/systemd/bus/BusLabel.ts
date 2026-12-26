const PLAIN = /[A-Za-z]/;
const PLAIN_AFTER_FIRST = /[A-Za-z0-9]/;

export function busLabel(text: string): string {
  if (text === '') return '_';
  return [...text].map((character, index) => (
    (index === 0 ? PLAIN : PLAIN_AFTER_FIRST).test(character) ? character : `_${character.charCodeAt(0).toString(16).padStart(2, '0')}`)).join('');
}

export function busLabelText(label: string): string {
  return label === '_' ? '' : label.replace(/_([0-9a-f]{2})/g, (_, code: string) => String.fromCharCode(parseInt(code, 16)));
}
