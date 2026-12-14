import { useCallback, useEffect, useRef, useState } from 'react';
import { validateSlug } from '@scripta/protocol';
import { generateRandomSlug } from './services/client-crypto.ts';
import { useTheme } from './hooks/useTheme.ts';
import { Layout } from './components/Layout.tsx';
import { AboutPage } from './pages/AboutPage.tsx';
import { ErrorPage } from './pages/ErrorPage.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { NotePage } from './pages/NotePage.tsx';
import { PrivacyPage } from './pages/PrivacyPage.tsx';
import { ReportPage } from './pages/ReportPage.tsx';
import { SecurityPage } from './pages/SecurityPage.tsx';
import { TermsPage } from './pages/TermsPage.tsx';

function getCurrentLocationKey(): { pathname: string; search: string } {
  return {
    pathname: window.location.pathname,
    search: window.location.search,
  };
}

export function App() {
  const { preference, resolved, setPreference } = useTheme();
  const [loc, setLoc] = useState(getCurrentLocationKey);

  const dirty = useRef(false);
  const historyIndex = useRef<number>(window.history.state?.scriptaIndex ?? 0);
  const currentLocation = useRef(loc);
  const restoringHistory = useRef(false);

  const setDirty = useCallback((value: boolean) => {
    dirty.current = value;
  }, []);

  const confirmNavigation = useCallback(() => {
    return !dirty.current || window.confirm('Discard your unsaved changes?');
  }, []);

  const updateLocation = useCallback((next: ReturnType<typeof getCurrentLocationKey>) => {
    currentLocation.current = next;
    setLoc(next);
  }, []);

  useEffect(() => {
    window.history.replaceState(
      { ...window.history.state, scriptaIndex: historyIndex.current },
      '',
    );
    const onPopState = (event: PopStateEvent) => {
      if (restoringHistory.current) {
        restoringHistory.current = false;
        return;
      }

      const location = getCurrentLocationKey();
      const previous = currentLocation.current;
      const routeChanged =
        location.pathname !== previous.pathname || location.search !== previous.search;
      const nextIndex: number | undefined = event.state?.scriptaIndex;

      if (routeChanged && !confirmNavigation()) {
        if (nextIndex !== undefined && nextIndex !== historyIndex.current) {
          restoringHistory.current = true;
          window.history.go(historyIndex.current - nextIndex);
        } else {
          window.history.pushState(
            { scriptaIndex: historyIndex.current },
            '',
            previous.pathname + previous.search,
          );
        }
        return;
      }

      historyIndex.current = nextIndex ?? historyIndex.current + 1;
      if (nextIndex === undefined) {
        window.history.replaceState({ ...event.state, scriptaIndex: historyIndex.current }, '');
      }
      if (routeChanged) updateLocation(location);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [confirmNavigation, updateLocation]);

  const navigate = useCallback(
    (to: string) => {
      if (restoringHistory.current || !confirmNavigation()) return;
      window.history.pushState({ scriptaIndex: ++historyIndex.current }, '', to);
      updateLocation(getCurrentLocationKey());
      window.scrollTo({ top: 0 });
    },
    [confirmNavigation, updateLocation],
  );

  const handleCreateRandom = useCallback(() => {
    const randomSlug = generateRandomSlug();
    navigate(`/${randomSlug}`);
  }, [navigate]);

  const pathname = loc.pathname;
  let content: React.ReactNode;

  if (pathname === '/' || pathname === '') {
    content = <HomePage onCreateRandom={handleCreateRandom} onNavigate={navigate} />;
  } else if (pathname === '/about') {
    content = <AboutPage />;
  } else if (pathname === '/privacy') {
    content = <PrivacyPage />;
  } else if (pathname === '/security') {
    content = <SecurityPage />;
  } else if (pathname === '/terms') {
    content = <TermsPage />;
  } else if (pathname === '/report') {
    const slugParam = new URLSearchParams(loc.search).get('slug') ?? '';
    content = <ReportPage initialSlug={slugParam} />;
  } else {
    const rawSegment = pathname.slice(1);
    if (rawSegment.includes('/')) {
      content = (
        <ErrorPage
          title="Nested Paths Not Supported"
          message="Scripta uses flat single-segment URLs like /my-note (3–64 ASCII lowercase letters, digits, hyphens, or underscores)."
          onGoHome={() => navigate('/')}
        />
      );
    } else {
      const slugValidation = validateSlug(rawSegment);
      if (!slugValidation.ok) {
        content = (
          <ErrorPage
            title={
              slugValidation.code === 'RESERVED_SLUG' ? 'Reserved System Path' : 'Invalid Note URL'
            }
            message={slugValidation.message}
            onGoHome={() => navigate('/')}
          />
        );
      } else {
        content = (
          <NotePage
            key={slugValidation.slug}
            slug={slugValidation.slug}
            theme={resolved}
            onNavigate={navigate}
            onDirtyChange={setDirty}
          />
        );
      }
    }
  }

  return (
    <Layout
      currentPath={pathname}
      navigate={navigate}
      onCreateRandom={handleCreateRandom}
      themePreference={preference}
      onThemeChange={setPreference}
    >
      {content}
    </Layout>
  );
}

export default App;
