import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.kinetiq.studio',
  appName: 'Kinetiq Studio',
  webDir: 'dist',
  android: { allowMixedContent: false, backgroundColor: '#0e1117' },
};

export default config;
