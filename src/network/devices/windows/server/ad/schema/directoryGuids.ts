export const NO_OBJECT_TYPE = '';

const ACCOUNT_RESTRICTIONS = '4c164200-20c0-11d0-a768-00aa006e0529';
const GENERAL_INFORMATION = '59ba2f42-79a2-11d0-9020-00c04fc2d3cf';
const LOGON_INFORMATION = '5f202010-79a5-11d0-9020-00c04fc2d4cf';
const GROUP_MEMBERSHIP = 'bc0ac240-79a9-11d0-9020-00c04fc2d4cf';
const PERSONAL_INFORMATION = '77b5b886-944a-11d1-aebd-0000f80367c1';
const PUBLIC_INFORMATION = 'e48d0154-bcf8-11d1-8702-00c04fb96050';
const WEB_INFORMATION = 'e45795b3-9455-11d1-aebd-0000f80367c1';
const DNS_HOST_NAME = '72e39547-7b18-11d1-adef-00c04fd8d5cd';

interface AttributeGuids { readonly schemaId: string; readonly propertySet?: string }

const ATTRIBUTE_GUIDS: Readonly<Record<string, AttributeGuids>> = {
  accountexpires: { schemaId: 'bf967915-0de6-11d0-a285-00aa003049e2', propertySet: ACCOUNT_RESTRICTIONS },
  c: { schemaId: 'bf967945-0de6-11d0-a285-00aa003049e2', propertySet: PERSONAL_INFORMATION },
  cn: { schemaId: 'bf96793f-0de6-11d0-a285-00aa003049e2', propertySet: PUBLIC_INFORMATION },
  company: { schemaId: 'f0f8ff88-1191-11d0-a060-00aa006c33ed', propertySet: PUBLIC_INFORMATION },
  department: { schemaId: 'bf96794f-0de6-11d0-a285-00aa003049e2', propertySet: PUBLIC_INFORMATION },
  description: { schemaId: 'bf967950-0de6-11d0-a285-00aa003049e2', propertySet: PUBLIC_INFORMATION },
  displayname: { schemaId: 'bf967953-0de6-11d0-a285-00aa003049e2', propertySet: GENERAL_INFORMATION },
  division: { schemaId: 'fe6136a0-2073-11d0-a9c2-00aa006c33ed', propertySet: PUBLIC_INFORMATION },
  dnshostname: { schemaId: '72e39547-7b18-11d1-adef-00c04fd8d5cd', propertySet: DNS_HOST_NAME },
  employeeid: { schemaId: 'bf967962-0de6-11d0-a285-00aa003049e2' },
  employeenumber: { schemaId: 'a8df73ef-c5ea-11d1-bbcb-0080c76670c0' },
  facsimiletelephonenumber: { schemaId: 'bf967974-0de6-11d0-a285-00aa003049e2', propertySet: PERSONAL_INFORMATION },
  givenname: { schemaId: 'f0f8ff8e-1191-11d0-a060-00aa006c33ed', propertySet: PUBLIC_INFORMATION },
  gplink: { schemaId: 'f30e3bbe-9ff0-11d1-b603-0000f80367c1' },
  gpoptions: { schemaId: 'f30e3bbf-9ff0-11d1-b603-0000f80367c1' },
  grouptype: { schemaId: '9a9a021e-4a5b-11d1-a9c3-0000f80367c1' },
  homedirectory: { schemaId: 'bf967985-0de6-11d0-a285-00aa003049e2', propertySet: LOGON_INFORMATION },
  homedrive: { schemaId: 'bf967986-0de6-11d0-a285-00aa003049e2', propertySet: LOGON_INFORMATION },
  homephone: { schemaId: 'f0f8ffa1-1191-11d0-a060-00aa006c33ed', propertySet: PERSONAL_INFORMATION },
  info: { schemaId: 'bf96793e-0de6-11d0-a285-00aa003049e2', propertySet: PERSONAL_INFORMATION },
  initials: { schemaId: 'f0f8ff90-1191-11d0-a060-00aa006c33ed', propertySet: PUBLIC_INFORMATION },
  l: { schemaId: 'bf9679a2-0de6-11d0-a285-00aa003049e2', propertySet: PERSONAL_INFORMATION },
  location: { schemaId: '09dcb79f-165f-11d0-a064-00aa006c33ed' },
  lockouttime: { schemaId: '28630ebf-41d5-11d1-a9c1-0000f80367c1' },
  logonhours: { schemaId: 'bf9679ab-0de6-11d0-a285-00aa003049e2', propertySet: LOGON_INFORMATION },
  mail: { schemaId: 'bf967961-0de6-11d0-a285-00aa003049e2', propertySet: PUBLIC_INFORMATION },
  managedby: { schemaId: '0296c120-40da-11d1-a9c0-0000f80367c1' },
  manager: { schemaId: 'bf9679b5-0de6-11d0-a285-00aa003049e2', propertySet: PUBLIC_INFORMATION },
  member: { schemaId: 'bf9679c0-0de6-11d0-a285-00aa003049e2', propertySet: GROUP_MEMBERSHIP },
  middlename: { schemaId: 'bf9679f2-0de6-11d0-a285-00aa003049e2' },
  mobile: { schemaId: 'f0f8ffa3-1191-11d0-a060-00aa006c33ed', propertySet: PERSONAL_INFORMATION },
  'ms-ds-machineaccountquota': { schemaId: 'd064fb68-1480-11d3-91c1-0000f87a57d4' },
  'msds-allowedtoactonbehalfofotheridentity': { schemaId: '3f78c3e5-f79a-46bd-a0b8-9d18116ddc79', propertySet: ACCOUNT_RESTRICTIONS },
  'msds-allowedtodelegateto': { schemaId: '800d94d7-b7a1-42a1-b14d-7cae1423d07f', propertySet: PUBLIC_INFORMATION },
  'msds-supportedencryptiontypes': { schemaId: '20119867-1d04-4ab7-9371-cfc3d5df0afd', propertySet: PERSONAL_INFORMATION },
  name: { schemaId: 'bf967a0e-0de6-11d0-a285-00aa003049e2', propertySet: PUBLIC_INFORMATION },
  ntsecuritydescriptor: { schemaId: 'bf9679e3-0de6-11d0-a285-00aa003049e2' },
  o: { schemaId: 'bf9679ef-0de6-11d0-a285-00aa003049e2', propertySet: PUBLIC_INFORMATION },
  operatingsystem: { schemaId: '3e978925-8c01-11d0-afda-00c04fd930c9' },
  operatingsystemversion: { schemaId: '3e978926-8c01-11d0-afda-00c04fd930c9' },
  ou: { schemaId: 'bf9679f0-0de6-11d0-a285-00aa003049e2', propertySet: PUBLIC_INFORMATION },
  physicaldeliveryofficename: { schemaId: 'bf9679f7-0de6-11d0-a285-00aa003049e2', propertySet: PERSONAL_INFORMATION },
  postalcode: { schemaId: 'bf9679fd-0de6-11d0-a285-00aa003049e2', propertySet: PERSONAL_INFORMATION },
  postofficebox: { schemaId: 'bf9679fb-0de6-11d0-a285-00aa003049e2', propertySet: PERSONAL_INFORMATION },
  primarygroupid: { schemaId: 'bf967a00-0de6-11d0-a285-00aa003049e2', propertySet: GENERAL_INFORMATION },
  profilepath: { schemaId: 'bf967a05-0de6-11d0-a285-00aa003049e2', propertySet: LOGON_INFORMATION },
  proxyaddresses: { schemaId: 'bf967a06-0de6-11d0-a285-00aa003049e2', propertySet: PUBLIC_INFORMATION },
  pwdlastset: { schemaId: 'bf967a0a-0de6-11d0-a285-00aa003049e2', propertySet: ACCOUNT_RESTRICTIONS },
  samaccountname: { schemaId: '3e0abfd0-126a-11d0-a060-00aa006c33ed', propertySet: GENERAL_INFORMATION },
  scriptpath: { schemaId: 'bf9679a8-0de6-11d0-a285-00aa003049e2', propertySet: LOGON_INFORMATION },
  serviceprincipalname: { schemaId: 'f3a64788-5306-11d1-a9c5-0000f80367c1', propertySet: PUBLIC_INFORMATION },
  sn: { schemaId: 'bf967a41-0de6-11d0-a285-00aa003049e2', propertySet: PUBLIC_INFORMATION },
  st: { schemaId: 'bf967a39-0de6-11d0-a285-00aa003049e2', propertySet: PERSONAL_INFORMATION },
  street: { schemaId: 'bf967a3a-0de6-11d0-a285-00aa003049e2', propertySet: PERSONAL_INFORMATION },
  streetaddress: { schemaId: 'f0f8ff84-1191-11d0-a060-00aa006c33ed', propertySet: PERSONAL_INFORMATION },
  telephonenumber: { schemaId: 'bf967a49-0de6-11d0-a285-00aa003049e2', propertySet: PERSONAL_INFORMATION },
  title: { schemaId: 'bf967a55-0de6-11d0-a285-00aa003049e2', propertySet: PUBLIC_INFORMATION },
  unicodepwd: { schemaId: 'bf9679e1-0de6-11d0-a285-00aa003049e2' },
  url: { schemaId: '9a9a0221-4a5b-11d1-a9c3-0000f80367c1', propertySet: WEB_INFORMATION },
  useraccountcontrol: { schemaId: 'bf967a68-0de6-11d0-a285-00aa003049e2', propertySet: ACCOUNT_RESTRICTIONS },
  userparameters: { schemaId: 'bf967a6d-0de6-11d0-a285-00aa003049e2', propertySet: ACCOUNT_RESTRICTIONS },
  userpassword: { schemaId: 'bf967a6e-0de6-11d0-a285-00aa003049e2' },
  userprincipalname: { schemaId: '28630ebb-41d5-11d1-a9c1-0000f80367c1', propertySet: PUBLIC_INFORMATION },
  userworkstations: { schemaId: 'bf9679d7-0de6-11d0-a285-00aa003049e2', propertySet: LOGON_INFORMATION },
  whenchanged: { schemaId: 'bf967a77-0de6-11d0-a285-00aa003049e2' },
  wwwhomepage: { schemaId: 'bf967a7a-0de6-11d0-a285-00aa003049e2', propertySet: WEB_INFORMATION },
};

