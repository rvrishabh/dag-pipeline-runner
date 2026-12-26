import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { eventsQuery, executionQuery } from '../../api/queries';
import type { Execution, TaskRun } from '../../api/types';
import { PipelineGraph } from '../../components/pipeline-graph';
import { StatusLabel } from '../../components/status';
import { Button, PageHeader, QueryView, RunButton, TextLink } from '../../components/ui';
import { durationMs, formatDateTime, formatDuration, useNow } from '../../lib/time';
import { TaskTable } from './task-table';
import { Timeline } from './timeline';

export function ExecutionPage() {
  const { id = '' } = useParams();
  const query = useQuery(executionQuery(id));
  return (
    <QueryView query={query}>{(execution) => <ExecutionView execution={execution} />}</QueryView>
  );
}

function ExecutionView({ execution }: { execution: Execution }) {
  const navigate = useNavigate();
  const events = useQuery(eventsQuery(execution.id));
  const now = useNow(!execution.finishedAt);
  const [params, setParams] = useSearchParams();
  const selected = execution.tasks.find((task) => task.key === params.get('task')) ?? null;

  const select = (key: string | null) =>
    setParams(key && key !== selected?.key ? { task: key } : {}, {
      replace: true,
      preventScrollReset: true,
    });

  const { pipelineId, pipelineName, status, createdAt, startedAt, finishedAt, tasks } = execution;
  const duration = durationMs(startedAt, finishedAt, now);
  return (
    <>
      <PageHeader
        title={pipelineName}
        actions={
          <RunButton
            pipelineId={pipelineId}
            pipelineName={pipelineName}
            label="Run again"
            variant="secondary"
            onStarted={(id) => void navigate(`/executions/${id}`)}
          />
        }
      >
        <div className="mt-2 flex flex-wrap items-baseline gap-x-5 gap-y-1">
          <span role="status" className="text-lg">
            <StatusLabel status={status} />
          </span>
          {duration !== null && <span>{formatDuration(duration)}</span>}
          <span className="text-muted">Queued {formatDateTime(createdAt)}</span>
          <TextLink to={`/pipelines/${pipelineId}`}>All executions</TextLink>
        </div>
      </PageHeader>

      <PipelineGraph tasks={tasks} selectedKey={selected?.key} onSelect={select} />

      <h2 className="mt-10 mb-3 text-xl font-bold">Tasks</h2>
      <TaskTable execution={execution} now={now} selectedKey={selected?.key} onSelect={select} />

      {selected && (
        <TaskDetail task={selected} tasks={tasks} now={now} onClose={() => select(null)} />
      )}

      <h2 className="mt-10 mb-3 text-xl font-bold">
        {selected ? `Timeline of ${selected.name}` : 'Timeline'}
      </h2>
      <QueryView query={events}>
        {(list) => (
          <Timeline
            events={selected ? list.filter((event) => event.taskKey === selected.key) : list}
          />
        )}
      </QueryView>
    </>
  );
}

function TaskDetail({
  task,
  tasks,
  now,
  onClose,
}: {
  task: TaskRun;
  tasks: TaskRun[];
  now: number;
  onClose: () => void;
}) {
  const nameOf = new Map(tasks.map(({ key, name }) => [key, name]));
  const duration = durationMs(task.startedAt, task.finishedAt, now);
  const facts = [
    ['Attempt', task.attempt || 'Not started'],
    ['Started', task.startedAt ? formatDateTime(task.startedAt) : '–'],
    ['Duration', duration === null ? '–' : formatDuration(duration)],
    ['Starts after', task.dependsOn.map((key) => nameOf.get(key)).join(', ') || 'Nothing'],
    ...(task.blockedByKey ? [['Skipped because', `${nameOf.get(task.blockedByKey)} failed`]] : []),
  ];
  return (
    <section aria-label={task.name} className="mt-6 rounded bg-mist p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="flex flex-wrap items-center gap-3 text-lg font-bold wrap-anywhere">
          {task.name}
          <StatusLabel status={task.status} />
        </h3>
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      </div>
      <dl className="mt-3 flex flex-wrap gap-x-10 gap-y-3">
        {facts.map(([term, value]) => (
          <div key={term}>
            <dt className="text-sm text-muted">{term}</dt>
            <dd className="font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      {task.errorMessage && (
        <p className="mt-4 max-h-60 overflow-auto border-l-4 border-failed bg-white p-3 whitespace-pre-wrap text-failed wrap-anywhere">
          {task.errorMessage}
        </p>
      )}
    </section>
  );
}
