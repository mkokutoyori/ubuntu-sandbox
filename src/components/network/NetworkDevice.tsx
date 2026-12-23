/**
 * NetworkDevice - Visual representation of a device on the canvas
 *
 * When the user clicks "Connect", an InterfaceSelectorPopover appears
 * to let them pick the source interface and cable type.
 * When clicking a target device in connection mode, another popover
 * appears for the target interface selection.
 */

import { useLocale } from '@/i18n/useLocale';
import { memo, useRef, useState, useCallback, useEffect } from 'react';
import { Power, ShieldCheck, Terminal, Trash2, Link } from 'lucide-react';
import { DeviceIcon } from './DeviceIcon';
import { InterfaceSelectorPopover } from './InterfaceSelectorPopover';
import { NetworkDeviceUI, useNetworkStore } from '@/store/networkStore';
import { hasTerminalSupport } from '@/network/core/deviceCatalog';
import type { Equipment } from '@/network/equipment/Equipment';
import type { ConnectionType } from '@/network/core/types';
type BaseDevice = Equipment;
import { cn } from '@/lib/utils';
import { NETWORK_CANVAS_ID, screenToWorld, type CanvasPoint } from './canvas-geometry';

function pointerOnMap(clientX: number, clientY: number): CanvasPoint | null {
  const canvas = document.getElementById(NETWORK_CANVAS_ID);
  if (!canvas) return null;
  const { panX, panY, zoom } = useNetworkStore.getState();
  return screenToWorld(clientX, clientY, canvas.getBoundingClientRect(), { panX, panY, zoom });
}

interface NetworkDeviceProps {
  device: NetworkDeviceUI;
  onOpenTerminal?: (device: BaseDevice) => void;
  onOpenTerminalAsAdministrator?: (device: BaseDevice) => void;
}

