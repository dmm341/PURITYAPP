import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth } from './features/auth/AuthContext';
import { LoginPage } from './features/auth/LoginPage';
import { HomePage } from './features/home/HomePage';
import { ReadPage } from './features/read/ReadPage';
import { MemorizePage } from './features/memorize/MemorizePage';
import { WatchPage } from './features/watch/WatchPage';
import { PrayPage } from './features/pray/PrayPage';
import { PlayPage } from './features/play/PlayPage';
import { SettingsPage } from './features/settings/SettingsPage';
import { ResetPage } from './features/reset/ResetPage';
import { ToastProvider } from './components/Toast';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5,
      retry: 1,
    },
  },
});

function AppRoutes() {
  const { session, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-stone-50 dark:bg-stone-950 text-sm text-stone-500">
        Loading...
      </div>
    );
  }

  if (!session) {
    return (
      <Routes>
        <Route path="*" element={<LoginPage />} />
      </Routes>
    );
  }

  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/read" element={<ReadPage />} />
      <Route path="/memorize" element={<MemorizePage />} />
      <Route path="/watch" element={<WatchPage />} />
      <Route path="/pray" element={<PrayPage />} />
      <Route path="/play" element={<PlayPage />} />
      <Route path="/reset" element={<ResetPage />} />
      <Route path="/settings" element={<SettingsPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter>
            <AppRoutes />
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
}
