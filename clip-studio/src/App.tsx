import { useEffect } from 'react';
import { Editor } from './components/Editor';
import { Home } from './components/Home';
import { useStore, setLang } from './store';

export function App() {
  const view = useStore((s) => s.view);
  const project = useStore((s) => s.project);
  const lang = useStore((s) => s.lang);
  const toastMsg = useStore((s) => s.toast);

  useEffect(() => {
    setLang(lang);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  return (
    <div className="app">
      {view === 'editor' && project ? <Editor /> : <Home />}
      {toastMsg && <div className="toast" role="status">{toastMsg}</div>}
    </div>
  );
}
