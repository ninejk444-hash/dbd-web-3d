import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.ashesbeforedawn.horror',
  appName: 'Ashes Before Dawn',
  webDir: 'dist',
  android: {
    backgroundColor: '#09080c',
    allowMixedContent: true,
    webContentsDebuggingEnabled: false,
  },
  server: {
    androidScheme: 'https',
  },
};

export default config;
