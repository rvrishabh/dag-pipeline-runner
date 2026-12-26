export const API_URL = '/api/v1';

const TIMEOUT_MS = 10_000;

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export async function request<T>(path: string, options?: { body?: unknown; method?: 'POST' }) {
  let response: Response;
  try {
    response = await fetch(API_URL + path, {
      method: options?.method ?? 'GET',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      ...(options?.body === undefined
        ? {}
        : {
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(options.body),
          }),
    });
  } catch {
    throw new ApiError("Can't reach the server. Check that it is running.", 0, 'NETWORK');
  }
  // A proxy in front of a stopped API answers with HTML, not JSON.
  const body = (await response.json().catch(() => null)) as unknown;
  if (response.ok && body !== null) return body as T;

  const error = (body as { error?: { code: string; message: string; details?: unknown } } | null)
    ?.error;
  throw new ApiError(
    error?.message ?? "The server isn't responding. Try again in a moment.",
    response.status,
    error?.code ?? 'UNKNOWN',
    error?.details,
  );
}
