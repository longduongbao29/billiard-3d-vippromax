// Capacitor glue (only loaded on native). No bundler: plugins come from window.Capacitor.Plugins.
export function initMobile(game) {
  const App = window.Capacitor?.Plugins?.App;
  if (!App?.addListener) return;
  App.addListener('backButton', () => {
    if (game.closeOverlays?.()) return;
    if (document.documentElement.classList.contains('compact') && game.isPanelOpen?.()) {
      game.setPanelOpen?.(false);
      return;
    }
    App.minimizeApp?.();
  });
}
