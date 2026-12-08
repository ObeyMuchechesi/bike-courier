import { useEffect, useState } from 'react';

export default function useSystemTheme() {
  const [isDark, setIsDark] = useState(
    () =>
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches
  );

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;
    const preference = window.matchMedia('(prefers-color-scheme: dark)');
    const update = (event) => setIsDark(event.matches);

    if (preference.addEventListener) {
      preference.addEventListener('change', update);
      return () => preference.removeEventListener('change', update);
    }

    preference.addListener(update);
    return () => preference.removeListener(update);
  }, []);

  return isDark;
}