const CLASS_GUIDS: Readonly<Record<string, string>> = {
  user: 'bf967aba-0de6-11d0-a285-00aa003049e2',
  computer: 'bf967a86-0de6-11d0-a285-00aa003049e2',
  group: 'bf967a9c-0de6-11d0-a285-00aa003049e2',
  organizationalunit: 'bf967aa5-0de6-11d0-a285-00aa003049e2',
  contact: '5cb41ed0-0e4c-11d0-a286-00aa003049e2',
  container: 'bf967a8b-0de6-11d0-a285-00aa003049e2',
  trusteddomain: 'bf967ab8-0de6-11d0-a285-00aa003049e2',
};

export const CONTROL_ACCESS_RIGHTS = {
  'user-change-password': 'ab721a53-1e2f-11d0-9819-00aa0040529b',
  'ds-install-replica': '9923a32a-3607-11d2-b9be-0000f87a36b2',
  'reanimate-tombstones': '45ec5156-db7e-47bb-b53f-dbeb2d03c40f',
  'run-protect-admin-groups-task': '7726b9d5-a4b4-4288-a6b2-dce952e80a7f',
  'user-force-change-password': '00299570-246d-11d0-a768-00aa006e0529',
} as const;

const GUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const EVERY_OBJECT: ReadonlySet<string> = new Set(['', 'all', '00000000-0000-0000-0000-000000000000']);

