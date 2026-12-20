export function nullableArgument(value: string | undefined): string | null {
  return value === undefined || value.trim() === '' || /^NULL$/i.test(value.trim()) ? null : value;
}

export function isNullArgument(value: string | undefined): boolean {
  return nullableArgument(value) === null;
}
