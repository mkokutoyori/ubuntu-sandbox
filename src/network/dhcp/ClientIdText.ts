export function ciscoClientIdText(clientId: string): string {
  const hex = `01${clientId.replace(/[^0-9a-fA-F]/g, '')}`.toLowerCase();
  return (hex.match(/.{1,4}/g) ?? [hex]).join('.');
}
