import type { UseQueryResult } from '@tanstack/react-query';
import { Play } from 'lucide-react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router';
import { ApiError } from '../api/client';
import { useRunPipeline } from '../api/queries';

const BASE =
  'inline-flex min-h-10 items-center justify-center gap-2 rounded px-4 font-semibold whitespace-nowrap disabled:opacity-60';
const VARIANTS = {
  primary: `${BASE} bg-pine text-white hover:bg-pine-dark`,
  secondary: `${BASE} border border-[#8fa39c] bg-white hover:bg-mist`,
};

type Variant = { variant?: keyof typeof VARIANTS };

export function Button({
  variant = 'primary',
  type = 'button',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & Variant) {
  return <button type={type} className={VARIANTS[variant]} {...props} />;
}

export function ButtonLink({ variant = 'primary', ...props }: LinkProps & Variant) {
  return <Link className={VARIANTS[variant]} {...props} />;
}

export function TextLink(props: LinkProps) {
  return (
    <Link
      className="font-semibold underline decoration-line underline-offset-4 hover:decoration-ink"
      {...props}
    />
  );
}

export function PageHeader({
  title,
  children,
  actions,
}: {
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="mb-8 flex flex-wrap items-start justify-between gap-4">
      <title>{`${title} – Pipeline Runner`}</title>
      <div className="min-w-0 flex-1 basis-72">
        <h1 className="text-3xl font-bold tracking-tight wrap-anywhere">{title}</h1>
        {children}
      </div>
      {actions}
    </header>
  );
}

export function ErrorMessage({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="font-semibold text-failed">
      {children}
    </p>
  );
}

/** Starts an execution. Disabled while the request runs, to prevent doubles. */
export function RunButton({
  pipelineId,
  pipelineName,
  label = 'Run',
  variant,
  onStarted,
}: {
  pipelineId: string;
  pipelineName: string;
  label?: string;
  onStarted?: (executionId: string) => void;
} & Variant) {
  const run = useRunPipeline(pipelineId);
  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        variant={variant}
        disabled={run.isPending}
        aria-label={`${label} ${pipelineName}`}
        onClick={() => run.mutate(undefined, { onSuccess: ({ id }) => onStarted?.(id) })}
      >
        <Play size={16} aria-hidden />
        {label}
      </Button>
      {run.error && <ErrorMessage>{run.error.message}</ErrorMessage>}
    </div>
  );
}

/** Loading and error states for a page or section. Keeps old data on a failed refetch. */
export function QueryView<T>({
  query,
  children,
}: {
  query: UseQueryResult<T>;
  children: (data: T) => ReactNode;
}) {
  if (query.data !== undefined) return children(query.data);
  if (query.isPending) {
    return (
      <p role="status" className="py-12 text-muted">
        Loading…
      </p>
    );
  }
  const isMissing = query.error instanceof ApiError && query.error.status === 404;
  return (
    <div className="space-y-4 py-12">
      <ErrorMessage>{query.error?.message}</ErrorMessage>
      {isMissing ? (
        <TextLink to="/">See all pipelines</TextLink>
      ) : (
        <Button variant="secondary" onClick={() => void query.refetch()}>
          Try again
        </Button>
      )}
    </div>
  );
}
