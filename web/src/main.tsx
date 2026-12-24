import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from 'react-router/dom';
import { Toaster } from 'sonner';
import { ApiError, onSignedOut } from './lib/api';
import { AppErrorBoundary } from './components/ErrorScreen';
import { initTheme, useTheme } from './lib/theme';
import { router } from './App';
import { queryKeys } from './lib/queryKeys';
import './index.css';

initTheme();

function Toasts() {
  const choice = useTheme();
  return (
    <Toaster
      position="bottom-center"
      offset={{ bottom: 'var(--wc-toast-bottom, 88px)' }}
      mobileOffset={{ bottom: 'var(--wc-toast-bottom-mobile, 16px)' }}
      closeButton
      // Sonner's own sizes are 13px and 12px.
      toastOptions={{ classNames: { toast: 'text-secondary!', actionButton: 'text-secondary!' } }}
      theme={choice === 'auto' ? 'system' : choice}
    />
  );
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: true,
      // Don't retry answers the server meant (401, 404, 410...); do retry network blips.
      retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
    },
  },
});

// A request refused because this device is no longer signed in (expired, signed out elsewhere):
// ask who is signed in again, so every page switches to the signed-out view.
onSignedOut(() => queryClient.invalidateQueries({ queryKey: queryKeys.me }));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
        <Toasts />
      </QueryClientProvider>
    </AppErrorBoundary>
  </StrictMode>,
);
