import { EventEmitter, once } from 'node:events';
import type { Page } from '@playwright/test';
import { isE2eCoverageAsset } from './coverage.ts';

type CoverageEntry = Awaited<ReturnType<Page['coverage']['stopJSCoverage']>>[number];
type WorkerScript = Omit<CoverageEntry, 'source'>;

interface WorkerReply<Result> {
  readonly id?: number;
  readonly result: Result;
  readonly error?: { readonly message: string };
}

export async function startWorkerCoverage(page: Page): Promise<{
  take(): Promise<CoverageEntry[]>;
  close(): Promise<void>;
}> {
  const client = await page.context().newCDPSession(page);
  const replies = new EventEmitter();
  const workers = new Map<string, Promise<void>>();
  const setupErrors: unknown[] = [];
  const commandTimeout = 5_000;
  let nextCommandId = 0;

  // Playwright exposes the page's CDP session. Route messages through it to
  // the child session so profiling runs in the worker's V8 isolate.
  async function send<Result = void>(
    sessionId: string,
    method: string,
    params?: Record<string, unknown>,
  ): Promise<Result> {
    const id = ++nextCommandId;
    const abort = new AbortController();
    try {
      const [args] = await Promise.all([
        once(replies, String(id), {
          signal: AbortSignal.any([abort.signal, AbortSignal.timeout(commandTimeout)]),
        }),
        client.send(
          'Target.sendMessageToTarget',
          { sessionId, message: JSON.stringify({ id, method, params }) },
          { timeout: commandTimeout },
        ),
      ]);
      const [reply] = args as [WorkerReply<Result>];
      if (reply.error) {
        throw new Error(`${method}: ${reply.error.message}`);
      }
      return reply.result;
    } finally {
      abort.abort();
    }
  }

  client.on('Target.receivedMessageFromTarget', ({ message }) => {
    const reply = JSON.parse(message) as WorkerReply<unknown>;
    if (reply.id !== undefined) {
      replies.emit(String(reply.id), reply);
    }
  });
  client.on('Target.attachedToTarget', ({ sessionId }) => {
    const setup = (async () => {
      try {
        await send(sessionId, 'Debugger.enable');
        await send(sessionId, 'Profiler.enable');
        await send(sessionId, 'Profiler.startPreciseCoverage', { callCount: true, detailed: true });
      } finally {
        await send(sessionId, 'Runtime.runIfWaitingForDebugger');
      }
    })();
    workers.set(
      sessionId,
      setup.catch((error: unknown) => {
        setupErrors.push(error);
      }),
    );
  });
  client.on('Target.detachedFromTarget', ({ sessionId }) => workers.delete(sessionId));

  await client.send('Target.setAutoAttach', {
    autoAttach: true,
    waitForDebuggerOnStart: true,
    flatten: false,
    filter: [{ type: 'worker' }],
  });

  return {
    async take() {
      const entries: CoverageEntry[] = [];
      for (const [sessionId, setup] of workers) {
        await setup;
        if (!workers.has(sessionId) || setupErrors.length > 0) {
          continue;
        }
        const { result } = await send<{ result: WorkerScript[] }>(
          sessionId,
          'Profiler.takePreciseCoverage',
        );
        for (const { scriptId, url, functions } of result) {
          if (isE2eCoverageAsset(url)) {
            const { scriptSource } = await send<{ scriptSource: string }>(
              sessionId,
              'Debugger.getScriptSource',
              { scriptId },
            );
            entries.push({ scriptId, url, functions, source: scriptSource });
          }
        }
      }
      if (setupErrors.length > 0) {
        throw new AggregateError(setupErrors, 'Unable to start worker coverage');
      }
      return entries;
    },
    close: () => client.detach(),
  };
}
