import { useQueryClient } from '@tanstack/react-query';
import { WifiOff } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, Outlet, ScrollRestoration } from 'react-router';
import { startLiveUpdates } from '../api/live-updates';

function LiveStatus() {
  const client = useQueryClient();
  const [isConnected, setIsConnected] = useState(true);
  useEffect(() => startLiveUpdates(client, setIsConnected), [client]);
  return (
    <div role="status">
      {!isConnected && (
        <p className="flex items-center justify-center gap-2 bg-[#fff3d1] px-4 py-2 font-semibold">
          <WifiOff size={16} aria-hidden />
          Live updates are paused. Reconnecting…
        </p>
      )}
    </div>
  );
}

export function Layout() {
  return (
    <>
      <LiveStatus />
      <div className="border-b border-line">
        <nav aria-label="Main" className="mx-auto max-w-6xl px-4 py-4 sm:px-8">
          <Link to="/" className="inline-flex items-center gap-2.5 text-lg font-bold">
            <img src="/favicon.svg" alt="" width={24} height={24} />
            Pipeline Runner
          </Link>
        </nav>
      </div>
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-8">
        <Outlet />
      </main>
      <ScrollRestoration />
    </>
  );
}
