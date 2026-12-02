import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.wotakoitcg.app',
  appName: 'Wotakoi TCG',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
}

export default config
