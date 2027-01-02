/**
 * `Get-ADReplicationPartnerMetadata` did not exist, `Get-ADReplicationFailure` invented its own columns, and
 * `Get-ADDomainController` answered every controller whatever -Identity or -Filter said, with no catalog, role, partition
 * or system. The three now read the links and the agent record the controllers publish, over the wire.
 *
 * Properties: Microsoft Learn get-adreplicationpartnermetadata, get-adreplicationfailure, get-addomaincontroller, and
 * the captures of woshub.com and evotec.xyz.
 *
 * Discriminated against 0b6a0a271: 6 cases of 6 fall; the silent controller case carries its own witness (0 failures
 * while the partner is on).
 */
import { describe, it, expect } from 'vitest';
import { twoDomainControllers } from '@/__tests__/support/twoDomainControllers';

const NTDS_OF = (name: string): string => `CN=NTDS Settings,CN=${name},CN=Servers,CN=Default-First-Site-Name,CN=Sites,CN=Configuration,DC=arpege,DC=lan`;

describe('the replication cmdlets read the link itself', () => {
  it('Get-ADReplicationPartnerMetadata describes the inbound partner of the named controller', async () => {
    const { onDc1 } = await twoDomainControllers();
    await onDc1('$m = Get-ADReplicationPartnerMetadata -Target DC2');
    expect(await onDc1('$m.Server, $m.Partner, $m.PartnerType, $m.Partition, $m.LastReplicationResult, $m.ConsecutiveReplicationFailures'))
      .toBe(['DC2.arpege.lan', NTDS_OF('DC1'), 'Inbound', 'DC=arpege,DC=lan', '0', '0'].join('\n'));
    expect(await onDc1('$m.LastReplicationSuccess.GetType().Name')).toBe('DateTime');
    expect(await onDc1('$m.PartnerGuid -eq (Get-ADReplicationPartnerMetadata -Target DC2).PartnerGuid')).toBe('True');
  });

  it('-Partition, -Scope and -PartnerType widen the answer', async () => {
    const { onDc1 } = await twoDomainControllers();
    expect(await onDc1('@(Get-ADReplicationPartnerMetadata -Target DC1 -Partition *).Count')).toBe('5');
    expect(await onDc1('(Get-ADReplicationPartnerMetadata -Target DC1 -Partition Schema).Partition')).toBe('CN=Schema,CN=Configuration,DC=arpege,DC=lan');
    expect(await onDc1('(Get-ADReplicationPartnerMetadata -Target arpege.lan -Scope Domain).Server')).toBe('DC1.arpege.lan\nDC2.arpege.lan');
    expect(await onDc1('(Get-ADReplicationPartnerMetadata -Target DC1 -PartnerType Both).PartnerType')).toContain('Inbound');
  });

  it('a silent controller is refused, and the one that misses it counts the failures', async () => {
    const { clock, dc1, onDc2 } = await twoDomainControllers();
    expect(await onDc2('@(Get-ADReplicationFailure -Target DC2).Count')).toBe('0');
    dc1.powerOff();
    clock.advance(2 * 3_600_000);
    expect(await onDc2('Get-ADReplicationPartnerMetadata -Target DC1')).toContain('Get-ADReplicationPartnerMetadata: Unable to contact the server.');
    await onDc2('$f = Get-ADReplicationFailure -Target DC2');
    expect(await onDc2('$f.Partner, $f.LastError, $f.FailureType')).toBe([NTDS_OF('DC1'), '1722', 'Link'].join('\n'));
    expect(Number(await onDc2('$f.FailureCount'))).toBeGreaterThan(0);
    expect(await onDc2('(Get-ADReplicationPartnerMetadata -Target DC2).LastReplicationResult')).toBe('1722');
  });
});

describe('Get-ADDomainController picks one controller', () => {
  it('without argument it is the controller that answers, with -Filter it is all of them', async () => {
    const { onDc1, onDc2 } = await twoDomainControllers();
    expect(await onDc1('(Get-ADDomainController).Name')).toBe('DC1');
    expect(await onDc2('(Get-ADDomainController).Name')).toBe('DC2');
    expect(await onDc2('(Get-ADDomainController -Filter *).Name')).toBe('DC1\nDC2');
    expect(await onDc2('(Get-ADDomainController -Filter \'Name -eq "DC1"\').HostName')).toBe('DC1.arpege.lan');
  });

  it('-Identity takes a name, a full name or an address', async () => {
    const { onDc1 } = await twoDomainControllers();
    for (const identity of ['DC2', 'DC2.arpege.lan', '192.168.10.11']) expect(await onDc1(`(Get-ADDomainController -Identity ${identity}).Name`)).toBe('DC2');
    expect(await onDc1('Get-ADDomainController -Identity DC9')).toContain("Cannot find an object with identity: 'DC9' under: 'DC=arpege,DC=lan'.");
  });

  it('it says what the controller holds: catalog, roles, partitions, system', async () => {
    const { onDc1 } = await twoDomainControllers();
    await onDc1('$a = Get-ADDomainController DC1; $b = Get-ADDomainController DC2');
    expect(await onDc1('$a.IsGlobalCatalog, $b.IsGlobalCatalog, $b.LdapPort, $b.SslPort, $b.Forest')).toBe('True\nTrue\n389\n636\narpege.lan');
    expect(await onDc1('$a.OperationMasterRoles')).toBe('SchemaMaster\nDomainNamingMaster\nPDCEmulator\nRIDMaster\nInfrastructureMaster');
    expect(await onDc1('$b.OperationMasterRoles.Count, $b.Partitions.Count')).toBe('0\n5');
    expect(await onDc1('$b.OperatingSystem')).toContain('Windows Server');
    expect(await onDc1('$b.NTDSSettingsObjectDN')).toBe(NTDS_OF('DC2'));
  });
});
