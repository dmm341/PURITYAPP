import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  ArrowLeft,
  BookOpen,
  Brain,
  Gamepad2,
  HeartHandshake,
  Home,
  PlayCircle,
  Settings,
  WifiOff,
} from 'lucide-react';

interface LayoutProps {
  title?: string;
  showBack?: boolean;
  children: React.ReactNode;
}

const NAV_ITEMS = [
  { to: '/', label: 'Home', icon: Home },
  { to: '/read', label: 'Read', icon: BookOpen },
  { to: '/watch', label: 'Watch', icon: PlayCircle },
  { to: '/memorize', label: 'Memorize', icon: Brain },
  { to: '/pray', label: 'Pray', icon: HeartHandshake },
  { to: '/play', label: 'Play', icon: Gamepad2 },
];

export function Layout({ title, showBack = false, children }: LayoutProps) {
  const location = useLocation();
  const [online, setOnline] = useState(navigator.onLine);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  return (
    <div className="min-h-dvh flex flex-col bg-stone-50 text-stone-900 dark:bg-stone-950 dark:text-stone-100">
      {!online && (
        <div className="bg-amber-100 dark:bg-amber-950 text-amber-900 dark:text-amber-200 text-xs font-medium px-4 py-2 flex items-center justify-center gap-2 border-b border-amber-200 dark:border-amber-800">
          <WifiOff className="w-3.5 h-3.5" />
          <span>You are offline. Cached chapters and verses remain available.</span>
        </div>
      )}

      <header className="sticky top-0 z-30 bg-stone-50/90 dark:bg-stone-950/90 backdrop-blur border-b border-stone-200/80 dark:border-stone-800/80">
        <div className="max-w-lg mx-auto px-4 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            {showBack && (
              <Link
                to="/"
                className="min-w-[44px] min-h-[44px] -ml-2 flex items-center justify-center rounded-xl hover:bg-stone-200/60 dark:hover:bg-stone-800/60 focus-visible:outline-2 focus-visible:outline-amber-600"
                aria-label="Back to Home"
              >
                <ArrowLeft className="w-5 h-5" />
              </Link>
            )}
            <h1 className="text-lg font-semibold tracking-tight truncate">
              {title || "I'm free"}
            </h1>
          </div>

          <Link
            to="/settings"
            className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center rounded-xl text-stone-600 dark:text-stone-400 hover:bg-stone-200/60 dark:hover:bg-stone-800/60 focus-visible:outline-2 focus-visible:outline-amber-600"
            aria-label="Settings"
          >
            <Settings className="w-5 h-5" />
          </Link>
        </div>
      </header>

      <main className="flex-1 max-w-lg w-full mx-auto px-4 py-5 pb-24">
        {children}
      </main>

      <nav
        aria-label="Primary"
        className="fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-stone-900/95 backdrop-blur border-t border-stone-200 dark:border-stone-800"
      >
        <div className="max-w-lg mx-auto flex items-center justify-around px-1 py-1">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => {
            const active = location.pathname === to;
            return (
              <Link
                key={to}
                to={to}
                className={`flex flex-col items-center justify-center min-w-[48px] min-h-[48px] px-2 py-1 rounded-xl text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-amber-600 ${
                  active
                    ? 'text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/50'
                    : 'text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
                }`}
              >
                <Icon className="w-5 h-5 mb-0.5" />
                <span>{label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
