import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router';
import { historyQuery, pipelineQuery } from '../../api/queries';
import type { ExecutionSummary, Pipeline } from '../../api/types';
import { PipelineGraph } from '../../components/pipeline-graph';
import { StatusLabel } from '../../components/status';
import { PageHeader, QueryView, RunButton, TextLink } from '../../components/ui';
import { durationMs, formatDateTime, formatDuration, useNow } from '../../lib/time';

export function PipelinePage() {
  const { id = '' } = useParams();
  const query = useQuery(pipelineQuery(id));
  return <QueryView query={query}>{(pipeline) => <PipelineView pipeline={pipeline} />}</QueryView>;
}

function PipelineView({ pipeline }: { pipeline: Pipeline }) {
  const navigate = useNavigate();
  const history = useQuery(historyQuery(pipeline.id));
  return (
    <>
      <PageHeader
        title={pipeline.name}
        actions={
          <RunButton
            pipelineId={pipeline.id}
            pipelineName={pipeline.name}
            onStarted={(executionId) => void navigate(`/executions/${executionId}`)}
          />
        }
      >
        {pipeline.description && (
          <p className="mt-1 max-w-prose text-muted wrap-anywhere">{pipeline.description}</p>
        )}
      </PageHeader>

      <PipelineGraph tasks={pipeline.tasks} />
      <TaskSummary pipeline={pipeline} />

      <h2 className="mt-10 mb-3 text-xl font-bold">Executions</h2>
      <QueryView query={history}>
        {(executions) =>
          executions.length ? (
            <History executions={executions} />
          ) : (
            <p className="text-muted">This pipeline has never run.</p>
          )
        }
      </QueryView>
    </>
  );
}

function TaskSummary({ pipeline }: { pipeline: Pipeline }) {
  const nameOf = new Map(pipeline.tasks.map((task) => [task.key, task.name]));
  return (
    <details className="mt-4">
      <summary className="font-semibold">Task details</summary>
      <ul className="mt-2 space-y-1">
        {pipeline.tasks.map(({ key, name, config, dependsOn }) => (
          <li key={key} className="wrap-anywhere">
            <span className="font-semibold">{name}</span>{' '}
            <span className="text-muted">
              {config.outcome === 'fail' ? 'fails' : 'succeeds'} after{' '}
              {formatDuration(config.durationMs)}
              {dependsOn.length > 0 &&
                `, once ${dependsOn.map((parent) => nameOf.get(parent)).join(' and ')} ${dependsOn.length > 1 ? 'are' : 'is'} done`}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

function History({ executions }: { executions: ExecutionSummary[] }) {
  const now = useNow(executions.some((execution) => !execution.finishedAt));
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left">
        <thead className="border-b border-line text-sm text-muted">
          <tr>
            <th className="py-2 pr-6 font-semibold">Queued</th>
            <th className="py-2 pr-6 font-semibold">State</th>
            <th className="py-2 font-semibold">Duration</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {executions.map(({ id, status, createdAt, startedAt, finishedAt }) => {
            const duration = durationMs(startedAt, finishedAt, now);
            return (
              <tr key={id}>
                <td className="py-3 pr-6">
                  <TextLink to={`/executions/${id}`}>{formatDateTime(createdAt)}</TextLink>
                </td>
                <td className="py-3 pr-6">
                  <StatusLabel status={status} />
                </td>
                <td className="py-3">{duration === null ? '–' : formatDuration(duration)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
