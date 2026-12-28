import type { DrawnTopology } from '@/store/networkStore';
import { ArrivingDeviceCard } from './ArrivingDeviceCard';
import { getLinkAppearance } from './connection-line-logic';
import { useCableRoutes } from './useCableRoutes';

export function OpeningTopology({ topology, zoom }: { topology: DrawnTopology; zoom: number }) {
  const routes = useCableRoutes(topology.connections, topology.devices, zoom);
  return (
    <>
      <svg className="absolute inset-0 w-full h-full pointer-events-none" style={{ overflow: 'visible' }}>
        {topology.connections.map(({ id, type }) => {
          const { color, dash } = getLinkAppearance(type, true);
          return <path key={id} data-arriving-cable d={routes.get(id)?.path} fill="none" stroke={color} strokeWidth={2} strokeDasharray={dash} opacity={0.5} />;
        })}
      </svg>
      {topology.devices.map(device => <ArrivingDeviceCard key={device.id} device={device} />)}
    </>
  );
}
