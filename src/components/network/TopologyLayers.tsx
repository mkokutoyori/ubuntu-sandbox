import { createContext, useContext, type RefObject } from 'react';
import type { Equipment } from '@/network/equipment/Equipment';
import { useActivePackets } from '@/react/hooks/useActivePackets';
import { useNetworkStore, type Connection, type NetworkDeviceUI } from '@/store/networkStore';
import { ArrivingDeviceCard } from './ArrivingDeviceCard';
import type { CanvasPoint } from './canvas-geometry';
import { shouldShowPortLabels, type CableRoute } from './connection-line-logic';
import { ConnectionLabel, ConnectionLine } from './ConnectionLine';
import { NetworkDevice } from './NetworkDevice';
import { OpeningTopology } from './OpeningTopology';
import { PacketAnimation } from './PacketAnimation';
import { useCableRoutes } from './useCableRoutes';

interface DrawnCanvas {
  devices: NetworkDeviceUI[];
  connections: Connection[];
  routes: Map<string, CableRoute>;
}

const DrawnCanvasContext = createContext<DrawnCanvas>({ devices: [], connections: [], routes: new Map() });

interface TopologyLayersProps {
  cableLayerRef: RefObject<SVGSVGElement>;
  pointer: CanvasPoint;
  onOpenTerminal?: (device: Equipment) => void;
  onOpenTerminalAsAdministrator?: (device: Equipment) => void;
}

export function TopologyLayers({ cableLayerRef, pointer, onOpenTerminal, onOpenTerminalAsAdministrator }: TopologyLayersProps) {
  const { getDevices, connections, arrivingDevices, openingTopology, zoom } = useNetworkStore();
  const devices = getDevices();
  const routes = useCableRoutes(connections, devices, zoom);

  if (openingTopology !== null) return <OpeningTopology topology={openingTopology} zoom={zoom} />;
  return (
    <DrawnCanvasContext.Provider value={{ devices, connections, routes }}>
      <svg ref={cableLayerRef} className="absolute inset-0 w-full h-full pointer-events-auto" style={{ overflow: 'visible' }}>
        <Cables />
        <CableBeingDrawn pointer={pointer} />
        <Packets />
      </svg>

      {arrivingDevices.map(arriving => <ArrivingDeviceCard key={arriving.key} device={arriving} />)}
      {devices.map(device => (
        <NetworkDevice
          key={device.id}
          device={device}
          onOpenTerminal={onOpenTerminal}
          onOpenTerminalAsAdministrator={onOpenTerminalAsAdministrator}
        />
      ))}

      {shouldShowPortLabels(zoom) && (
        <svg className="absolute inset-0 w-full h-full pointer-events-none z-10" style={{ overflow: 'visible' }}>
          <CableLabels zoom={zoom} />
        </svg>
      )}
    </DrawnCanvasContext.Provider>
  );
}

function Cables() {
  const { devices, connections, routes } = useContext(DrawnCanvasContext);
  return (
    <>
      {connections.map(connection => {
        const route = routes.get(connection.id);
        if (!route) return null;
        return <ConnectionLine key={connection.id} connection={connection} devices={devices} route={route} />;
      })}
    </>
  );
}

function CableBeingDrawn({ pointer }: { pointer: CanvasPoint }) {
  const { devices } = useContext(DrawnCanvasContext);
  const isConnecting = useNetworkStore(s => s.isConnecting);
  const connectionSource = useNetworkStore(s => s.connectionSource);
  const source = connectionSource ? devices.find(d => d.id === connectionSource.deviceId) : undefined;
  if (!isConnecting || !source) return null;
  return (
    <line
      x1={source.x}
      y1={source.y}
      x2={pointer.x}
      y2={pointer.y}
      stroke="#22c55e"
      strokeWidth={2}
      strokeDasharray="5,5"
      className="pointer-events-none animate-pulse"
    />
  );
}

function Packets() {
  const { devices, connections, routes } = useContext(DrawnCanvasContext);
  const activePackets = useActivePackets();
  return (
    <>
      {activePackets.map(packet => {
        const connection = connections.find(c => c.id === packet.connectionId);
        const route = connection && routes.get(connection.id);
        if (!connection || !route) return null;
        return <PacketAnimation key={packet.id} packet={packet} connection={connection} devices={devices} route={route} />;
      })}
    </>
  );
}

function CableLabels({ zoom }: { zoom: number }) {
  const { devices, connections, routes } = useContext(DrawnCanvasContext);
  return (
    <>
      {connections.map(connection => {
        const route = routes.get(connection.id);
        if (!route) return null;
        return (
          <g key={connection.id} className="pointer-events-auto">
            <ConnectionLabel connection={connection} devices={devices} route={route} zoom={zoom} />
          </g>
        );
      })}
    </>
  );
}