export function attributeGuids(attribute: string): readonly string[] {
  const known = ATTRIBUTE_GUIDS[attribute.toLowerCase()];
  return known === undefined ? [] : [known.schemaId, ...(known.propertySet === undefined ? [] : [known.propertySet])];
}

export function classGuid(objectClass: string): string | undefined {
  return CLASS_GUIDS[objectClass.toLowerCase()];
}

const KNOWN_OBJECT_TYPES: ReadonlySet<string> = new Set([
  ...Object.values(CLASS_GUIDS), ...Object.values(CONTROL_ACCESS_RIGHTS),
  ...Object.values(ATTRIBUTE_GUIDS).flatMap(({ schemaId, propertySet }) => (propertySet === undefined ? [schemaId] : [schemaId, propertySet])),
]);

export function isKnownObjectType(guid: string): boolean {
  return KNOWN_OBJECT_TYPES.has(guid);
}

export function objectTypeGuid(raw: string): string {
  const text = raw.trim().replace(/^\{|\}$/g, '').toLowerCase();
  if (EVERY_OBJECT.has(text)) return NO_OBJECT_TYPE;
  if (GUID.test(text)) return text;
  const controlRight = Object.entries(CONTROL_ACCESS_RIGHTS).find(([name]) => name === text)?.[1];
  return controlRight ?? CLASS_GUIDS[text] ?? ATTRIBUTE_GUIDS[text]?.schemaId ?? text;
}
