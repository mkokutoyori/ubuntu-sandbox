import type { FortiObjectView, FortiRejection, FortiSchemaEnvironment } from './types';

const NOT_IN_DATASOURCE: FortiRejection = { lines: ['entry not found in datasource'], code: -3 };

type CrossFamily = 'nat46' | 'nat64';

interface CrossFamilyObjects {
  readonly group: string;
  readonly vip: string;
  readonly pool: string;
  readonly plain: string;
}

const OBJECTS: Readonly<Record<CrossFamily, CrossFamilyObjects>> = Object.freeze({
  nat46: { group: 'firewall vipgrp', vip: 'firewall vip', pool: 'firewall ippool6', plain: 'nat44' },
  nat64: { group: 'firewall vipgrp6', vip: 'firewall vip6', pool: 'firewall ippool', plain: 'nat66' },
});

type DatasourceCheck = (value: string, object?: FortiObjectView, environment?: FortiSchemaEnvironment) => FortiRejection | null;

const crossing = (family: CrossFamily, object: FortiObjectView | undefined): boolean => object?.effective(family)[0] === 'enable';

function vipsNamed(family: CrossFamily, name: string, environment: FortiSchemaEnvironment): readonly string[] {
  const { group, vip } = OBJECTS[family];
  const members = environment.setting(`${group}/${name}`, 'member').filter(member => member !== '');
  return (members.length > 0 ? members : [name]).filter(member => environment.setting(`${vip}/${member}`, 'type').length > 0);
}

const poolOnly = (family: CrossFamily): DatasourceCheck => (value, object, environment) => {
  if (environment === undefined || !crossing(family, object)) return null;
  return environment.setting(`${OBJECTS[family].pool}/${value}`, family)[0] === 'enable' ? null : NOT_IN_DATASOURCE;
};

const destinationFor = (family: CrossFamily): DatasourceCheck => (value, object, environment) => {
  if (environment === undefined || object === undefined) return null;
  const vips = vipsNamed(family, value, environment);
  if (environment.setting('system settings', 'central-nat')[0] === 'enable') return vips.length > 0 ? NOT_IN_DATASOURCE : null;
  const translates = (attribute: string): boolean =>
    vips.some(vip => environment.setting(`${OBJECTS[family].vip}/${vip}`, attribute)[0] === 'enable');
  if (crossing(family, object)) return translates(family) ? null : NOT_IN_DATASOURCE;
  return vips.length === 0 || translates(OBJECTS[family].plain) || !translates(family) ? null : NOT_IN_DATASOURCE;
};

export const nat46PoolOnly = poolOnly('nat46');
export const nat64PoolOnly = poolOnly('nat64');
export const nat46Destination = destinationFor('nat46');
export const nat64Destination = destinationFor('nat64');

export function centralNatNeedsNoVip(value: string, _object?: FortiObjectView, environment?: FortiSchemaEnvironment): FortiRejection | null {
  if (value !== 'enable' || environment === undefined) return null;
  const policies = ['accept', 'deny', 'ipsec'].flatMap(action => environment.keysHolding?.('firewall policy', 'action', action) ?? []);
  for (const [family, attribute, noun] of [['nat64', 'dstaddr6', 'vip6'], ['nat46', 'dstaddr', 'vip']] as const) {
    const holder = policies.find(id => environment.setting(`firewall policy/${id}`, attribute)
      .some(name => vipsNamed(family, name, environment).length > 0));
    if (holder !== undefined) return { lines: [`Cannot enable central-nat with firewall policy using ${noun} (id=${holder}).`], code: -651, bare: true };
  }
  return null;
}
