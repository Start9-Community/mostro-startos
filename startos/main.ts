import { FileHelper, T, utils } from '@start9labs/start-sdk'
import {
  gRPCHostId as lndGrpcHostId,
  gRPCPort as lndGrpcPort,
} from 'lnd-startos/startos/interfaces'
import { i18n } from './i18n'
import { dependencies } from './dependencies'
import { sdk } from './sdk'
import { daemon_settings } from './fileModels/settings'
import { lndCredPaths, lndMount } from './utils'

export const main = sdk.setupMain(async ({ effects }) => {
  console.info(i18n('Starting Mostro!'))

  const lndStatus = (pick: (s: T.StatusInfo) => boolean) =>
    utils.Watchable.combine(
      effects,
      [sdk.getStatus(effects, { packageId: 'lnd' })],
      ([s]) => !!s?.started && pick(s),
    )
  const lndSynced = lndStatus(
    (s) => s.health['sync-progress']?.result === 'success',
  )
  // Start once LND is synced; after that, restart only when LND stops, not when its sync dips.
  if (
    !(await lndStatus(() => true).const()) ||
    !((await lndSynced.once()) || (await lndSynced.const()))
  ) {
    return sdk.Daemons.of(effects).addHealthCheck('lnd', {
      ready: {
        display: i18n('LND'),
        fn: async () => {
          const s = await sdk.getStatus(effects, { packageId: 'lnd' }).once()
          return {
            result: 'starting',
            waiting: true,
            message: !s
              ? i18n('Install LND to run Mostro')
              : s.desired.main === 'stopped'
                ? i18n('Start LND to run Mostro')
                : !s.started
                  ? i18n('Waiting for LND to start')
                  : i18n('Waiting for LND to finish syncing'),
          }
        },
      },
      requires: [],
    })
  }

  // LND is running and synced here, so this refuses only an LND outside the version range.
  const depResult = await dependencies.check(effects)
  depResult.throwIfNotSatisfied()

  // LND's gRPC over the bridge — LND's StartOS-issued cert covers the bridge
  // address, so mostro pins it (read via the idmap mount) and connects there.
  // The bridge address only changes when LND's gRPC binding does, so this
  // .const() costs one healing restart when LND's gRPC binding first appears
  // at wallet unlock, then stays put across lock/unlock cycles. Null (binding
  // not yet published) leaves lnd_grpc_host unwritten so the daemon fails its
  // LND connection naturally until the .const() heals in the real address.
  const lndBridge = await sdk.host
    .getBridgeAddress(effects, {
      packageId: 'lnd',
      hostId: lndGrpcHostId,
      internalPort: lndGrpcPort,
    })
    .const()

  await daemon_settings.merge(effects, {
    lightning: {
      lnd_cert_file: lndCredPaths.cert,
      lnd_macaroon_file: lndCredPaths.macaroon,
      ...(lndBridge ? { lnd_grpc_host: `https://${lndBridge}` } : {}),
      allow_node_change: false,
    },
    // Protocol v1 gift-wrap was removed in 0.19; pin nip44 so a leftover
    // gift-wrap value cannot refuse startup.
    mostro: { transport: 'nip44' },
    // This package does not support reputation import; keep it off.
    reputation_import: { enabled: false },
    // Keep the admin RPC fixed on at localhost — it's Mostro's local-only admin
    // channel, never network-exposed.
    rpc: { enabled: true, listen_address: '127.0.0.1', port: 50051 },
  })

  // Re-run setupMain (restarting the daemon) whenever settings.toml changes, so
  // mostrod always picks up the latest config without a manual restart.
  await daemon_settings.read().const(effects)

  const mainMount = sdk.Mounts.of()
    .mountVolume({
      volumeId: 'main',
      subpath: null,
      mountpoint: '/mostro',
      readonly: false,
    })
    .mountDependency({
      dependencyId: 'lnd',
      volumeId: 'public',
      subpath: 'admin',
      mountpoint: lndMount,
      readonly: true,
      // LND writes its creds as root (uid 0); remap to mostrouser (1000) so the
      // daemon reads tls.cert + admin.macaroon directly off the mount.
      idmap: [{ fromId: 0, toId: 1000 }],
    })

  const mostroSub = await sdk.SubContainer.eager(
    effects,
    { imageId: 'mostro' },
    mainMount,
    'mostro-sub',
  )

  // mostrod loads LND's cert once and never reloads it; LND reissues it when its addresses change.
  await FileHelper.string(`${mostroSub.rootfs}${lndCredPaths.cert}`)
    .read()
    .const(effects)

  return sdk.Daemons.of(effects)
    .addOneshot('prepare-runtime', {
      subcontainer: mostroSub,
      // Give mostrouser ownership of its own data volume. LND's creds are read
      // directly off the idmapped dependency mount — no copy needed.
      exec: {
        command: ['chown', '-R', 'mostrouser:mostrouser', '/mostro'],
        user: 'root',
      },
      requires: [],
    })
    .addDaemon('primary', {
      subcontainer: mostroSub,
      exec: {
        command: ['mostrod', '-d', '/mostro'],
      },
      ready: {
        display: i18n('Mostro Daemon'),
        fn: () =>
          sdk.healthCheck.checkPortListening(effects, 50051, {
            successMessage: i18n('Mostro is running'),
            errorMessage: i18n('Mostro is starting'),
          }),
      },
      requires: ['prepare-runtime'],
    })
})
