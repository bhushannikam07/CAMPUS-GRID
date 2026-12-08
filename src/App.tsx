import { useEffect, useState } from 'react';
import {
  Activity,
  Building2,
  LayoutDashboard,
  Menu,
  Play,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { fetchCampusState, runCampusOptimization } from './api/client.ts';
import { MaintenanceView } from './components/MaintenanceView.tsx';
import { OptimizerView } from './components/OptimizerView.tsx';
import { OverviewView } from './components/OverviewView.tsx';
import { RoomsView } from './components/RoomsView.tsx';
import type { CampusStateSnapshot } from './shared/types.ts';

type NavTab = 'overview' | 'optimizer' | 'maintenance' | 'rooms';

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'optimizer', label: 'Space Optimizer', icon: SlidersHorizontal },
  { id: 'maintenance', label: 'Maintenance', icon: Activity },
  { id: 'rooms', label: 'Room Inventory', icon: Building2 },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [snapshot, setSnapshot] = useState<CampusStateSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [optimizing, setOptimizing] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  async function loadInitialState() {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await fetchCampusState();
      setSnapshot(data);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to connect to CampusGrid API.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadInitialState();
  }, []);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setMobileMenuOpen(false);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  async function handleQuickOptimize() {
    if (!snapshot) return;
    setOptimizing(true);
    try {
      const res = await runCampusOptimization({ applyAssignments: true });
      setSnapshot(res.snapshot);
      setActiveTab('optimizer');
      setStatusMessage(
        `Applied optimized schedule: ${res.snapshot.lastOptimization.estimatedDailyKwhSaved.toFixed(1)} kWh/day saved.`,
      );
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Optimization failed.');
    } finally {
      setOptimizing(false);
    }
  }

  const currentNavLabel = NAV_ITEMS.find((n) => n.id === activeTab)?.label ?? 'Overview';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-blue-700 focus:px-4 focus:py-2 focus:text-xs focus:font-medium focus:text-white"
      >
        Skip to main content
      </a>

      <div className="flex min-h-screen">
        {/* Desktop Sidebar */}
        <aside
          aria-label="Primary navigation"
          className="hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-white lg:flex"
        >
          <div className="flex h-16 items-center border-b border-slate-200 px-6">
            <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
              CampusGrid
            </span>
          </div>

          <nav className="flex-1 space-y-1 px-3 py-5">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium whitespace-nowrap transition-colors ${
                    isActive
                      ? 'bg-blue-50 text-blue-800'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 ${isActive ? 'text-blue-700' : 'text-slate-400'}`}
                    aria-hidden="true"
                  />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="border-t border-slate-200 p-4 text-xs text-slate-500">
            <p className="font-medium text-slate-700">Campus Operations Console</p>
            <p className="mt-0.5 tabular-nums">
              {snapshot
                ? `${snapshot.rooms.length} rooms · ${snapshot.sessions.length} courses`
                : 'Loading campus roster...'}
            </p>
          </div>
        </aside>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <div
              className="fixed inset-0 bg-slate-900/40"
              onClick={() => setMobileMenuOpen(false)}
              aria-hidden="true"
            />
            <aside
              aria-label="Mobile navigation"
              className="relative z-10 flex w-64 flex-col bg-white shadow-xl"
            >
              <div className="flex h-16 items-center justify-between border-b border-slate-200 px-5">
                <span className="font-display text-lg font-bold text-slate-900">CampusGrid</span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close navigation menu"
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <nav className="flex-1 space-y-1 px-3 py-4">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveTab(item.id);
                        setMobileMenuOpen(false);
                      }}
                      aria-current={isActive ? 'page' : undefined}
                      className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium ${
                        isActive
                          ? 'bg-blue-50 text-blue-800'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>
            </aside>
          </div>
        )}

        {/* Main Content Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-16 items-center justify-between gap-8 border-b border-slate-200 bg-white px-4 sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open navigation menu"
                aria-expanded={mobileMenuOpen}
                className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
              >
                <Menu className="h-5 w-5" />
              </button>
              <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-sm">
                <span className="font-medium text-slate-500 whitespace-nowrap shrink-0">
                  Operations
                </span>
                <span className="text-slate-300" aria-hidden="true">
                  /
                </span>
                <h1 className="truncate font-display text-sm font-semibold text-slate-900 sm:text-base">
                  {currentNavLabel}
                </h1>
              </nav>
            </div>

            <button
              type="button"
              onClick={handleQuickOptimize}
              disabled={!snapshot || optimizing}
              className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              {optimizing ? 'Optimizing...' : 'Run Optimization'}
            </button>
          </header>

          <main id="main-content" className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-[1280px] space-y-5">
              {statusMessage && (
                <div
                  role="status"
                  aria-live="polite"
                  className="flex items-center justify-between gap-4 rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs font-medium text-blue-900"
                >
                  <span>{statusMessage}</span>
                  <button
                    type="button"
                    onClick={() => setStatusMessage('')}
                    aria-label="Dismiss notification"
                    className="rounded p-1 hover:bg-blue-100"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {loading && (
                <div className="space-y-4" aria-label="Loading campus data">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    {[1, 2, 3, 4].map((idx) => (
                      <div
                        key={idx}
                        className="h-28 animate-pulse rounded-xl border border-slate-200 bg-white"
                      />
                    ))}
                  </div>
                  <div className="h-72 animate-pulse rounded-xl border border-slate-200 bg-white" />
                </div>
              )}

              {!loading && loadError && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-200 bg-white p-6 text-center"
                >
                  <p className="text-sm font-medium text-red-800">{loadError}</p>
                  <button
                    type="button"
                    onClick={loadInitialState}
                    className="mt-4 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800"
                  >
                    Retry Connection
                  </button>
                </div>
              )}

              {!loading && !loadError && snapshot && (
                <>
                  {activeTab === 'overview' && (
                    <OverviewView snapshot={snapshot} onNavigate={setActiveTab} />
                  )}
                  {activeTab === 'optimizer' && (
                    <OptimizerView
                      snapshot={snapshot}
                      onSnapshotChange={setSnapshot}
                      onStatusMessage={setStatusMessage}
                    />
                  )}
                  {activeTab === 'maintenance' && (
                    <MaintenanceView
                      snapshot={snapshot}
                      onSnapshotChange={setSnapshot}
                      onStatusMessage={setStatusMessage}
                    />
                  )}
                  {activeTab === 'rooms' && <RoomsView snapshot={snapshot} />}
                </>
              )}
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}
