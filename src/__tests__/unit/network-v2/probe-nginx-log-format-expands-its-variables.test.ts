/**
 * nginx 1.24.0 ngx_http_log_module.c: `log_format name string ...;` defines a named format and `access_log path name;` writes each
 * request through it, `$variable` expanded from the request and the response (ngx_http_variables.c: $request, $status,
 * $body_bytes_sent, $time_local, $remote_addr, $ssl_client_s_dn ...).
 *
 * Measured on the base: `log_format` was accepted and ignored, every access log line stayed in the combined format (2 of 3 cases fall).
 * The witness (no named format keeps the combined line) passes either way and bounds the other two.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { sh } from './_httpsLab';
import { up } from './_nginxLab';

beforeEach(() => { EquipmentRegistry.getInstance().clear(); });

describe('nginx log_format', () => {
  it('witness: without a named format the combined line is written', async () => {
    const srv = await up('  access_log /var/log/nginx/plain.log;\n');
    await sh(srv, 'curl -s -o /dev/null http://localhost/tiny.html');
    expect(await sh(srv, 'tail -n 1 /var/log/nginx/plain.log')).toMatch(/"GET \/tiny\.html HTTP\/1\.1" 200 2 "-" "curl/);
  });

  it('writes the line the named format describes', async () => {
    const srv = await up('  access_log /var/log/nginx/fmt.log audit;\n', 'log_format audit "$remote_addr $request -> $status ($body_bytes_sent bytes)";\n');
    await sh(srv, 'curl -s -o /dev/null http://localhost/tiny.html');
    expect(await sh(srv, 'tail -n 1 /var/log/nginx/fmt.log')).toMatch(/^127\.0\.0\.1 GET \/tiny\.html HTTP\/1\.1 -> 200 \(2 bytes\)$/);
  });

  it('expands request headers and leaves an empty TLS variable empty on plain HTTP', async () => {
    const srv = await up('  access_log /var/log/nginx/fmt.log audit;\n', 'log_format audit "[$http_x_trace] dn=$ssl_client_s_dn proto=$ssl_protocol";\n');
    await sh(srv, 'curl -s -o /dev/null -H "X-Trace: abc" http://localhost/tiny.html');
    expect(await sh(srv, 'tail -n 1 /var/log/nginx/fmt.log')).toBe('[abc] dn= proto=');
  });
});
