/**
 * NetworkDesigner - Main component for network topology design
 * Integrates all UI components with Sprint 1 device classes
 *
 * Terminal tiling inspired by i3/sway/dwm:
 *   - Multiple layout modes: stack, split-h, split-v, grid, master-stack
 *   - Keyboard shortcuts: Mod+h/v/g/s/m to change layout
 *   - Focused terminal concept for stack/master modes
 *
 * Terminal state managed by TerminalManager singleton — sessions survive
 * mount/unmount and are consistent across all tile views.
 */

import { lazy, Suspense, useState, useCallback, useMemo, useEffect, useSyncExternalStore } from 'react';
import { DevicePalette } from './DevicePalette';
import { NetworkCanvas } from './NetworkCanvas';
import { PropertiesPanel } from './PropertiesPanel';
import { Toolbar } from './Toolbar';
import { HelpDialog } from './HelpDialog';
import { SettingsDialog } from '@/components/settings';
import { SaveTopologyDialog } from './SaveTopologyDialog';
import { useWorkspacePreparation } from './useWorkspacePreparation';
import { loadTerminalModal } from './loadTerminalModal';
import { ExportImageDialog } from './ExportImageDialog';
import { OpenTopologyDialog } from './OpenTopologyDialog';
import { ConfirmDialog } from './ConfirmDialog';
import { MessageDialog } from './MessageDialog';
import { TopologyWorkNotice, type TopologyWork } from './TopologyWorkNotice';
import { TerminalTaskbar } from './MinimizedTerminals';
import { PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen } from 'lucide-react';
import type { Equipment } from '@/network/equipment/Equipment';
import { useCommitAgainOn } from '@/hooks/useCommitAgainOn';
import { useNetworkStore } from '@/store/networkStore';
import { getLocale, translate } from '@/i18n';
import { useLocale } from '@/i18n/useLocale';
import { saveTopologyToBrowser, loadTopologyFromBrowser } from '@/store/localStorageTopology';
import { loadTopologySerializer } from '@/store/loadTopologySerializer';
import type { TopologyExport } from '@/store/topologySerializer';
import { cn } from '@/lib/utils';
import { lazyTerminalManager } from '@/terminal/lazyTerminalManager';
import { reportChunkFailure } from '@/deploymentSkewBrowser';

const TerminalModal = lazy(() => loadTerminalModal().then((module) => ({ default: module.TerminalModal })));

/** Available tiling layout modes */
export type TileLayout = 'stack' | 'split-h' | 'split-v' | 'grid' | 'master-stack';

