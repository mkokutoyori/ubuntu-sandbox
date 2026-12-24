import type { ModuleContext } from './Modules';

export const PLAIN_TRANSPORT_FAQ = 'https://docs.rsyslog.com/doc/faq/tls_mode0_disables_tls.html';
export const ANONYMOUS_TLS_FAQ = 'https://docs.rsyslog.com/doc/faq/tls_anon_auth_mitm.html';

export function warnInsecureDefault(context: ModuleContext, detail: string): void {
  if (context.settings.compatDefaultsSecure !== 'warn') return;
  context.warn(`backward-compatible insecure default in use: ${detail}; use global(compatibility.defaults.secure="strict") to enable the secure default`);
}
