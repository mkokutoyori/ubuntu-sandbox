/**
 * Probe — `ethtool -k` (mkubecek/ethtool master: netlink/features.c dump_features
 * and common.c off_flag_def, the repository exposes no v5.16 tag from here).
 * The feature names and their order come from Linux v5.15
 * net/ethtool/common.c netdev_features_strings; the state of the simulated
 * e1000 NIC is derived from drivers/net/ethernet/intel/e1000/e1000_main.c
 * (probe: hw_features, features, DAC) plus net/core/dev.c register_netdevice
 * (soft features, NOCACHE_COPY, TSO_MANGLEID) and e1000_fix_features. Legacy
 * flags first, grouped members indented by a tab, `[fixed]` when the feature
 * is not in hw_features or can never change. Discriminated with
 * `git stash push -q -- src/network`: 4 of 5 cases fall on the base (`-k` was
 * refused as a write form); the unknown-device case passes either way (the
 * base already answers it in the netlink wording).
 */
import { describe, it, expect } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';

describe('ethtool -k', () => {
  const run = (args = 'eth0') => new LinuxPC('linux-pc', 'H').executeCommand(`ethtool -k ${args}`);

  it('opens with the device name', async () => {
    expect((await run()).split('\n')[0]).toBe('Features for eth0:');
  });

  it('groups the checksum features under the legacy flag', async () => {
    const out = await run();
    expect(out).toContain('tx-checksumming: on');
    expect(out).toContain('\ttx-checksum-ip-generic: on');
    expect(out).toContain('\ttx-checksum-ipv4: off [fixed]');
  });

  it('shows TSO on and LRO fixed off, as the e1000 driver declares', async () => {
    const out = await run();
    expect(out).toContain('tcp-segmentation-offload: on');
    expect(out).toContain('\ttx-tcp-segmentation: on');
    expect(out).toContain('large-receive-offload: off [fixed]');
    expect(out).toContain('generic-receive-offload: on');
  });

  it('marks what the driver cannot change as fixed and what it can as changeable', async () => {
    const out = await run();
    expect(out).toContain('rx-vlan-filter: on [fixed]');
    expect(out).toContain('highdma: on [fixed]');
    expect(out).toContain('rx-all: off\n');
    expect(out).toContain('tx-nocache-copy: off\n');
  });

  it('refuses an unknown device in the netlink wording', async () => {
    expect(await run('nic9')).toContain('No such device');
  });
});
