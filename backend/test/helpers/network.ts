import { connect, createServer, type AddressInfo, type Socket } from 'node:net';

/**
 * A network link to the database that can go silent: connections stay open, but
 * nothing gets through any more. Closing a connection would be noticed at once;
 * silence is the harder case.
 */
export async function createLink(databaseUrl: string) {
  const target = new URL(databaseUrl);
  const sockets = new Set<Socket>();
  let isSilent = false;

  const forward = (from: Socket, to: Socket) => {
    sockets.add(from);
    from.on('data', (data) => !isSilent && to.write(data));
    from.on('error', () => undefined);
    from.on('close', () => !isSilent && to.destroy());
  };
  const server = createServer((client) => {
    const database = connect(Number(target.port), target.hostname);
    forward(client, database);
    forward(database, client);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  const url = new URL(databaseUrl);
  url.hostname = '127.0.0.1';
  url.port = String((server.address() as AddressInfo).port);
  return {
    url: url.toString(),
    goSilent: () => (isSilent = true),
    recover: () => (isSilent = false),
    close() {
      sockets.forEach((socket) => socket.destroy());
      return new Promise((resolve) => server.close(resolve));
    },
  };
}
