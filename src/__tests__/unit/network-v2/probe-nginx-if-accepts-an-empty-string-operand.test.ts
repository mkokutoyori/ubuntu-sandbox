/**
 * nginx 1.24.0 ngx_http_rewrite_module.c `ngx_http_rewrite_if_condition` : the condition is the words between the parentheses, and
 * `""` is a word, so `if ($http_authorization = "")` has three of them and is valid.
 *
 * Measured on the base: 1 case falls (the first). `nginx -t` refuses `if ($h = "")` with `invalid condition` (the empty operand was
 * dropped as if it were the padding of a bare parenthesis) and the 401 guard never runs. The spaced-parentheses case with a non-empty operand
 * passes on both (witness).
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { sh } from './_httpsLab';
import { up } from './_nginxLab';

beforeEach(() => { EquipmentRegistry.getInstance().clear(); });

describe('nginx if with an empty-string operand', () => {
  it('accepts $var = "" and rejects a request without the header', async () => {
    const srv = await up('  location /api/ { if ($http_authorization = "") { return 401; } return 200 "ok"; }\n');
    expect(await sh(srv, 'nginx -t')).not.toMatch(/emerg/);
    expect(await sh(srv, 'curl -s -o /dev/null -w "%{http_code}" http://localhost/api/x')).toBe('401');
    expect(await sh(srv, 'curl -s -o /dev/null -w "%{http_code}" -H "Authorization: Bearer x" http://localhost/api/x')).toBe('200');
  });

  it('witness: spaced parentheses and a non-empty operand', async () => {
    const srv = await up('  location /api/ { if ( $http_x_mode = "on" ) { return 403; } return 200 "ok"; }\n');
    expect(await sh(srv, 'nginx -t')).not.toMatch(/emerg/);
    expect(await sh(srv, 'curl -s -o /dev/null -w "%{http_code}" -H "X-Mode: on" http://localhost/api/x')).toBe('403');
  });
});
