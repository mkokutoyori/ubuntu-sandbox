export interface PolicyEndpoint {
  readonly iface: string;
  readonly zone: string;
}

export interface PolicyGateways {
  readonly ingressGateway?: PolicyEndpoint;
  readonly egressGateway?: PolicyEndpoint;
}

export interface PolicyProbe extends PolicyGateways {
  readonly ingressZone: string;
  readonly egressZone: string;
  readonly ingressInterface: string;
  readonly egressInterface: string;
  readonly sourceIP: string;
  readonly sourceMac?: string;
  readonly destIP: string;
  readonly protocol: number;
  readonly tos?: number;
  readonly sourcePort?: number;
  readonly destPort?: number;
  readonly icmpType?: number;
  readonly icmpCode?: number;
  readonly application?: string;
  readonly urlCategory?: string;
  readonly destinationTranslated?: boolean;
  readonly destinationNatRuleId?: string;
  readonly nat64?: boolean;
  readonly nat46?: boolean;
  readonly centralNat?: boolean;
  readonly groupAddressed?: boolean;
}
