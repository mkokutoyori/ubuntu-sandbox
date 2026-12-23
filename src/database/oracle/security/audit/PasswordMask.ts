const PASSWORD = String.raw`(?:"[^"]*"|'[^']*'|[^\s;,()"']+)`;
const IDENTIFIED_BY = new RegExp(String.raw`\b(identified\s+by\s+(?:values\s+)?)${PASSWORD}(?:(\s+replace\s+)${PASSWORD})?`, 'gi');

export function withoutPasswords(sql: string): string {
  return sql.replace(IDENTIFIED_BY, (_, clause: string, replaced: string | undefined) => `${clause}*${replaced === undefined ? '' : `${replaced}*`}`);
}
