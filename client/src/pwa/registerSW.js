const UPDATE_CHECK_INTERVAL = 5 * 60 * 1000;

export function registerServiceWorker() {
  if (import.meta.env.DEV || !('serviceWorker' in navigator)) return;

  let refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing) return;
    refreshing = true;
    window.location.reload();
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/', updateViaCache: 'none' })
      .then((registration) => {
        let checkingForUpdate = false;
        const checkForUpdate = async () => {
          if (checkingForUpdate || !navigator.onLine || document.visibilityState !== 'visible') return;
          checkingForUpdate = true;
          try {
            await registration.update();
          } catch (error) {
            console.error('Service worker update check failed:', error);
          } finally {
            checkingForUpdate = false;
          }
        };

        checkForUpdate();
        setInterval(checkForUpdate, UPDATE_CHECK_INTERVAL);
        window.addEventListener('focus', checkForUpdate);
        window.addEventListener('online', checkForUpdate);
        document.addEventListener('visibilitychange', checkForUpdate);
      })
      .catch((error) => {
        console.error('Service worker registration failed:', error);
      });
  });
}
