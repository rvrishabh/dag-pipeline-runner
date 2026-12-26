import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { ApiError } from './api/client';
import { Layout } from './components/layout';
import { Button, PageHeader, TextLink } from './components/ui';
import { PipelinesPage } from './features/pipelines/pipelines-page';
import './styles.css';

const client = new QueryClient({
  defaultOptions: {
    queries: {
      // Asking again won't help when the request itself is wrong.
      retry: (count, error) =>
        count < 2 && !(error instanceof ApiError && error.status >= 400 && error.status < 500),
      // Requests go to this machine, so the browser being offline doesn't matter.
      networkMode: 'always',
    },
    mutations: { networkMode: 'always' },
  },
});

function NotFoundPage() {
  return (
    <>
      <PageHeader title="Page not found" />
      <TextLink to="/">See all pipelines</TextLink>
    </>
  );
}

/** Shown when a page's code can't be downloaded, or the page breaks. */
function PageFailed() {
  return (
    <>
      <PageHeader title="This page didn’t load" />
      <p className="mb-6">Check that the server is running, then try again.</p>
      <Button onClick={() => window.location.reload()}>Try again</Button>
    </>
  );
}

// The graph library is large, so pages that draw a graph load when first opened.
const router = createBrowserRouter([
  {
    element: <Layout />,
    // Shown while the first page's code loads.
    HydrateFallback: () => null,
    children: [
      {
        errorElement: <PageFailed />,
        children: [
          { index: true, element: <PipelinesPage /> },
          {
            path: 'pipelines/new',
            lazy: async () => ({
              Component: (await import('./features/pipelines/new-pipeline-page')).NewPipelinePage,
            }),
          },
          {
            path: 'pipelines/:id',
            lazy: async () => ({
              Component: (await import('./features/pipelines/pipeline-page')).PipelinePage,
            }),
          },
          {
            path: 'executions/:id',
            lazy: async () => ({
              Component: (await import('./features/executions/execution-page')).ExecutionPage,
            }),
          },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
]);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
