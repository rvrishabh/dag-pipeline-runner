import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { Link } from 'react-router';
import { pipelinesQuery } from '../../api/queries';
import type { PipelineListItem } from '../../api/types';
import { StatusLabel } from '../../components/status';
import { ButtonLink, PageHeader, QueryView, RunButton, TextLink } from '../../components/ui';
import { formatAgo, useNow } from '../../lib/time';

export function PipelinesPage() {
  const query = useQuery(pipelinesQuery);
  return (
    <>
      <PageHeader
        title="Pipelines"
        actions={
          <ButtonLink to="/pipelines/new">
            <Plus size={16} aria-hidden />
            New pipeline
          </ButtonLink>
        }
      />
      <QueryView query={query}>
        {(pipelines) =>
          pipelines.length ? (
            <PipelineList pipelines={pipelines} />
          ) : (
            <p className="py-12 text-lg text-muted">
              No pipelines yet. Create one to describe your tasks and the order they run in.
            </p>
          )
        }
      </QueryView>
    </>
  );
}

function PipelineList({ pipelines }: { pipelines: PipelineListItem[] }) {
  const now = useNow();
  return (
    <ul className="divide-y divide-line border-y border-line">
      {pipelines.map(({ id, name, description, taskCount, latestExecution }) => (
        <li
          key={id}
          className="grid grid-cols-[1fr_auto] items-center gap-x-6 gap-y-2 py-4 sm:grid-cols-[1fr_11rem_auto]"
        >
          <div className="min-w-0">
            <TextLink to={`/pipelines/${id}`}>
              <span className="text-lg wrap-anywhere">{name}</span>
            </TextLink>
            <p className="text-muted wrap-anywhere">
              {taskCount} {taskCount === 1 ? 'task' : 'tasks'}
              {description && `. ${description}`}
            </p>
          </div>
          <div className="row-start-2 sm:row-start-auto">
            {latestExecution ? (
              <Link
                to={`/executions/${latestExecution.id}`}
                aria-label={`Latest execution of ${name}`}
                className="group inline-flex flex-wrap items-baseline gap-x-2 sm:flex-col"
              >
                <span className="group-hover:underline">
                  <StatusLabel status={latestExecution.status} />
                </span>
                <span className="text-sm text-muted">
                  {formatAgo(latestExecution.finishedAt ?? latestExecution.createdAt, now)}
                </span>
              </Link>
            ) : (
              <span className="text-muted">Never run</span>
            )}
          </div>
          <RunButton pipelineId={id} pipelineName={name} variant="secondary" />
        </li>
      ))}
    </ul>
  );
}
