/**
 * Two controllers saved and reopened through the serializer keep their roles, replication log, options and identifiers.
 *
 * Discriminated against 0b6a0a271: 2 cases of 4 fall (the global catalog option did not exist, and only added options were
 * written, so a cleared one came back). Pass either way: the equality of the views (non-regression: both sides of the old
 * layouts were equal too) and the replication of the reopened pair (witness of the lab).
 */
import { describe, it, expect } from 'vitest';
import { newUser, twoDomainControllers, type Typist } from '@/__tests__/support/twoDomainControllers';

const VIEWS = ['netdom query fsmo', 'repadmin /showrepl', 'repadmin /options', 'Get-ADDomainController -Identity DC2', 'Get-ADReplicationPartnerMetadata -Target DC1'];
const read = async (typist: Typist): Promise<string[]> => {
  const answers: string[] = [];
  for (const view of VIEWS) answers.push(await typist(view));
  return answers;
};

describe('two controllers reopen as they were saved', () => {
  it('every view of both controllers reads the same after the round trip', async () => {
    const lab = await twoDomainControllers();
    await lab.onDc1('Move-ADDirectoryServerOperationMasterRole -Identity DC2 -OperationMasterRole 0,2,4 -Confirm:$false');
    lab.clock.advance(60_000);
    const before = [await read(lab.onDc1), await read(lab.onDc2)];
    const back = await lab.reopen();
    expect([await read(back.onDc1), await read(back.onDc2)]).toEqual(before);
  });

  it('a controller that is no longer a global catalog stays so', async () => {
    const lab = await twoDomainControllers();
    await lab.onDc2('repadmin /options DC2 -IS_GC');
    lab.clock.advance(60_000);
    expect(await lab.onDc1('(Get-ADDomainController DC2).IsGlobalCatalog')).toBe('False');
    const back = await lab.reopen();
    expect(await back.onDc2('repadmin /options')).toBe('Current DC Options: (none)');
    expect(await back.onDc1('(Get-ADDomainController DC2).IsGlobalCatalog')).toBe('False');
  });

  it('an untouched pair writes neither options nor forest roles', async () => {
    const lab = await twoDomainControllers();
    expect(lab.dc2.getNtdsOptions()).toEqual(['IS_GC']);
    const back = await lab.reopen();
    expect(back.dc2.getNtdsOptions()).toEqual(['IS_GC']);
    expect(await back.onDc2('netdom query fsmo')).toContain('Schema master               DC1.arpege.lan');
  });

  it('the reopened pair still replicates both ways', async () => {
    const lab = await twoDomainControllers();
    const back = await lab.reopen();
    await back.onDc1(newUser('marie', 'Trois-cafes-sans-sucre!1'));
    await back.onDc2(newUser('paul', 'Trois-cafes-sans-sucre!1'));
    for (const typist of [back.onDc1, back.onDc2]) await typist('repadmin /syncall');
    expect(await back.onDc1('(Get-ADUser paul).Name')).toBe('paul');
    expect(await back.onDc2('(Get-ADUser marie).Name')).toBe('marie');
  });
});
