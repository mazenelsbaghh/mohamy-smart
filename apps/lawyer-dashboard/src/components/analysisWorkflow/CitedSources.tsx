import { useEffect, useMemo, useState } from 'react';
import api from '../../APIs/api';
import { useDebouncedSearch } from '../../hooks/useDebouncedSearch';
import { SourceList, type Source } from '../office/SourceList';

const CITES = /ماد[ةه]|مواد|مادت|طعن|قضية|"article_?n|"appeal_?n|"case_?no/i;
const LIMIT = 400_000;

/** The source of every article and ruling this stage cites, with its link. Shows nothing where nothing is cited or the library is not installed. */
export function CitedSources({ output, name }: { output: unknown; name: string }) {
  const cited = useMemo(() => {
    const text = JSON.stringify(output ?? '');
    return CITES.test(text) ? text.slice(0, LIMIT) : '';
  }, [output]);
  const text = useDebouncedSearch(cited);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ sources: Source[]; failed?: boolean }>({ sources: [] });

  useEffect(() => {
    if (!text) return setResult({ sources: [] });
    const controller = new AbortController();
    api.post<{ data: { items: Source[] } }>('/office/library/cited', { text }, { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setResult({ sources: data.data?.items ?? [] }); })
      .catch(() => { if (!controller.signal.aborted) setResult({ sources: [], failed: true }); });
    return () => controller.abort();
  }, [text, attempt]);

  if (result.failed) return <p role="status" className="cited-sources">تعذّر تحميل روابط المصادر. <button type="button" className="office-link"
    onClick={() => setAttempt(value => value + 1)}>إعادة المحاولة</button></p>;
  if (!result.sources.length) return null;
  return <section dir="rtl" className="office-panel cited-sources" aria-labelledby={name + '-title'}>
    <h3 id={name + '-title'}>مصادر هذه المرحلة</h3>
    <SourceList sources={result.sources} name={name} />
  </section>;
}
