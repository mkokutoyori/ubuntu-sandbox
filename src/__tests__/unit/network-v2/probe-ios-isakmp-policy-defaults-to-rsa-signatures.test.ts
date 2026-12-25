/*
 * A `crypto isakmp policy` in which no `authentication` was typed. Measured before the fix: the policy was created with preshared keys,
 * so a policy the operator had left incomplete matched the peer and the tunnel came up, which a real router refuses.
 *
 * Authority: official_docs, Cisco IOS Security Command Reference A to C, `authentication (IKE policy)`:
 * "Command Default: The RSA signatures authentication method is used."
 *
 * Discriminated on the previous commit: 1 of 2 cases falls. The WITNESS (the method once typed) passes either way.
 */
import { describe, it, expect } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';

async function policyAfter(...lines: string[]): Promise<string> {
  const router = new CiscoRouter('R1');
  for (const line of ['enable', 'configure terminal', 'crypto isakmp policy 99', ...lines, 'end']) await router.executeCommand(line);
  return router.executeCommand('show crypto isakmp policy');
}

describe('the default authentication of an IKEv1 policy', () => {
  it('is RSA signatures', async () => {
    expect(await policyAfter()).toMatch(/authentication method: +Rivest-Shamir-Adleman Signature/);
  });

  it('WITNESS: is replaced by the method typed', async () => {
    expect(await policyAfter('authentication pre-share')).toMatch(/authentication method: +Pre-Shared Key/);
  });
});
