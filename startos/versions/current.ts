import { IMPOSSIBLE, VersionInfo } from '@start9labs/start-sdk'

export const current = VersionInfo.of({
  version: '0.20.3:1',
  releaseNotes: {
    en_US:
      'Mostro reconnects to LND after LND renews its TLS certificate, so trades keep settling without a manual restart.',
    es_ES:
      'Mostro se vuelve a conectar a LND cuando LND renueva su certificado TLS, así que las operaciones siguen liquidándose sin reiniciarlo a mano.',
    de_DE:
      'Mostro verbindet sich neu mit LND, wenn LND sein TLS-Zertifikat erneuert, sodass Trades ohne manuellen Neustart weiter abgewickelt werden.',
    pl_PL:
      'Mostro łączy się ponownie z LND, gdy LND odnowi swój certyfikat TLS, więc transakcje są dalej rozliczane bez ręcznego restartu.',
    fr_FR:
      "Mostro se reconnecte à LND lorsque LND renouvelle son certificat TLS, si bien que les échanges continuent d'être réglés sans redémarrage manuel.",
  },
  migrations: {
    up: async () => {},
    down: IMPOSSIBLE,
  },
})
