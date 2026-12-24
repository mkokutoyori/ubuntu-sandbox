export function accountNameOf(principal: string): string {
  return principal.replace(/^[^\\]*\\/, '').toLowerCase();
}
