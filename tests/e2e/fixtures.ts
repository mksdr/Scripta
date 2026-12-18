import {
  expect,
  test as base,
  type BrowserContext,
  type BrowserContextOptions,
  type Page,
} from '@playwright/test';
import { addE2eCoverage, isE2eCoverageEnabled } from './coverage.ts';

interface E2eFixtures {
  readonly coverage: void;
  readonly createContext: (options?: BrowserContextOptions) => Promise<BrowserContext>;
}

async function startPageCoverage(page: Page): Promise<void> {
  await page.coverage.startJSCoverage({ resetOnNavigation: false });
}

async function stopAndRecordPageCoverage(page: Page): Promise<void> {
  if (page.isClosed()) {
    return;
  }
  const entries = await page.coverage.stopJSCoverage();
  await addE2eCoverage(entries);
}

function isSameDocumentHashNavigation(currentUrl: string, targetUrl: string): boolean {
  try {
    const current = new URL(currentUrl);
    const target = new URL(targetUrl, current);
    return (
      target.origin === current.origin &&
      target.pathname === current.pathname &&
      target.search === current.search &&
      target.hash !== ''
    );
  } catch {
    return false;
  }
}

/**
 * Starts V8 JS coverage on `page` and flushes it before every full-document
 * navigation (`goto` / `reload`). In Chromium, navigating to a new document can
 * discard V8 coverage for scripts loaded in the previous document even with
 * `resetOnNavigation: false`, whereas stopping and restarting coverage before a
 * same-document hash navigation would lose already-parsed script metadata.
 */
async function instrumentPage(page: Page): Promise<void> {
  let active = false;

  const flushAndRestart = async (): Promise<void> => {
    if (!active || page.isClosed() || page.url() === 'about:blank') {
      return;
    }
    active = false;
    await stopAndRecordPageCoverage(page);
    await startPageCoverage(page);
    active = true;
  };

  await startPageCoverage(page);
  active = true;

  const originalGoto = page.goto.bind(page);
  page.goto = (async (...args: Parameters<Page['goto']>) => {
    if (!isSameDocumentHashNavigation(page.url(), args[0])) {
      await flushAndRestart();
    }
    return originalGoto(...args);
  }) as Page['goto'];

  const originalReload = page.reload.bind(page);
  page.reload = (async (...args: Parameters<Page['reload']>) => {
    await flushAndRestart();
    return originalReload(...args);
  }) as Page['reload'];
}

export const test = base.extend<E2eFixtures>({
  coverage: [
    async ({ page, browserName }, use) => {
      if (!isE2eCoverageEnabled() || browserName !== 'chromium') {
        await use();
        return;
      }

      await instrumentPage(page);
      try {
        await use();
      } finally {
        await stopAndRecordPageCoverage(page);
      }
    },
    { auto: true },
  ],

  createContext: async ({ browser, browserName }, use) => {
    const collect = isE2eCoverageEnabled() && browserName === 'chromium';
    const openContexts = new Set<BrowserContext>();
    const trackedPagesByContext = new Map<BrowserContext, Set<Page>>();

    const flushPage = async (context: BrowserContext, page: Page): Promise<void> => {
      const tracked = trackedPagesByContext.get(context);
      if (!tracked || !tracked.delete(page)) {
        return;
      }
      await stopAndRecordPageCoverage(page);
    };

    const flushContext = async (context: BrowserContext): Promise<void> => {
      const tracked = trackedPagesByContext.get(context);
      if (!tracked || tracked.size === 0) {
        return;
      }
      const pages = [...tracked];
      tracked.clear();
      for (const page of pages) {
        await stopAndRecordPageCoverage(page);
      }
    };

    const createContext = async (options?: BrowserContextOptions): Promise<BrowserContext> => {
      const context = await browser.newContext(options);
      openContexts.add(context);
      context.once('close', () => {
        openContexts.delete(context);
        trackedPagesByContext.delete(context);
      });

      if (collect) {
        const trackedPages = new Set<Page>();
        trackedPagesByContext.set(context, trackedPages);

        const originalNewPage = context.newPage.bind(context);
        context.newPage = (async () => {
          const page = await originalNewPage();
          await instrumentPage(page);
          trackedPages.add(page);

          const originalPageClose = page.close.bind(page);
          page.close = (async (closeOptions?: Parameters<Page['close']>[0]) => {
            await flushPage(context, page);
            return originalPageClose(closeOptions);
          }) as Page['close'];

          return page;
        }) as BrowserContext['newPage'];

        const originalContextClose = context.close.bind(context);
        context.close = (async (closeOptions?: Parameters<BrowserContext['close']>[0]) => {
          await flushContext(context);
          openContexts.delete(context);
          trackedPagesByContext.delete(context);
          return originalContextClose(closeOptions);
        }) as BrowserContext['close'];
      }

      return context;
    };

    try {
      await use(createContext);
    } finally {
      for (const context of [...openContexts]) {
        await flushContext(context);
        openContexts.delete(context);
        trackedPagesByContext.delete(context);
        await context.close();
      }
    }
  },
});

export { expect };
