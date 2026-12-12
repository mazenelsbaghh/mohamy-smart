import { useEffect, useState } from 'react';

export function useDebouncedSearch(query: string) {
  const [value, setValue] = useState(query.trim());
  useEffect(() => {
    const timeout = window.setTimeout(() => setValue(query.trim()), 320);
    return () => window.clearTimeout(timeout);
  }, [query]);
  return value;
}
