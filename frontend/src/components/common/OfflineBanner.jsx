import React from 'react';
import { useOffline } from '../../context/OfflineContext';
import { WifiOff, Wifi, RefreshCw, CheckCircle2 } from 'lucide-react';

const OfflineBanner = () => {
  const { isOnline, isSyncing, syncStatus, pendingQueueCount } = useOffline();

  if (isOnline && !syncStatus && !isSyncing && pendingQueueCount === 0) {
    return null;
  }

  return (
    <div className="w-full z-40 transition-all duration-300">
      {!isOnline && (
        <div className="bg-amber-500/12 dark:bg-amber-500/10 border-b border-amber-500/25 px-4 md:px-6 py-2.5 text-xs font-semibold text-amber-700 dark:text-amber-300 flex items-center justify-between gap-3 backdrop-blur-xl">
          <div className="flex items-center gap-2.5">
            <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse shrink-0" />
            <WifiOff className="w-3.5 h-3.5 shrink-0 text-amber-500" />
            <span className="leading-snug">
              <strong className="font-bold">Offline Mode Active</strong>
              <span className="hidden sm:inline opacity-85"> — Using local IndexedDB cache. Changes will auto-sync once you reconnect.</span>
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {pendingQueueCount > 0 && (
              <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/30 text-[10px] font-bold tracking-wide uppercase">
                {pendingQueueCount} pending
              </span>
            )}
            <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold tracking-wide uppercase">
              IndexedDB Ready
            </span>
          </div>
        </div>
      )}

      {isOnline && isSyncing && (
        <div className="bg-blue-500/10 border-b border-blue-500/20 px-4 md:px-6 py-2 text-xs font-semibold text-blue-700 dark:text-blue-300 flex items-center justify-between backdrop-blur-xl">
          <div className="flex items-center gap-2">
            <RefreshCw className="w-3.5 h-3.5 shrink-0 text-blue-500 animate-spin" />
            <span>{syncStatus || 'Syncing latest updates with cloud...'}</span>
          </div>
        </div>
      )}

      {isOnline && !isSyncing && syncStatus && (
        <div className="bg-emerald-500/10 border-b border-emerald-500/20 px-4 md:px-6 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300 flex items-center justify-between backdrop-blur-xl animate-in fade-in duration-300">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-500" />
            <span>{syncStatus}</span>
          </div>
        </div>
      )}
    </div>
  );
};

export default OfflineBanner;
