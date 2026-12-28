import { sddlDacl, type SddlAce } from '../../security/Sddl';

const FULL = 'RPWPCRCCDCLCLORCWOWDSDDTSW';
const READ = 'RPLCLORC';
const ADMINISTERED = `(A;;${FULL};;;DA)(A;;${FULL};;;SY)`;

const CLASS_DESCRIPTORS: Readonly<Record<string, string>> = {
  container: `D:${ADMINISTERED}(A;;${READ};;;AU)`,
  domaindns: 'D:(OA;;CR;1131f6aa-9c07-11d1-f79f-00c04fc2dcd2;;RO)(A;;RP;;;WD)'
    + '(OA;;CR;1131f6aa-9c07-11d1-f79f-00c04fc2dcd2;;ED)(OA;;CR;1131f6ab-9c07-11d1-f79f-00c04fc2dcd2;;ED)'
    + '(OA;;CR;1131f6ac-9c07-11d1-f79f-00c04fc2dcd2;;ED)(OA;;CR;1131f6aa-9c07-11d1-f79f-00c04fc2dcd2;;BA)'
    + '(OA;;CR;1131f6ab-9c07-11d1-f79f-00c04fc2dcd2;;BA)(OA;;CR;1131f6ac-9c07-11d1-f79f-00c04fc2dcd2;;BA)'
    + `(A;;${READ};;;AU)(A;;RPWPCRLCLOCCRCWDWOSW;;;DA)(A;CI;RPWPCRLCLOCCRCWDWOSDSW;;;BA)`,
  organizationalunit: `D:${ADMINISTERED}(OA;;CCDC;bf967a86-0de6-11d0-a285-00aa003049e2;;AO)`
    + '(OA;;CCDC;bf967aba-0de6-11d0-a285-00aa003049e2;;AO)(OA;;CCDC;bf967a9c-0de6-11d0-a285-00aa003049e2;;AO)'
    + `(OA;;CCDC;bf967aa8-0de6-11d0-a285-00aa003049e2;;PO)(A;;${READ};;;AU)(A;;LCRPLORC;;;ED)`
    + '(OA;;CCDC;4828cc14-1437-45bc-9b07-ad6f015e5f28;;AO)',
  user: `D:${ADMINISTERED}(A;;${FULL};;;AO)(A;;${READ};;;PS)(OA;;CR;ab721a53-1e2f-11d0-9819-00aa0040529b;;PS)`
    + '(OA;;CR;ab721a54-1e2f-11d0-9819-00aa0040529b;;PS)(OA;;CR;ab721a56-1e2f-11d0-9819-00aa0040529b;;PS)'
    + '(OA;;RPWP;77b5b886-944a-11d1-aebd-0000f80367c1;;PS)(OA;;RPWP;e45795b2-9455-11d1-aebd-0000f80367c1;;PS)'
    + '(OA;;RPWP;e45795b3-9455-11d1-aebd-0000f80367c1;;PS)',
  group: `D:${ADMINISTERED}(A;;${READ};;;AU)(A;;${FULL};;;AO)(A;;${READ};;;PS)`
    + '(OA;;CR;ab721a55-1e2f-11d0-9819-00aa0040529b;;AU)(OA;;RP;46a9b11d-60ae-405a-b7e8-ff8a58d456d2;;S-1-5-32-560)',
  computer: `D:(A;;${FULL};;;DA)(A;;${FULL};;;AO)(A;;${FULL};;;SY)(A;;RPCRLCLORCSDDT;;;CO)`
    + `(OA;;WP;4c164200-20c0-11d0-a768-00aa006e0529;;CO)(A;;${READ};;;AU)(OA;;CR;ab721a53-1e2f-11d0-9819-00aa0040529b;;WD)`
    + '(A;;CCDC;;;PS)(OA;;CCDC;bf967aa8-0de6-11d0-a285-00aa003049e2;;PO)(OA;;RPWP;bf967a7f-0de6-11d0-a285-00aa003049e2;;CA)'
    + '(OA;;SW;f3a64788-5306-11d1-a9c5-0000f80367c1;;PS)(OA;;RPWP;77b5b886-944a-11d1-aebd-0000f80367c1;;PS)',
  trusteddomain: `D:${ADMINISTERED}(A;;${READ};;;AU)(A;;SD;;;CO)`,
};

const PROTECTED_DESCRIPTOR = 'D:PAI(OA;;RPWP;bf967a7f-0de6-11d0-a285-00aa003049e2;;CA)(OA;;RP;46a9b11d-60ae-405a-b7e8-ff8a58d456d2;;S-1-5-32-560)'
  + '(OA;;RPWP;6db69a1c-9422-11d1-aebd-0000f80367c1;;S-1-5-32-561)(OA;;RPWP;5805bc62-bdc9-4428-a5e2-856a0f4c185e;;S-1-5-32-561)'
  + '(OA;;CR;ab721a53-1e2f-11d0-9819-00aa0040529b;;WD)(OA;;CR;ab721a53-1e2f-11d0-9819-00aa0040529b;;PS)'
  + '(OA;CI;RPWPCR;91e647de-d96f-4b70-9557-d63ff4f3ccd8;;PS)(A;;CCDCLCSWRPWPLOCRRCWDWO;;;DA)(A;;CCDCLCSWRPWPLOCRRCWDWO;;;EA)'
  + '(A;;CCDCLCSWRPWPLOCRSDRCWDWO;;;BA)(A;;LCRPLORC;;;AU)(A;;CCDCLCSWRPWPDTLOCRSDRCWDWO;;;SY)';

const PROTECTED_BUILT_IN_GROUPS: ReadonlySet<string> = new Set(['S-1-5-32-544', 'S-1-5-32-548', 'S-1-5-32-549', 'S-1-5-32-550', 'S-1-5-32-551', 'S-1-5-32-552']);
const PROTECTED_DOMAIN_GROUPS: readonly number[] = [512, 518, 519, 526, 527];
const PROTECTED_BY_NATURE: readonly number[] = [500, 502, 516, 521];

export function isProtectedPrincipal(ownSid: string, sids: ReadonlySet<string>, domainSid: string): boolean {
  const inDomain = (rids: readonly number[], held: (sid: string) => boolean): boolean => rids.some((rid) => held(`${domainSid}-${rid}`));
  return [...sids].some((sid) => PROTECTED_BUILT_IN_GROUPS.has(sid)) || inDomain(PROTECTED_DOMAIN_GROUPS, (sid) => sids.has(sid))
    || inDomain(PROTECTED_BY_NATURE, (sid) => sid === ownSid);
}

export function protectedObjectDescriptor(): string {
  return PROTECTED_DESCRIPTOR;
}

export const CREATOR_OWNER = 'CO';
export const PRINCIPAL_SELF = 'PS';

const DIRECTORY_ALIASES: Readonly<Record<string, string>> = {
  DA: 'domain admins', EA: 'enterprise admins', AO: 'account operators', PO: 'print operators', CA: 'cert publishers',
  RO: 'enterprise read-only domain controllers', PS: 'self',
};

export function directoryTrustee(sid: string): string {
  return DIRECTORY_ALIASES[sid] ?? sid;
}

export function classDacl(objectClass: string): readonly SddlAce[] {
  return sddlDacl(CLASS_DESCRIPTORS[objectClass.toLowerCase()] ?? CLASS_DESCRIPTORS.container) ?? [];
}
