import { sdk } from './sdk'

export const lndSyncCheck = 'sync-progress'

const lnd = sdk.Dependency.required('lnd', {
  description: 'Lightning node',
  metadata: {
    title: 'LND',
    icon: 'https://raw.githubusercontent.com/Start9Labs/lnd-startos/refs/heads/master/icon.svg',
  },
  versionRange: '>=0.21.6-beta:3',
  kind: 'running',
  healthChecks: [lndSyncCheck],
})

export const dependencies = sdk.Dependencies.of().addDependency(lnd)
