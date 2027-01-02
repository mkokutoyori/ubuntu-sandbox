/**
 * The two forest roles lived in an object shared by all controllers: a seizure on DC2 was seen by DC1 without any frame,
 * and they moved without -Force while their holder was off. A role could be given to a controller that was off, the former
 * holder did not learn of a transfer, and `netdom query fsmo` printed labels Windows does not have.
 *
 * Labels: capture of serverfault ("netdom query fsmo"). Rules: Microsoft Learn
 * move-addirectoryserveroperationmasterrole (-Force attempts a transfer first, then seizes).
 *
 * Discriminated against 0b6a0a271: 5 cases of 5 fall.
 */
import { describe, it, expect } from 'vitest';
import { twoDomainControllers } from '@/__tests__/support/twoDomainControllers';

const listing = (schema: string, naming: string, pdc: string, rid: string, infrastructure: string): string => [
  `Schema master               ${schema}.arpege.lan`, `Domain naming master        ${naming}.arpege.lan`, `PDC                         ${pdc}.arpege.lan`,
  `RID pool manager            ${rid}.arpege.lan`, `Infrastructure master       ${infrastructure}.arpege.lan`, 'The command completed successfully.',
].join('\n');

const MOVE = 'Move-ADDirectoryServerOperationMasterRole -Identity DC2 -Confirm:$false -OperationMasterRole';

describe('the operation masters move, and are seized when their holder is lost', () => {
  it('netdom query fsmo prints the five labels of Microsoft', async () => {
    const { onDc1 } = await twoDomainControllers();
    expect(await onDc1('netdom query fsmo')).toBe(listing('DC1', 'DC1', 'DC1', 'DC1', 'DC1'));
  });

  it('a transfer is known at once by both controllers, typed on either of them', async () => {
    const { onDc1, onDc2 } = await twoDomainControllers();
    expect(await onDc2(`${MOVE} PDCEmulator,RIDMaster`)).toBe('');
    for (const typist of [onDc1, onDc2]) expect(await typist('netdom query fsmo')).toBe(listing('DC1', 'DC1', 'DC2', 'DC2', 'DC1'));
    expect(await onDc1(`${MOVE} SchemaMaster,3,DomainNamingMaster`)).toBe('');
    for (const typist of [onDc1, onDc2]) expect(await typist('(Get-ADForest).SchemaMaster')).toBe('DC2.arpege.lan');
  });

  it('a role is never given to a controller that is off', async () => {
    const { dc2, onDc1 } = await twoDomainControllers();
    dc2.powerOff();
    expect(await onDc1(`${MOVE} PDCEmulator`)).toContain('Unable to contact the server.');
    expect(await onDc1('netdom query fsmo')).toBe(listing('DC1', 'DC1', 'DC1', 'DC1', 'DC1'));
  });

  it('with the holder off, the forest roles need -Force as the domain roles do', async () => {
    const { dc1, onDc2 } = await twoDomainControllers();
    dc1.powerOff();
    for (const role of ['SchemaMaster', 'DomainNamingMaster', 'InfrastructureMaster']) {
      expect(await onDc2(`${MOVE} ${role}`)).toContain('The current FSMO holder could not be contacted.');
    }
    expect(await onDc2('netdom query fsmo')).toBe(listing('DC1', 'DC1', 'DC1', 'DC1', 'DC1'));
    expect(await onDc2(`${MOVE} 0,1,2,3,4 -Force`)).toBe('');
    expect(await onDc2('netdom query fsmo')).toBe(listing('DC2', 'DC2', 'DC2', 'DC2', 'DC2'));
  });

  it('the former holder still believes in its roles until it replicates', async () => {
    const { dc1, onDc1, onDc2 } = await twoDomainControllers();
    dc1.powerOff();
    await onDc2(`${MOVE} 0,1,2,3,4 -Force`);
    dc1.powerOn();
    expect(await onDc1('netdom query fsmo')).toBe(listing('DC1', 'DC1', 'DC1', 'DC1', 'DC1'));
    await onDc1('repadmin /syncall');
    expect(await onDc1('netdom query fsmo')).toBe(listing('DC2', 'DC2', 'DC2', 'DC2', 'DC2'));
  });
});
