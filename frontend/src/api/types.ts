export type ExecutionStatus = 'queued' | 'running' | 'succeeded' | 'failed';
export type TaskStatus = 'pending' | 'ready' | 'running' | 'succeeded' | 'failed' | 'skipped';

export interface TaskConfig {
  durationMs: number;
  outcome: 'succeed' | 'fail';
  errorMessage?: string;
}

export interface TaskDefinition {
  key: string;
  name: string;
  config: TaskConfig;
  dependsOn: string[];
}

export interface NewPipeline {
  name: string;
  description?: string;
  tasks: TaskDefinition[];
}

export interface Pipeline {
  id: string;
  name: string;
  description: string | null;
  createdAt: string;
  tasks: TaskDefinition[];
}

export interface ExecutionSummary {
  id: string;
  pipelineId: string;
  status: ExecutionStatus;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface PipelineListItem {
  id: string;
  name: string;
  description: string | null;
  taskCount: number;
  createdAt: string;
  latestExecution: ExecutionSummary | null;
}

export interface TaskRun {
  id: string;
  key: string;
  name: string;
  status: TaskStatus;
  attempt: number;
  startedAt: string | null;
  finishedAt: string | null;
  errorMessage: string | null;
  blockedByKey: string | null;
  dependsOn: string[];
}

export interface Execution extends ExecutionSummary {
  pipelineName: string;
  tasks: TaskRun[];
}

export interface ExecutionEvent {
  id: string;
  type: string;
  taskKey: string | null;
  attempt: number | null;
  message: string;
  createdAt: string;
}
