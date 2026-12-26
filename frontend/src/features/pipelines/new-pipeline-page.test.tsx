import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NewPipelinePage } from './new-pipeline-page';

// React Flow needs real layout measurements, which jsdom doesn't have.
vi.mock('../../components/pipeline-graph', () => ({ PipelineGraph: () => null }));

const respond = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
beforeEach(() => {
  vi.stubGlobal('fetch', respond);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/pipelines/new']}>
        <Routes>
          <Route path="/pipelines/new" element={<NewPipelinePage />} />
          <Route path="/pipelines/:id" element={<p>Saved</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
});
afterEach(() => {
  respond.mockReset();
  vi.unstubAllGlobals();
});

const submit = () => userEvent.click(screen.getByRole('button', { name: 'Create pipeline' }));

it('explains missing fields, focuses the first, and sends nothing', async () => {
  await submit();
  expect(screen.getByText('Give the pipeline a name')).toBeVisible();
  expect(screen.getByText('Give the task a name')).toBeVisible();
  await waitFor(() => expect(screen.getByLabelText('Pipeline name')).toHaveFocus());
  expect(respond).not.toHaveBeenCalled();
});

it('creates a pipeline, and does not offer dependencies that would loop', async () => {
  respond.mockResolvedValue(Response.json({ id: '1' }, { status: 201 }));
  await userEvent.type(screen.getByLabelText('Pipeline name'), 'Demo');
  await userEvent.type(screen.getByLabelText('Task name'), 'First');
  await userEvent.click(screen.getByRole('button', { name: 'Add task' }));
  await userEvent.type(screen.getAllByLabelText('Task name')[1]!, 'Second');

  const second = screen.getByRole('group', { name: 'Second' });
  await userEvent.click(within(second).getByRole('checkbox', { name: 'First' }));
  const first = screen.getByRole('group', { name: 'First' });
  expect(within(first).getByRole('checkbox', { name: /Second/ })).toBeDisabled();

  await submit();
  expect(await screen.findByText('Saved')).toBeVisible();
  const body = JSON.parse(respond.mock.calls[0]![1].body as string) as {
    tasks: { key: string; dependsOn: string[] }[];
  };
  expect(body.tasks.map(({ key, dependsOn }) => [key, dependsOn])).toEqual([
    ['first', []],
    ['second', ['first']],
  ]);
});

it('builds parallel tasks that split and join again', async () => {
  respond.mockResolvedValue(Response.json({ id: '1' }, { status: 201 }));
  await userEvent.type(screen.getByLabelText('Pipeline name'), 'Parallel');
  await userEvent.type(screen.getByLabelText('Task name'), 'Start');

  // Each new task gets the focus, so its name can be typed at once.
  const add = async (button: string, name: string) => {
    await userEvent.click(screen.getByRole('button', { name: button }));
    await waitFor(() => expect(document.activeElement).toHaveValue(''));
    await userEvent.keyboard(name);
  };
  await add('Add next task after Start', 'Left');
  await add('Add parallel task beside Left', 'Right');
  expect(
    screen.getByText('Starts when Start has finished, at the same time as Right.'),
  ).toBeVisible();
  await add('Add next task after Right', 'End');
  const end = screen.getByRole('group', { name: 'End' });
  await userEvent.click(within(end).getByRole('checkbox', { name: 'Left' }));
  expect(within(end).getByText('Starts when Left and Right have finished.')).toBeVisible();

  await submit();
  expect(await screen.findByText('Saved')).toBeVisible();
  const body = JSON.parse(respond.mock.calls[0]![1].body as string) as {
    tasks: { key: string; dependsOn: string[] }[];
  };
  expect(body.tasks.map(({ key, dependsOn }) => [key, [...dependsOn].sort()])).toEqual([
    ['start', []],
    ['left', ['start']],
    ['right', ['start']],
    ['end', ['left', 'right']],
  ]);
});

it('shows a server error next to its field and keeps the input', async () => {
  const error = { code: 'PIPELINE_NAME_TAKEN', message: 'A pipeline named "Demo" already exists' };
  respond.mockResolvedValue(Response.json({ error }, { status: 409 }));
  await userEvent.type(screen.getByLabelText('Pipeline name'), 'Demo');
  await userEvent.type(screen.getByLabelText('Task name'), 'First');
  await submit();
  expect(await screen.findByText(error.message)).toBeVisible();
  expect(screen.getByLabelText('Pipeline name')).toHaveValue('Demo');
});

it('says so when the server is unreachable', async () => {
  respond.mockRejectedValue(new TypeError('fetch failed'));
  await userEvent.type(screen.getByLabelText('Pipeline name'), 'Demo');
  await userEvent.type(screen.getByLabelText('Task name'), 'First');
  await submit();
  expect(await screen.findByRole('alert')).toHaveTextContent("Can't reach the server");
});
