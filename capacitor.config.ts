import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'app.tabiledger.finance',
  appName: 'TabiLedger',
  webDir: 'dist',
  plugins: {
    SystemBars: {
      insetsHandling: 'css',
      initialViewportFitValueHint: 'cover',
      style: 'DEFAULT',
    },
    StatusBar: {
      style: 'DEFAULT',
    },
  },
};

export default config;
