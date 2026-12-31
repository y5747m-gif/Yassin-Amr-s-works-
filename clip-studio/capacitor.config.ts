import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.kinetiq.clip',
  appName: 'Kinetiq Clip',
  webDir: 'dist',
  android: { allowMixedContent: false, backgroundColor: '#0b0d12' },
};

export default config;
