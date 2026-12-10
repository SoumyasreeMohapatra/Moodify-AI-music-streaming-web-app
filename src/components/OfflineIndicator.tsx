import React from 'react';
import {WifiOff} from 'lucide-react';

interface OfflineIndicatorProps {
  isOnline: boolean;
  onGoToOfflineVault: () => void;
}

export const OfflineIndicator: React.FC<OfflineIndicatorProps> = ({
  isOnline,
  onGoToOfflineVault,
}) => {
  if (isOnline) return null;

  return (
    <div className="fixed top-16 right-4 z-40 flex items-center gap-2.5 rounded-lg bg-amber-500/95 px-3.5 py-2 text-xs font-medium text-zinc-950 shadow-lg backdrop-blur-md">
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Offline Mode — Playing from your saved vault</span>
      <button
        type="button"
        onClick={onGoToOfflineVault}
        className="underline font-semibold hover:opacity-80 whitespace-nowrap"
      >
        Open Vault
      </button>
    </div>
  );
};