export function NetworkDesigner() {
  const { t } = useLocale();
  useWorkspacePreparation();
  const [projectName, setProjectName] = useState('My Network');
  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(false);

  // Tiling state
  const [tileLayout, setTileLayout] = useState<TileLayout>('grid');
  const [focusedIndex, setFocusedIndex] = useState(0);

  // Minimized sessions (by session ID)
  const [minimizedSessions, setMinimizedSessions] = useState<Set<string>>(new Set());

  // "Show desktop" peek — hides the terminal overlay to reveal the
  // topology without closing or minimizing any session.
  const [desktopPeek, setDesktopPeek] = useState(false);

  // Help dialog
  const [helpOpen, setHelpOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Save/Open/Clear-All/Reset dialogs — replace window.prompt/alert/confirm
  // (rapport 09 audit, item #54).
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const [openDialogOpen, setOpenDialogOpen] = useState(false);
  const [clearAllConfirmOpen, setClearAllConfirmOpen] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [exportConfirmOpen, setExportConfirmOpen] = useState(false);
  const [importConfirmOpen, setImportConfirmOpen] = useState(false);
  const [exportImageOpen, setExportImageOpen] = useState(false);
  const [message, setMessage] = useState<{ title: string; description: string } | null>(null);
  const [topologyWork, setTopologyWork] = useState<TopologyWork | null>(null);
  const endTopologyWork = useCallback((ended: TopologyWork) => setTopologyWork(current => (current === ended ? null : current)), []);

  const { getDevices, clearAll, replaceTopology, drawOpeningTopology, endOpening, deviceInstances, connections } = useNetworkStore();
  useCommitAgainOn(deviceInstances);
  const devices = getDevices();
  const undo = useNetworkStore(s => s.undo);
  const redo = useNetworkStore(s => s.redo);
  const canUndo = useNetworkStore(s => s.historyPast.length > 0);
  const canRedo = useNetworkStore(s => s.historyFuture.length > 0);

  // Subscribe to TerminalManager for reactive updates
  const manager = lazyTerminalManager;
  useSyncExternalStore(manager.subscribe, manager.getVersion);

  // Derive session list from manager
  const allSessions = useMemo(() => {
    return Array.from(manager.getAllSessions().entries());
  }, [manager.getVersion()]);

  // ── Export/Import handlers ──
  // Export/Import both hand back a file that only captures configurable
  // device state, not live sessions/protocol state — surfaced up front
  // via a confirm dialog rather than silently, per rapport 09 item #55.
  const writeTopology = useCallback(async (name: string, deliver: (topology: TopologyExport) => void | Promise<void>, failure: 'designer.exportFailed' | 'designer.saveFailed') => {
    setTopologyWork('writing');
    try {
      const { exportTopologyAside } = await loadTopologySerializer();
      await deliver(await exportTopologyAside(name, deviceInstances, connections, { moment: 'timePasses' }));
    } catch (err) {
      setMessage({ title: translate(getLocale(), failure), description: err instanceof Error ? err.message : String(err) });
    } finally {
      endTopologyWork('writing');
    }
  }, [deviceInstances, connections, endTopologyWork]);

  const runExport = useCallback(async () => {
    const { downloadTopologyJSON } = await loadTopologySerializer();
    await writeTopology(projectName, downloadTopologyJSON, 'designer.exportFailed');
  }, [projectName, writeTopology]);

  const handleExport = useCallback(() => setExportConfirmOpen(true), []);
  const handleExportImage = useCallback(() => setExportImageOpen(true), []);

  const openTopology = useCallback(async (read: () => Promise<TopologyExport>, failure: 'designer.importFailed' | 'designer.openFailed') => {
    try {
      const topology = await read();
      const { importTopology } = await loadTopologySerializer();
      const result = await importTopology(topology, drawOpeningTopology);
      replaceTopology(result.deviceInstances, result.connections);
      setProjectName(result.projectName);
      setMinimizedSessions(new Set());
      if (result.warnings.length > 0) {
        setMessage({ title: translate(getLocale(), 'designer.importWarnings'), description: result.warnings.slice(0, 12).join('\n') });
      }
    } catch (err) {
      const description = err instanceof Error ? err.message : String(err);
      if (description !== 'No file selected') setMessage({ title: translate(getLocale(), failure), description });
    } finally {
      endOpening();
      endTopologyWork('opening');
    }
  }, [replaceTopology, drawOpeningTopology, endOpening, endTopologyWork]);

  const runImport = useCallback(() => openTopology(async () => {
    const { openTopologyFile } = await loadTopologySerializer();
    return openTopologyFile(() => setTopologyWork('opening'));
  }, 'designer.importFailed'), [openTopology]);

  const handleImport = useCallback(() => {
    if (deviceInstances.size > 0) {
      setImportConfirmOpen(true);
      return;
    }
    runImport();
  }, [deviceInstances, runImport]);

  // ── Save / Open via localStorage — dialogs, not window.prompt ──
  const handleSave = useCallback(() => setSaveDialogOpen(true), []);

  const handleSaveTopology = useCallback((name: string) => writeTopology(name, async (topology) => {
    await saveTopologyToBrowser(name, topology);
    setProjectName(name);
  }, 'designer.saveFailed'), [writeTopology]);

  const handleOpen = useCallback(() => setOpenDialogOpen(true), []);

  const handleOpenTopology = useCallback((name: string) => openTopology(async () => {
    setTopologyWork('opening');
    const topology = await loadTopologyFromBrowser(name);
    if (!topology) throw new Error(translate(getLocale(), 'designer.openCorrupted'));
    return topology;
  }, 'designer.openFailed'), [openTopology]);

  // ── Clear All: destructive, so ask first (Reset already does) ──
  const handleClearAll = useCallback(() => {
    if (deviceInstances.size === 0) return;
    setClearAllConfirmOpen(true);
  }, [deviceInstances]);

  // ── Reset: power-cycle every device on the canvas ──
  const handleReset = useCallback(() => {
    if (deviceInstances.size === 0) return;
    setResetConfirmOpen(true);
  }, [deviceInstances]);

  const handleResetConfirmed = useCallback(() => {
    deviceInstances.forEach((device) => {
      try { device.powerOff(); } catch { /* ignore */ }
    });
    deviceInstances.forEach((device) => {
      try { device.powerOn(); } catch { /* ignore */ }
    });
  }, [deviceInstances]);

  const handleOpenTerminal = useCallback(async (device: Equipment, line?: 'console' | 'vty', runAsAdministrator = false) => {
    if (!device.getIsPoweredOn()) return;

    let sessionId: string | null;
    try {
      sessionId = await manager.openTerminal(device, line, runAsAdministrator);
    } catch (error) {
      if (reportChunkFailure(error)) return;
      throw error;
    }
    if (sessionId) {
      // Opening a terminal should surface it, even if the user was
      // peeking at the desktop.
      setDesktopPeek(false);
      // If it was somehow minimized, un-minimize it
      setMinimizedSessions(prev => {
        if (prev.has(sessionId)) {
          const next = new Set(prev);
          next.delete(sessionId);
          return next;
        }
        return prev;
      });
    }
  }, [manager]);

  const handleOpenTerminalAsAdministrator = useCallback(
    (device: Equipment) => handleOpenTerminal(device, undefined, true), [handleOpenTerminal],
  );

  const handleCloseTerminal = useCallback((sessionId: string) => {
    manager.closeTerminal(sessionId);
    setMinimizedSessions(prev => {
      if (prev.has(sessionId)) {
        const next = new Set(prev);
        next.delete(sessionId);
        return next;
      }
      return prev;
    });
  }, [manager]);

  const handleToggleTerminal = useCallback((sessionId: string) => {
    // Clicking a tab while peeking at the desktop brings the terminals
    // back with that session shown, rather than toggling its minimized state.
    if (desktopPeek) {
      setDesktopPeek(false);
      setMinimizedSessions(prev => {
        if (!prev.has(sessionId)) return prev;
        const next = new Set(prev);
        next.delete(sessionId);
        return next;
      });
      return;
    }
    setMinimizedSessions(prev => {
      const next = new Set(prev);
      if (next.has(sessionId)) {
        next.delete(sessionId);
      } else {
        next.add(sessionId);
      }
      return next;
    });
  }, [desktopPeek]);

  const handleMinimizeTerminal = useCallback((sessionId: string) => {
    setMinimizedSessions(prev => {
      const next = new Set(prev);
      next.add(sessionId);
      return next;
    });
  }, []);

  // Get visible (non-minimized) sessions
  const visibleSessions = useMemo(() => {
    return allSessions.filter(([id]) => !minimizedSessions.has(id));
  }, [allSessions, minimizedSessions]);

  // Clamp focused index
  useEffect(() => {
    if (focusedIndex >= visibleSessions.length) {
      setFocusedIndex(Math.max(0, visibleSessions.length - 1));
    }
  }, [visibleSessions.length, focusedIndex]);

  // Prune dangling entries from minimizedSessions whenever the live session
  // set shrinks (e.g. device removed via bus event, clearAll, etc.). Without
  // this, the React-only Set keeps stale ids forever.
  useEffect(() => {
    const liveIds = new Set(allSessions.map(([id]) => id));
    setMinimizedSessions(prev => {
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (liveIds.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [allSessions]);

  // Keyboard shortcuts for tiling (Alt+key)
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (visibleSessions.length === 0) return;

      if (e.altKey) {
        switch (e.key.toLowerCase()) {
          case 'h': e.preventDefault(); setTileLayout('split-h'); break;
          case 'v': e.preventDefault(); setTileLayout('split-v'); break;
          case 'g': e.preventDefault(); setTileLayout('grid'); break;
          case 's': e.preventDefault(); setTileLayout('stack'); break;
          case 'm': e.preventDefault(); setTileLayout('master-stack'); break;
          case 'j':
            e.preventDefault();
            setFocusedIndex(prev => (prev + 1) % visibleSessions.length);
            break;
          case 'k':
            e.preventDefault();
            setFocusedIndex(prev => (prev - 1 + visibleSessions.length) % visibleSessions.length);
            break;
        }
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [visibleSessions.length]);

  // Ctrl/Cmd+Z / Ctrl/Cmd+Shift+Z (or +Y) — graph undo/redo (rapport 09
  // audit, item #54). Skipped while a text input/textarea/contenteditable
  // has focus (terminal input, Save dialog's name field, …) so this
  // doesn't hijack the browser's own text-edit undo there.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const active = document.activeElement;
      const isTextInput = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement
        || (active instanceof HTMLElement && active.isContentEditable);
      if (isTextInput) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if ((key === 'z' && e.shiftKey) || key === 'y') {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [undo, redo]);

  const hasOpenTerminals = allSessions.length > 0;
  const hasVisibleTerminals = visibleSessions.length > 0;

  // ── Render tiled terminals based on layout mode ──
  const renderTiledTerminals = () => {
    const count = visibleSessions.length;
    if (count === 0) return null;

    const renderTerminal = (sessionId: string) => {
      const session = manager.getSession(sessionId);
      if (!session) return null;
      return (
        <div key={sessionId} className="min-h-0 min-w-0 w-full h-full">
          <Suspense fallback={null}>
            <TerminalModal
              session={session}
              onClose={() => handleCloseTerminal(sessionId)}
              onMinimize={() => handleMinimizeTerminal(sessionId)}
              onNewVtyWindow={() => handleOpenTerminal(session.device, 'vty')}
              embedded
            />
          </Suspense>
        </div>
      );
    };

    switch (tileLayout) {
      case 'stack': {
        const idx = Math.min(focusedIndex, count - 1);
        const [sessionId] = visibleSessions[idx];
        return (
          <div className="w-full h-full">
            {renderTerminal(sessionId)}
          </div>
        );
      }

      case 'split-h': {
        return (
          <div className="w-full h-full flex gap-1">
            {visibleSessions.map(([id]) => (
              <div key={id} className="flex-1 min-w-0 h-full">
                {renderTerminal(id)}
              </div>
            ))}
          </div>
        );
      }

      case 'split-v': {
        return (
          <div className="w-full h-full flex flex-col gap-1">
            {visibleSessions.map(([id]) => (
              <div key={id} className="flex-1 min-h-0 w-full">
                {renderTerminal(id)}
              </div>
            ))}
          </div>
        );
      }

      case 'master-stack': {
        if (count === 1) {
          const [id] = visibleSessions[0];
          return <div className="w-full h-full">{renderTerminal(id)}</div>;
        }
        const masterIdx = Math.min(focusedIndex, count - 1);
        const [masterId] = visibleSessions[masterIdx];
        const stackSessions = visibleSessions.filter((_, i) => i !== masterIdx);

        return (
          <div className="w-full h-full flex gap-1">
            <div className="h-full min-w-0" style={{ flex: '0 0 60%' }}>
              {renderTerminal(masterId)}
            </div>
            <div className="h-full min-w-0 flex flex-col gap-1" style={{ flex: '0 0 calc(40% - 4px)' }}>
              {stackSessions.map(([id]) => (
                <div key={id} className="flex-1 min-h-0 w-full">
                  {renderTerminal(id)}
                </div>
              ))}
            </div>
          </div>
        );
      }

      case 'grid':
      default: {
        const cols = count <= 1 ? 1 : count <= 4 ? 2 : 3;
        const rows = Math.ceil(count / cols);
        return (
          <div
            className="w-full h-full grid gap-1"
            style={{
              gridTemplateColumns: `repeat(${cols}, 1fr)`,
              gridTemplateRows: `repeat(${rows}, 1fr)`,
            }}
          >
            {visibleSessions.map(([id]) => renderTerminal(id))}
          </div>
        );
      }
    }
  };

  return (
    <div className="h-screen flex flex-col bg-background overflow-hidden">
      <Toolbar
        projectName={projectName}
        onProjectNameChange={setProjectName}
        onClearAll={handleClearAll}
        hasDevices={devices.length > 0}
        onExport={handleExport}
        onExportImage={handleExportImage}
        onImport={handleImport}
        onSave={handleSave}
        onOpen={handleOpen}
        onReset={handleReset}
        onHelp={() => setHelpOpen(true)}
        onSettings={() => setSettingsOpen(true)}
        onUndo={undo}
        onRedo={redo}
        canUndo={canUndo}
        canRedo={canRedo}
      />
      <HelpDialog open={helpOpen} onOpenChange={setHelpOpen} />
      <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} />
      <ExportImageDialog
        open={exportImageOpen}
        onOpenChange={setExportImageOpen}
        projectName={projectName}
        devices={devices}
        connections={connections}
        onError={(title, description) => setMessage({ title, description })}
      />
      <SaveTopologyDialog
        open={saveDialogOpen}
        onOpenChange={setSaveDialogOpen}
        defaultName={projectName}
        onSave={handleSaveTopology}
      />
      <OpenTopologyDialog
        open={openDialogOpen}
        onOpenChange={setOpenDialogOpen}
        onOpen={handleOpenTopology}
        confirmReplace={deviceInstances.size > 0}
      />
      <ConfirmDialog
        open={exportConfirmOpen}
        onOpenChange={setExportConfirmOpen}
        title={t('designer.exportTitle')}
        description={t('topology.saveCaveats')}
        confirmLabel={t('designer.export')}
        onConfirm={runExport}
      />
      <ConfirmDialog
        open={importConfirmOpen}
        onOpenChange={setImportConfirmOpen}
        title={t('designer.importReplaceTitle')}
        description={t('designer.importReplaceDescription')}
        confirmLabel={t('designer.importReplace')}
        destructive
        onConfirm={runImport}
      />
      <ConfirmDialog
        open={clearAllConfirmOpen}
        onOpenChange={setClearAllConfirmOpen}
        title={t('designer.clearAllTitle')}
        description={t('designer.clearAllDescription', { count: deviceInstances.size })}
        confirmLabel={t('designer.clearAll')}
        destructive
        onConfirm={clearAll}
      />
      <ConfirmDialog
        open={resetConfirmOpen}
        onOpenChange={setResetConfirmOpen}
        title={t('designer.resetTitle')}
        description={t('designer.resetDescription', { count: deviceInstances.size })}
        confirmLabel={t('designer.reset')}
        onConfirm={handleResetConfirmed}
      />
      {topologyWork !== null && <TopologyWorkNotice work={topologyWork} />}
      <MessageDialog
        open={message !== null}
        onOpenChange={(o) => { if (!o) setMessage(null); }}
        title={message?.title ?? ''}
        description={message?.description ?? ''}
      />

      <div className={cn(
        "flex-1 flex overflow-hidden",
        hasOpenTerminals && "pb-10"
      )}>
        {/* Left sidepane */}
        <div className="relative flex">
          <div className={`transition-all duration-300 ease-in-out overflow-hidden ${leftCollapsed ? 'w-0' : 'w-auto'}`}>
            <DevicePalette />
          </div>
          <button
            onClick={() => setLeftCollapsed(prev => !prev)}
            className="absolute -right-3 top-3 z-10 p-1 rounded-md bg-card/80 border border-white/10 hover:bg-white/10 transition-colors backdrop-blur-sm"
            title={leftCollapsed ? t('designer.showEquipment') : t('designer.hideEquipment')}
            aria-label={leftCollapsed ? t('designer.showEquipment') : t('designer.hideEquipment')}
            aria-expanded={!leftCollapsed}
          >
            {leftCollapsed ? <PanelLeftOpen className="w-3.5 h-3.5 text-muted-foreground" /> : <PanelLeftClose className="w-3.5 h-3.5 text-muted-foreground" />}
          </button>
        </div>

        <NetworkCanvas onOpenTerminal={handleOpenTerminal}
          onOpenTerminalAsAdministrator={handleOpenTerminalAsAdministrator} />

        {/* Right sidepane */}
        <div className="relative flex">
          <button
            onClick={() => setRightCollapsed(prev => !prev)}
            className="absolute -left-3 top-3 z-10 p-1 rounded-md bg-card/80 border border-white/10 hover:bg-white/10 transition-colors backdrop-blur-sm"
            title={rightCollapsed ? t('designer.showProperties') : t('designer.hideProperties')}
            aria-label={rightCollapsed ? t('designer.showProperties') : t('designer.hideProperties')}
            aria-expanded={!rightCollapsed}
          >
            {rightCollapsed ? <PanelRightOpen className="w-3.5 h-3.5 text-muted-foreground" /> : <PanelRightClose className="w-3.5 h-3.5 text-muted-foreground" />}
          </button>
          <div className={`transition-all duration-300 ease-in-out overflow-hidden ${rightCollapsed ? 'w-0' : 'w-auto'}`}>
            <PropertiesPanel />
          </div>
        </div>
      </div>

      {/* ── Terminal tile overlay (hidden while peeking at the desktop) ── */}
      {hasVisibleTerminals && !desktopPeek && (
        <div
          /*
            La zone de tuilage couvre l'écran et prend la main : elle est
            annoncée comme telle. `aria-modal` n'est PAS posé, et c'est
            volontaire — contrairement à une fenêtre unique, cette zone
            n'exclut pas le reste de l'application : la barre des tâches
            en dessous reste utilisable, et le prétendre inaccessible
            tromperait un lecteur d'écran.
          */
          role="region"
          aria-label={t('designer.tiledTerminals')}
          className={cn(
            "fixed inset-0 z-50",
            "bg-black/60 backdrop-blur-sm",
            hasOpenTerminals && "bottom-10"
          )}
        >
          <div className="w-full h-full p-1">
            {renderTiledTerminals()}
          </div>
        </div>
      )}

      {/* No hidden divs needed — session state lives in TerminalManager, not React */}

      {/* ── Always-visible terminal taskbar ── */}
      {hasOpenTerminals && (
        <TerminalTaskbar
          sessions={allSessions}
          minimizedIds={minimizedSessions}
          onToggle={handleToggleTerminal}
          onClose={handleCloseTerminal}
          tileLayout={tileLayout}
          onLayoutChange={setTileLayout}
          focusedIndex={focusedIndex}
          visibleCount={visibleSessions.length}
          onFocusChange={setFocusedIndex}
          desktopPeek={desktopPeek}
          onToggleDesktop={() => setDesktopPeek(p => !p)}
        />
      )}
    </div>
  );
}
