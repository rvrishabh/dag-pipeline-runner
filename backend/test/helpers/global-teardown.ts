export default async function globalTeardown() {
  const server = (globalThis as Record<string, unknown>).__POSTGRES__ as
    { stop(): Promise<void> } | undefined;
  await server?.stop();
}