function NetworkDeviceImpl({ device, onOpenTerminal, onOpenTerminalAsAdministrator }: NetworkDeviceProps) {
  const { t } = useLocale();
  // Per-field selectors: zustand bails out when the selected slice is
  // unchanged, so dragging ANOTHER node (a store revision tick) no
  // longer re-renders this one. Actions are stable references.
  const selectDevice = useNetworkStore(s => s.selectDevice);
  const moveDevice = useNetworkStore(s => s.moveDevice);
  const commitMove = useNetworkStore(s => s.commitMove);
  const removeDevice = useNetworkStore(s => s.removeDevice);
  const updateDevice = useNetworkStore(s => s.updateDevice);
  const startConnecting = useNetworkStore(s => s.startConnecting);
  const finishConnecting = useNetworkStore(s => s.finishConnecting);
  const cancelConnecting = useNetworkStore(s => s.cancelConnecting);
  const selectedDeviceId = useNetworkStore(s => s.selectedDeviceId);
  const isConnecting = useNetworkStore(s => s.isConnecting);
  const connectionSource = useNetworkStore(s => s.connectionSource);
  const connections = useNetworkStore(s => s.connections);

  const [isDragging, setIsDragging] = useState(false);
  const [showSourceSelector, setShowSourceSelector] = useState(false);
  const [showTargetSelector, setShowTargetSelector] = useState(false);
  const [popoverPosition, setPopoverPosition] = useState({ x: 0, y: 0 });
  const dragOffset = useRef({ x: 0, y: 0 });
  const dragStartPos = useRef({ x: 0, y: 0 });
  const deviceRef = useRef<HTMLDivElement>(null);

  const isSelected = selectedDeviceId === device.id;
  const isConnectionSource = connectionSource?.deviceId === device.id;
  const hasTerminal = hasTerminalSupport(device.type);

  const getPopoverPosition = useCallback(() => {
    if (!deviceRef.current) return { x: 0, y: 0 };
    const rect = deviceRef.current.getBoundingClientRect();
    return {
      x: rect.right + 8,
      y: rect.top
    };
  }, []);

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();

    if (isConnecting && !isConnectionSource) {
      // Show target interface selector instead of auto-selecting
      setPopoverPosition(getPopoverPosition());
      setShowTargetSelector(true);
      return;
    }

    selectDevice(device.id);
    setIsDragging(true);
    dragStartPos.current = { x: device.x, y: device.y };

    const grabbed = pointerOnMap(e.clientX, e.clientY);
    dragOffset.current = grabbed
      ? { x: grabbed.x - device.x, y: grabbed.y - device.y }
      : { x: 0, y: 0 };
  }, [device, isConnecting, isConnectionSource, selectDevice, getPopoverPosition]);

  useEffect(() => {
    if (!isDragging) return;

    const handleMouseMove = (e: MouseEvent) => {
      const pointer = pointerOnMap(e.clientX, e.clientY);
      if (!pointer) return;
      moveDevice(device.id, pointer.x - dragOffset.current.x, pointer.y - dragOffset.current.y);
    };

    const handleMouseUp = () => {
      setIsDragging(false);
      // One undo step per drag gesture, not per pixel — the position was
      // already applied live via moveDevice above.
      const current = useNetworkStore.getState().deviceInstances.get(device.id);
      if (current) {
        const pos = current.getPosition();
        commitMove(device.id, dragStartPos.current, { x: pos.x, y: pos.y });
      }
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragging, device.id, moveDevice, commitMove]);

  // Open source interface selector (instead of auto-selecting first free)
  const handleStartConnection = (e: React.MouseEvent) => {
    e.stopPropagation();
    setPopoverPosition(getPopoverPosition());
    setShowSourceSelector(true);
  };

  const handleSourceSelect = (interfaceId: string, connectionType: ConnectionType) => {
    setShowSourceSelector(false);
    startConnecting(device.id, interfaceId, connectionType);
  };

  const handleTargetSelect = (interfaceId: string) => {
    setShowTargetSelector(false);
    finishConnecting(device.id, interfaceId);
  };

  const handleDoubleClick = () => {
    if (hasTerminal && onOpenTerminal) {
      onOpenTerminal(device.instance);
    }
  };

  const handleTogglePower = (e: React.MouseEvent) => {
    e.stopPropagation();
    updateDevice(device.id, { isPoweredOn: !device.isPoweredOn });
  };

  const handleFocus = useCallback(() => {
    if (!isConnecting) selectDevice(device.id);
  }, [device.id, isConnecting, selectDevice]);

  // Keyboard equivalent of mouse drag/click: the device card used to be a
  // plain unfocusable <div>, so a keyboard/screen-reader user had no way
  // to select, move, or delete it (rapport 09 audit). Arrow keys nudge
  // position (Shift = bigger step) using the same moveDevice the drag
  // handler uses; Delete/Backspace removes the device; Enter/Space opens
  // the terminal when available, mirroring double-click.
  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    const STEP = e.shiftKey ? 40 : 10;
    const nudge = (x: number, y: number) => {
      const from = { x: device.x, y: device.y };
      const to = { x, y };
      moveDevice(device.id, to.x, to.y);
      commitMove(device.id, from, to);
    };
    switch (e.key) {
      case 'ArrowUp':
        e.preventDefault();
        nudge(device.x, device.y - STEP);
        break;
      case 'ArrowDown':
        e.preventDefault();
        nudge(device.x, device.y + STEP);
        break;
      case 'ArrowLeft':
        e.preventDefault();
        nudge(device.x - STEP, device.y);
        break;
      case 'ArrowRight':
        e.preventDefault();
        nudge(device.x + STEP, device.y);
        break;
      case 'Delete':
      case 'Backspace':
        e.preventDefault();
        removeDevice(device.id);
        break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        if (isConnecting && !isConnectionSource) {
          setPopoverPosition(getPopoverPosition());
          setShowTargetSelector(true);
        } else if (hasTerminal && onOpenTerminal) {
          onOpenTerminal(device.instance);
        }
        break;
      default:
        break;
    }
  }, [
    device, moveDevice, commitMove, removeDevice, isConnecting, isConnectionSource,
    hasTerminal, onOpenTerminal, getPopoverPosition,
  ]);

  const stateLabel = device.isPoweredOn ? t('device.poweredOn') : t('device.poweredOff');
  const deviceAriaLabel = `${device.name} (${device.type}), ${stateLabel}${isSelected ? `, ${t('device.selected')}` : ''}`;

  return (
    <>
      <div
        ref={deviceRef}
        data-device-id={device.id}
        role="button"
        tabIndex={0}
        aria-label={deviceAriaLabel}
        aria-pressed={isSelected}
        className={cn(
          "group absolute flex flex-col items-center gap-1 cursor-pointer select-none",
          "transition-transform duration-75",
          "focus-visible:outline-none",
          isSelected && "z-20",
          isDragging && "z-50"
        )}
        style={{
          left: device.x,
          top: device.y,
          transform: 'translate(-50%, -50%)'
        }}
        onMouseDown={handleMouseDown}
        onDoubleClick={handleDoubleClick}
        onFocus={handleFocus}
        onKeyDown={handleKeyDown}
      >
        {/* Device Card */}
        <div
          className={cn(
            "relative p-3 rounded-xl backdrop-blur-md transition-all",
            "bg-gradient-to-br from-white/10 to-white/5",
            "border shadow-lg",
            isSelected
              ? "border-primary/60 shadow-primary/20 ring-2 ring-primary/30"
              : "border-white/20 hover:border-white/30",
            isConnectionSource && "border-green-500 ring-2 ring-green-500/50",
            isConnecting && !isConnectionSource && "hover:border-green-400 hover:ring-2 hover:ring-green-400/50",
            !device.isPoweredOn && "opacity-50",
            "group-focus-visible:ring-2 group-focus-visible:ring-primary/60"
          )}
        >
          {/* Power indicator */}
          <div
            className={cn(
              "absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full border border-black/20",
              device.isPoweredOn
                ? "bg-green-500 shadow-green-500/50 shadow-sm"
                : "bg-gray-500"
            )}
          />

          <DeviceIcon type={device.type} size={36} />
        </div>

        {/* Device Label */}
        <div className={cn(
          "px-2 py-0.5 rounded-md text-[10px] font-medium",
          "bg-slate-950/90 text-white/90",
          "max-w-[80px] truncate"
        )}>
          {device.name}
        </div>

        {/* Quick Actions (on selection) */}
        {isSelected && !isConnecting && (
          <div className={cn(
            "absolute -bottom-10 left-1/2 -translate-x-1/2",
            "flex items-center gap-1 p-1 rounded-lg",
            "bg-black/60 backdrop-blur-md border border-white/20",
            "animate-in fade-in slide-in-from-top-2 duration-200"
          )}>
            <button
              onClick={handleTogglePower}
              className={cn(
                "p-1.5 rounded-md hover:bg-white/10 transition-colors",
                device.isPoweredOn ? "text-green-400" : "text-gray-400"
              )}
              title={t('device.togglePower')}
              aria-label={device.isPoweredOn ? t('device.powerOff', { name: device.name }) : t('device.powerOn', { name: device.name })}
            >
              <Power className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={handleStartConnection}
              className="p-1.5 rounded-md hover:bg-white/10 text-blue-400 transition-colors"
              title={t('device.connect')}
              aria-label={t('device.connectLabel', { name: device.name })}
            >
              <Link className="w-3.5 h-3.5" />
            </button>
            {hasTerminal && onOpenTerminal && (
              <button
                onClick={(e) => { e.stopPropagation(); onOpenTerminal(device.instance); }}
                className="p-1.5 rounded-md hover:bg-white/10 text-green-400 transition-colors"
                title={t('device.openTerminal')}
                aria-label={t('device.openTerminalLabel', { name: device.name })}
              >
                <Terminal className="w-3.5 h-3.5" />
              </button>
            )}
            {hasTerminal && onOpenTerminalAsAdministrator && device.instance.getOSType() === 'windows' && (
              <button
                onClick={(e) => { e.stopPropagation(); onOpenTerminalAsAdministrator(device.instance); }}
                className="p-1.5 rounded-md hover:bg-white/10 text-amber-400 transition-colors"
                title={t('device.runAsAdministrator')}
                aria-label={t('device.runAsAdministratorLabel', { name: device.name })}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              onClick={(e) => { e.stopPropagation(); removeDevice(device.id); }}
              className="p-1.5 rounded-md hover:bg-white/10 text-red-400 transition-colors"
              title={t('device.delete')}
              aria-label={t('device.deleteLabel', { name: device.name })}
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Source Interface Selector Popover */}
      {showSourceSelector && (
        <InterfaceSelectorPopover
          deviceId={device.id}
          deviceName={device.name}
          interfaces={device.interfaces}
          connections={connections}
          position={popoverPosition}
          isSource={true}
          onSelect={handleSourceSelect}
          onCancel={() => setShowSourceSelector(false)}
        />
      )}

      {/* Target Interface Selector Popover */}
      {showTargetSelector && connectionSource && (
        <InterfaceSelectorPopover
          deviceId={device.id}
          deviceName={device.name}
          interfaces={device.interfaces}
          connections={connections}
          position={popoverPosition}
          isSource={false}
          connectionType={connectionSource.connectionType}
          onSelect={(interfaceId) => handleTargetSelect(interfaceId)}
          onCancel={() => {
            setShowTargetSelector(false);
            cancelConnecting();
          }}
        />
      )}
    </>
  );
}

/**
 * Memoised: the canvas re-renders on every drag tick, but a node only
 * re-renders when ITS snapshot (referentially stabilised by the store)
 * or the terminal callback actually changed.
 */
export const NetworkDevice = memo(NetworkDeviceImpl);
