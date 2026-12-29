export { administrator, dotted, ios, linux, linuxAs, powershell } from '@/labs/tutorial/deviceSteps';

export const SILENT: readonly RegExp[] = [/^$/];

export const pasted = (path: string, variable: string): string => `cat > ${path} <<'FIN'\n$${variable}\nFIN`;

export const write = (path: string, body: string): string => `cat > ${path} <<'FIN'\n${body}\nFIN`;

export const pem = (label: string): RegExp => new RegExp(`(-----BEGIN ${label}-----[\\s\\S]*?-----END ${label}-----)`);
