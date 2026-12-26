import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { request } from './client';
import type {
  Execution,
  ExecutionEvent,
  ExecutionSummary,
  NewPipeline,
  Pipeline,
  PipelineListItem,
} from './types';

export const pipelinesQuery = queryOptions({
  queryKey: ['pipelines'],
  queryFn: () => request<PipelineListItem[]>('/pipelines'),
});

export const pipelineQuery = (id: string) =>
  queryOptions({
    queryKey: ['pipeline', id],
    queryFn: () => request<Pipeline>(`/pipelines/${id}`),
  });

export const historyQuery = (pipelineId: string) =>
  queryOptions({
    queryKey: ['history', pipelineId],
    queryFn: () => request<ExecutionSummary[]>(`/pipelines/${pipelineId}/executions`),
  });

export const executionQuery = (id: string) =>
  queryOptions({
    queryKey: ['execution', id],
    queryFn: () => request<Execution>(`/executions/${id}`),
  });

export const eventsQuery = (executionId: string) =>
  queryOptions({
    queryKey: ['events', executionId],
    queryFn: () => request<ExecutionEvent[]>(`/executions/${executionId}/events`),
  });

export function useCreatePipeline() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: NewPipeline) => request<Pipeline>('/pipelines', { method: 'POST', body }),
    onSuccess: (pipeline) => {
      client.setQueryData(pipelineQuery(pipeline.id).queryKey, pipeline);
      void client.invalidateQueries({ queryKey: pipelinesQuery.queryKey });
    },
  });
}

export function useRunPipeline(pipelineId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () =>
      request<{ id: string }>(`/pipelines/${pipelineId}/executions`, { method: 'POST' }),
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: pipelinesQuery.queryKey }),
        client.invalidateQueries({ queryKey: historyQuery(pipelineId).queryKey }),
      ]),
  });
}
