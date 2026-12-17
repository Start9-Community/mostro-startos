import { IMPOSSIBLE, VersionInfo } from '@start9labs/start-sdk'

export const current = VersionInfo.of({
  version: '0.20.3:1',
  releaseNotes: {
    en_US:
      'Mostro reconnects to LND after LND renews its TLS certificate, so trades keep settling without a manual restart. While LND starts or syncs, Mostro shows a health check waiting for it and starts by itself once LND is ready.',
    es_ES:
      'Mostro se vuelve a conectar a LND cuando LND renueva su certificado TLS, así que las operaciones siguen liquidándose sin reiniciarlo a mano. Mientras LND se inicia o se sincroniza, Mostro muestra una comprobación de estado que lo espera y arranca solo en cuanto LND está listo.',
    de_DE:
      'Mostro verbindet sich neu mit LND, wenn LND sein TLS-Zertifikat erneuert, sodass Trades ohne manuellen Neustart weiter abgewickelt werden. Während LND startet oder synchronisiert, zeigt Mostro eine Statusprüfung, die auf LND wartet, und startet von selbst, sobald LND bereit ist.',
    pl_PL:
      'Mostro łączy się ponownie z LND, gdy LND odnowi swój certyfikat TLS, więc transakcje są dalej rozliczane bez ręcznego restartu. Gdy LND się uruchamia lub synchronizuje, Mostro pokazuje kontrolę stanu, która na niego czeka, i uruchamia się samo, gdy LND jest gotowe.',
    fr_FR:
      "Mostro se reconnecte à LND lorsque LND renouvelle son certificat TLS, si bien que les échanges continuent d'être réglés sans redémarrage manuel. Pendant que LND démarre ou se synchronise, Mostro affiche une vérification d’état qui l’attend et démarre de lui-même dès que LND est prêt.",
  },
  migrations: {
    up: async () => {},
    down: IMPOSSIBLE,
  },
})
