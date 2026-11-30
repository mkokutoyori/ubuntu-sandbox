function reserved(index: number): string {
  return `Reserved 0x${index.toString(16).padStart(2, '0')}`;
}

function named(size: number, names: Readonly<Record<number, string>>, fallback: (index: number) => string = reserved): readonly string[] {
  return Array.from({ length: size }, (_, index) => names[index] ?? fallback(index));
}

export const FRAME_TYPES: readonly string[] = ['Beacon', 'Data', 'ACK', 'Command', 'Reserved', 'Multipurpose', 'Fragment', 'Extended'];

export const HEADER_IE_NAMES: readonly string[] = named(128, {
  0x00: 'Vendor Specific Header IE', 0x1a: 'LE CSL IE', 0x1b: 'LE RIT IE', 0x1c: 'DSME PAN descriptor IE', 0x1d: 'Rendezvous Time IE',
  0x1e: 'Time Correction IE', 0x21: 'Extended DSME PAN descriptor IE', 0x22: 'Fragment Sequence Context Description IE',
  0x23: 'Simplified Superframe Specification IE', 0x24: 'Simplified GTS Specification IE', 0x25: 'LECIM Capabilities IE',
  0x26: 'TRLE Descriptor IE', 0x27: 'RCC Capabilities IE', 0x28: 'RCCN Descriptor IE', 0x29: 'Global Time IE', 0x2a: 'Omnibus Header IE',
  0x2b: 'DA IE', 0x7e: 'Header Termination 1 IE', 0x7f: 'Header Termination 2 IE',
});

export const PAYLOAD_IE_NAMES: readonly string[] = named(16, {
  0: 'ESDU IE', 1: 'MLME IE', 2: 'Vendor Specific Nested IE', 3: 'Multiplexed IE (802.15.9)', 4: 'Omnibus Payload Group IE', 5: 'IETF IE', 15: 'List termination',
});

export const MLME_SHORT_NAMES: readonly string[] = named(128, {
  0x1a: 'TSCH Synchronization IE', 0x1b: 'TSCH Slotframe and Link IE', 0x1c: 'TSCH Timeslot IE', 0x1d: 'Hopping timing IE',
  0x1e: 'Enhanced Beacon Filter IE', 0x1f: 'MAC Metrics IE', 0x20: 'All MAC Metrics IE', 0x21: 'Coexistence Specification IE',
  0x22: 'SUN Device Capabilities IE', 0x23: 'SUN FSK Generic PHY IE', 0x24: 'Mode Switch Parameter IE', 0x25: 'PHY Parameter Change IE',
  0x26: 'O-QPSK PHY Mode IE', 0x27: 'PCA Allocation IE', 0x28: 'LECIM DSSS Operating Mode IE', 0x29: 'LECIM FSK Operating Mode IE',
  0x2b: 'TVWS PHY Operating Mode Description IE', 0x2c: 'TVWS Device Capabilities IE', 0x2d: 'TVWS Device Category IE',
  0x2e: 'TVWS Device Identiication IE', 0x2f: 'TVWS Device Location IE', 0x30: 'TVWS Channel Information Query IE',
  0x31: 'TVWS Channel Information Source IE', 0x32: 'CTM IE', 0x33: 'Timestamp IE', 0x34: 'Timestamp Difference IE',
  0x35: 'TMCTP Specification IE', 0x36: 'RCC PHY Operating Mode IE',
}, (index) => (index < 0x10 ? `Reserved for long format 0x${index.toString(16)}` : reserved(index)));

export const MLME_LONG_NAMES: readonly string[] = named(16, { 0x08: 'Vendor Specific MLME Nested IE', 0x09: 'Channel Hopping IE' });

export const COMMAND_NAMES: readonly string[] = named(0x30, {
  0x01: 'Association Request command', 0x02: 'Association Response command', 0x03: 'Disassociation Notification command',
  0x04: 'Data Request command', 0x05: 'PAN ID Conflict Notification command', 0x06: 'Orphan Notification command',
  0x07: 'Beacon Request command', 0x08: 'Coordinator realignment command', 0x09: 'GTS request command',
  0x0a: 'TRLE Management Request command', 0x0b: 'TRLE Management Response command', 0x13: 'DSME Association Request command',
  0x14: 'DSME Association Response command', 0x15: 'DSME GTS Request command', 0x16: 'DSME GTS Response command',
  0x17: 'DSME GTS Notify command', 0x18: 'DSME Information Request command', 0x19: 'DSME Information Response command',
  0x1a: 'DSME Beacon Allocation Notification command', 0x1b: 'DSME Beacon Collision Notification command', 0x1c: 'DSME Link Report command',
  0x20: 'RIT Data Request command', 0x21: 'DBS Request command', 0x22: 'DBS Response command', 0x23: 'RIT Data Response command',
  0x24: 'Vendor Specific command',
});
