import { useCallback, useEffect, useState } from 'react';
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

  useEffect(() => {
    const onPopState = () => setLoc(getCurrentLocationKey());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((to: string) => {
    window.history.pushState(null, '', to);
    setLoc(getCurrentLocationKey());
    window.scrollTo({ top: 0 });
  }, []);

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
