import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// db/init.ts is a script: it calls initDb() at module top level on import.
// We mock pg / fs / dotenv and spy on process.exit, then dynamic-import it.

const mocks = vi.hoisted(() => ({
  Pool: vi.fn(),
  connect: vi.fn(),
  query: vi.fn(),
  release: vi.fn(),
  poolEnd: vi.fn(),
  readFile: vi.fn(),
  config: vi.fn(),
}));

vi.mock('pg', () => ({
  default: { Pool: mocks.Pool },
}));

vi.mock('fs/promises', () => ({
  readFile: mocks.readFile,
}));

vi.mock('dotenv', () => ({
  config: mocks.config,
}));

const SCHEMA_SQL = 'CREATE TABLE IF NOT EXISTS test_table (id SERIAL PRIMARY KEY);';

async function importInitScript(): Promise<void> {
  await import('../../db/init.js');
  // initDb() is invoked without await at module top level — flush microtasks
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
}

describe('db/init', () => {
  let exitSpy: ReturnType<typeof vi.spyOn>;
  let logSpy: ReturnType<typeof vi.spyOn>;
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.resetModules();

    mocks.Pool.mockReset();
    mocks.connect.mockReset();
    mocks.query.mockReset();
    mocks.release.mockReset();
    mocks.poolEnd.mockReset();
    mocks.readFile.mockReset();

    mocks.Pool.mockImplementation(function () {
      return { connect: mocks.connect, end: mocks.poolEnd };
    });
    mocks.connect.mockResolvedValue({
      query: mocks.query,
      release: mocks.release,
    });
    mocks.readFile.mockResolvedValue(SCHEMA_SQL);

    exitSpy = vi
      .spyOn(process, 'exit')
      .mockImplementation((() => undefined) as never);
    logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    exitSpy.mockRestore();
    logSpy.mockRestore();
    errorSpy.mockRestore();
    vi.unstubAllEnvs();
  });

  it('creates a pg Pool with the DATABASE_URL connection string', async () => {
    process.env.DATABASE_URL = 'postgresql://u:***@localhost:5432/db';
    await importInitScript();

    expect(mocks.Pool).toHaveBeenCalledTimes(1);
    expect(mocks.Pool).toHaveBeenCalledWith(
      expect.objectContaining({
        connectionString: 'postgresql://u:***@localhost:5432/db',
      })
    );
  });

  it('enables SSL only in production', async () => {
    process.env.NODE_ENV = 'production';
    process.env.DATABASE_URL = 'postgresql://u:***@localhost:5432/db';
    await importInitScript();

    expect(mocks.Pool).toHaveBeenCalledWith(
      expect.objectContaining({
        ssl: { rejectUnauthorized: false },
      })
    );

    vi.resetModules();
    process.env.NODE_ENV = 'test';
    await importInitScript();

    expect(mocks.Pool).toHaveBeenCalledWith(
      expect.objectContaining({ ssl: false })
    );
  });

  it('reads schema.sql and applies it to the database', async () => {
    await importInitScript();

    expect(mocks.readFile).toHaveBeenCalledTimes(1);
    expect(mocks.readFile.mock.calls[0][0]).toMatch(/schema\.sql$/);
    expect(mocks.connect).toHaveBeenCalledTimes(1);
    expect(mocks.query).toHaveBeenCalledTimes(1);
    expect(mocks.query).toHaveBeenCalledWith(SCHEMA_SQL);
  });

  it('releases the client, ends the pool, and logs success', async () => {
    await importInitScript();

    expect(mocks.release).toHaveBeenCalledTimes(1);
    expect(mocks.poolEnd).toHaveBeenCalledTimes(1);
    expect(console.log).toHaveBeenCalledWith('Connected to database');
    expect(console.log).toHaveBeenCalledWith('Database initialized successfully');
    expect(exitSpy).not.toHaveBeenCalled();
  });

  it('logs the error and exits with code 1 when the query fails', async () => {
    const dbError = new Error('syntax error');
    mocks.query.mockRejectedValue(dbError);

    await importInitScript();

    expect(console.error).toHaveBeenCalledWith(
      'Error initializing database:',
      dbError
    );
    expect(exitSpy).toHaveBeenCalledTimes(1);
    expect(exitSpy).toHaveBeenCalledWith(1);
    // finally block still cleans up the pool
    expect(mocks.poolEnd).toHaveBeenCalledTimes(1);
  });

  it('logs the error and exits with code 1 when the connection fails', async () => {
    const connError = new Error('connection refused');
    mocks.connect.mockRejectedValue(connError);

    await importInitScript();

    expect(console.error).toHaveBeenCalledWith(
      'Error initializing database:',
      connError
    );
    expect(exitSpy).toHaveBeenCalledWith(1);
    expect(mocks.poolEnd).toHaveBeenCalledTimes(1);
  });

  it('exits with code 1 when schema.sql cannot be read', async () => {
    const fsError = new Error('ENOENT: no such file');
    mocks.readFile.mockRejectedValue(fsError);

    await importInitScript();

    expect(console.error).toHaveBeenCalledWith(
      'Error initializing database:',
      fsError
    );
    expect(exitSpy).toHaveBeenCalledWith(1);
  });
});
