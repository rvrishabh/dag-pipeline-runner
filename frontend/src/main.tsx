import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { ApiError } from './api/client';
import { Layout } from './components/layout';
import { PageHeader, TextLink } from './components/ui';
import { ExecutionPage } from './features/executions/execution-page';
import { NewPipelinePage } from './features/pipelines/new-pipeline-page';
import { PipelinePage } from './features/pipelines/pipeline-page';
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

const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { index: true, element: <PipelinesPage /> },
      { path: 'pipelines/new', element: <NewPipelinePage /> },
      { path: 'pipelines/:id', element: <PipelinePage /> },
      { path: 'executions/:id', element: <ExecutionPage /> },
      { path: '*', element: <NotFoundPage /> },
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
