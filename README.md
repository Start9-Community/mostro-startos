<p align="center">
  <img src="icon.svg" alt="Mostro Logo" width="21%">
</p>

# Mostro on StartOS

> Everything not listed in this document should behave the same as upstream
> Mostro. If a feature, setting, or behavior is not mentioned here, the
> upstream documentation is accurate and fully applicable — see the
> Documentation section of `instructions.md` for links.

[Mostro](https://github.com/MostroP2P/mostro) is a peer-to-peer Bitcoin exchange that runs over Nostr: buyers and sellers find each other through relays, and Mostro escrows the trade with Lightning hold invoices. This package runs your own Mostro instance against the LND on the same server.

- **Upstream repo:** <https://github.com/MostroP2P/mostro>
- **Wrapper repo:** <https://github.com/Start9-Community/mostro-startos>

---

## Table of Contents

- [Image and Container Runtime](#image-and-container-runtime)
- [Volume and Data Layout](#volume-and-data-layout)
- [File Models](#file-models)
- [Dependencies](#dependencies)
- [Network Access and Interfaces](#network-access-and-interfaces)
- [Installation and First-Run Flow](#installation-and-first-run-flow)
- [Actions](#actions)
- [Tasks](#tasks)
- [Health Checks](#health-checks)
- [Backups and Restore](#backups-and-restore)
- [Limitations and Differences](#limitations-and-differences)
- [Quick Reference for AI Consumers](#quick-reference-for-ai-consumers)

---

## Image and Container Runtime

One upstream image, consumed unmodified.

| Property      | Value                                     |
| ------------- | ----------------------------------------- |
| Image         | `mostrop2p/mostro`                        |
| Architectures | x86_64, aarch64                           |
| Command       | The daemon, pointed at the data directory |

| Subcontainer | Purpose                                  |
| ------------ | ---------------------------------------- |
| `mostro-sub` | The only daemon — the one to `attach` to |

One oneshot runs first, giving the data directory to the daemon's user.

## Volume and Data Layout

One volume, plus a read-only view of LND's.

| Volume                        | Mount Point | Purpose                                            |
| ----------------------------- | ----------- | -------------------------------------------------- |
| `main`                        | `/mostro`   | The settings and the trade database                |
| LND's `public` (ro), `admin/` | `/mnt/lnd`  | LND's certificate and admin macaroon, nothing else |

| Path            | Written by | Holds                                      |
| --------------- | ---------- | ------------------------------------------ |
| `settings.toml` | Actions    | Everything, including the Nostr identity   |
| `mostro.db`     | Mostro     | Orders, disputes, ratings, and message log |

**LND's credentials are read straight off the dependency mount**, not copied. The mount is idmapped so the files LND wrote as root are readable by Mostro's own user — which is what makes a read-only mount workable without a copy step that would then need re-running whenever LND rotated anything.

## File Models

One model, and it covers the entire configuration.

| File            | Format | Modelled                | Written by         |
| --------------- | ------ | ----------------------- | ------------------ |
| `settings.toml` | TOML   | Yes — `FileHelper.toml` | Actions and `main` |

Every section of Mostro's configuration is typed, with each field defaulted so an incomplete or hand-damaged file is repaired on read rather than rejected: the Lightning parameters, the Nostr identity and relays, the instance's public profile and trading limits, the database location, the admin RPC, the data-retention windows, the price-feed providers, the anti-abuse bond, payer history, and reputation import (import stays pinned off).

Five settings are **written by the package rather than the user**:

- **LND's certificate and macaroon paths**, pinned to the dependency mount.
- **LND's gRPC address**, resolved at start over the internal bridge. **When LND has not published its binding it is left unwritten** rather than defaulted, so the daemon fails its connection visibly; the reactive read heals it with one restart when the binding appears.
- **The admin RPC**, fixed to loopback. It is Mostro's unauthenticated local admin channel, and pinning it is what keeps it off the network.
- **`allow_node_change`**, pinned false. Turning it on with open escrow is unsafe; it is not a user toggle.
- **`transport`**, pinned to `nip44`. Protocol v1 gift-wrap was removed in Mostro 0.19; a leftover `"gift-wrap"` value refuses to start.

The settings file is read reactively, so any action that changes it restarts the daemon. LND's `tls.cert` on the dependency mount is read reactively too: mostrod loads it once, and LND reissues it whenever its addresses change, so a new certificate restarts the daemon.

**The Nostr key is validated before it is stored.** The package decodes the bech32 itself and checks that it is a well-formed 32-byte `nsec`, because a mistyped key is otherwise accepted by the form and then crash-loops the daemon.

## Dependencies

One, and it is required.

| Dependency | Required | Health checks required | Mounted                                         | Why                    |
| ---------- | -------- | ---------------------- | ----------------------------------------------- | ---------------------- |
| LND        | Yes      | `sync-progress`        | `public` tier `admin/`, read-only at `/mnt/lnd` | The escrow and payouts |

**A synced LND is required, not merely a running one.** Mostro holds funds in hold invoices and settles them; an unsynced node cannot do that safely, so the dependency asks for the sync check specifically.

**This package uses LND's admin macaroon**, which it needs to create hold invoices, settle and cancel them, and pay out. Anyone with control of this service has spending control of the node.

**Mostro waits for LND rather than starting into a broken state.** Until LND is running and its `sync-progress` check passes, `main` launches nothing and shows only the **LND** health check, which says what it is waiting for: LND to be installed, started, or synced. mostrod then starts by itself, with no restart of the service. Stopping LND sends Mostro back to waiting. A dip in LND's sync does not itself restart mostrod. Mostro refuses to launch against an LND outside the supported version range.

## Network Access and Interfaces

**None.** `setInterfaces` returns an empty array: no port is bound and no address is published.

That is not a limitation of the packaging — it is what Mostro is. Traders never connect to your instance; **everyone meets on shared Nostr relays**, and Mostro's only inbound channel is the messages it reads there. Its outbound connections are to those relays, to LND over the internal bridge, and to the price APIs.

The admin gRPC is loopback-only and unauthenticated by upstream's design; the package pins it there so it cannot be exported by accident.

## Installation and First-Run Flow

Install seeds the settings file with defaults, then reads it back and raises a `critical` task for each thing still missing: a Nostr key, and at least one relay.

**The service cannot start until both are set.** A `critical` task blocks startup, which is right here — a Mostro with no identity has nothing to sign with, and one with no relay has nowhere to publish.

Both checks read the actual configuration rather than a "configured" flag, so a restore that already carries a valid key and relays raises nothing.

Once running, the instance publishes its profile to its relays and starts accepting orders. **The relay set is what makes your instance findable**; the defaults are `wss://relay.mostro.network`, `wss://mostro-p2p.tech`, and `wss://relay.shadowbip.com`.

## Actions

Eight actions, in three groups.

### Nostr Settings

#### Set Nostr Key

The `nsec` that is this instance's identity.

- **What it changes:** the key in the settings.
- **Cost:** the daemon restarts.
- **Rejected if malformed** — the bech32 checksum and the key length are both checked before anything is written.
- **Changing it changes who your instance is.** Reputation and existing orders are tied to the old identity.

#### Set Nostr Relays

The relays this instance publishes to and reads from.

- **What it changes:** the relay list.
- **Defaults are three relays** (`wss://relay.mostro.network`, `wss://mostro-p2p.tech`, `wss://relay.shadowbip.com`). An existing list is left as-is.
- **At least one is required**, and each must be a `ws://` or `wss://` URL.

### Lightning

#### Lightning Settings

The invoice parameters: expiry windows, the hold-invoice CLTV delta, the payment retry policy, and the payout-safety limits (final CLTV cap, escrow deadline margin, in-flight payout ceilings, route CLTV limit).

- **These govern escrow behavior.** A short hold expiry can strand a trade mid-flight; the defaults are upstream's.
- **`allow_node_change` is pinned off** by the package (disaster recovery only) and is not on this form.

### Trading

#### Mostro Settings

The instance's public profile — name, description, picture, website — plus its economics: the fee it charges, the routing-fee ceiling, order size limits, order and rating publication intervals, proof-of-work difficulty, the accepted currencies, and the developer fee percentage.

- **`transport` is pinned to nip44** (protocol v2) and is not on this form. Protocol v1 gift-wrap was removed upstream.
- **Accepted currencies default to empty** (accept all). A comma-separated list still restricts which codes this instance will take, and must also list every pegged code quoted under Price Provider Settings, or orders in it are refused.
- **`serbero_pubkey` is optional.** If you run a [Serbero](https://github.com/MostroP2P/serbero) dispute assistant, put its npub or hex here; leave empty otherwise. Mostro registers it as a read-only solver at boot and announces it in the info event. A value that is not an npub or 64-character hex key is refused, since Mostro would not start with it.
- **The developer fee percentage stays between 0.10 and 1**, the range Mostro accepts at startup.

#### Expiration Settings

How long orders, ratings, disputes, fee audit records, and direct messages are retained.

#### Anti-Abuse Bond Settings

The optional bond takers or makers must post, its size, whether it is slashed on a timeout, how the payout is handled, how long a maker has to pay the maker bond before the unpublished order expires, and the bond hold invoices' CLTV.

- **Off by default.** Turning it on changes what counterparties must do to trade with you.
- **Maker bond payment timeout** defaults to 900 seconds and applies when `apply_to` is `make` or `both`.
- **`bond_cltv_delta` is optional.** Unset, Mostro uses `hold_invoice_cltv_delta + 288`, capped at 864. With bonds on, Mostro refuses to start unless the effective value is above `hold_invoice_cltv_delta + 144` and at most 864, so with the default a `hold_invoice_cltv_delta` of 720 or more has no valid bond CLTV. This form and Lightning Node Settings refuse a combination that would stop the service, and the 0.20.3 upgrade turns bonds off if the saved settings already break it.

#### Price Provider Settings

Poll cadence, outlier, two-source divergence and circuit-breaker limits, whether aggregated rates are published to Nostr, each HTTP/Nostr source (Yadio, CoinGecko, currency-api, Blockchain.info, El Toque, trusted Mostro nodes), and the pegged currencies.

- **The `[price]` block is always present.** The package writes it from defaults on every start, so the legacy single-source synthesis never runs; this form only changes its values.
- **A currency with exactly two sources that disagree is refused** by Mostro (since 0.20.3) until they agree within `pair_divergence_pct` (unset: `outlier_threshold_pct`). Yadio and currency-api ship with upstream's `except` lists of codes they misquote, so minor fiats keep enough agreeing sources. The 0.20.3 upgrade replaces a currency-api list still at the old `CUP`, `MLC` default.
- **Custom provider scopes are preserved.** Yadio and currency-api receive default exclusions only when neither `only` nor `except` is configured. A custom `only` list leaves that provider's exclusions empty in the form; keep them empty to preserve it, or remove `only` from `settings.toml` before configuring exclusions. El Toque gets its default `only` list when neither is configured; a custom `except` there is kept until currencies are listed in the form.
- **Price limits must be positive.** The form rejects a zero Outlier Threshold, and an invalid saved outlier threshold, poll interval or staleness limit is repaired to its default (5%, 300 s, 1800 s).
- **Pegged currencies stay off.** When on, the stablecoins (USDT, USDC, DOC → USD) and bitcoin on other networks (BTC, LBTC, RBTC → sats) selected are quoted 1:1 with no network call. Saved `only` and `except` scopes are case-insensitive and populate the selected codes; saving the form expresses that selection with `only` and removes `except`. Selecting every code omits both scope keys; selecting none quotes none.
- **El Toque stays off** until you have a token and have confirmed the API; enabling it without a token is rejected.
- **Nostr prices stay off** until at least one trusted 64-character hex pubkey is listed.
- **CoinGecko keys and El Toque tokens are stored in `settings.toml`**, so they are in the backup.

#### Payer History Settings

Optional payment-account history across trades (anti-triangulation), whether declare-payer is required before fiat-sent, and the thresholds that mark a seller as experienced.

- **Off by default.** Enabling it changes what buyers must declare before fiat-sent can succeed when require-declaration is also on.
- **`[reputation_import]` is modelled and pinned off**; there is no action to turn it on, and `[reputation_export]` is not written.

## Tasks

Two, both raised at install and both blocking.

| Task             | Severity   | Raised when                     | Cleared when    |
| ---------------- | ---------- | ------------------------------- | --------------- |
| Set Nostr Key    | `critical` | No valid `nsec` in the settings | The action runs |
| Set Nostr Relays | `critical` | No valid relay in the settings  | The action runs |

They are raised independently, so an install that has one and not the other shows only the one it needs.

## Health Checks

One check, on the only daemon, or, while Mostro waits for LND, one check in its place.

| Check     | Displayed as    | Method                                                                     |
| --------- | --------------- | -------------------------------------------------------------------------- |
| `primary` | "Mostro Daemon" | The admin RPC port is listening                                            |
| `lnd`     | "LND"           | Shown only while waiting for LND; always waiting, its message says on what |

**`primary` reports that the daemon started, not that it is trading.** Mostro binds its local admin RPC once it has come up; whether it is connected to its relays, whether LND is answering, and whether orders are being published are all invisible to this check and visible in the service logs.

There is no interface to test, so there is nothing more to observe from outside.

## Backups and Restore

The `main` volume is copied wholesale — `sdk.Backups.ofVolumes('main')`. That is the settings file and the trade database: orders, disputes, ratings, and the message log.

**The backup contains the Nostr private key**, in the settings file, in recoverable form. It is the instance's whole identity and its reputation, so the backup is as sensitive as the key itself. CoinGecko API keys and El Toque tokens, if you set them, are in the same file.

A restored instance comes back as the same Mostro to the network, with its history, and re-resolves LND's address on the new server. **Do not run the restored copy alongside the original** — two daemons signing as one identity on the same relays is not a supported configuration.

## Limitations and Differences

1. **No interfaces at all.** Everything reaches this service through Nostr relays.
2. **The admin macaroon is required**, so control of this service is spending control of your node.
3. **A synced LND is a hard requirement**, not just a running one.
4. **The Nostr key cannot be generated here** — it is supplied by the user, and changing it discards the instance's reputation.
5. **The backup holds the identity key.**
6. **Price feeds are external HTTP APIs** (and optionally trusted Mostro nodes over Nostr) and are contacted on a schedule, so the instance's traffic is not confined to LND.
7. **The admin RPC is unauthenticated** and is pinned to loopback for exactly that reason; it cannot be exported.
8. **Mainnet only.** LND's `admin/` tier carries the mainnet admin macaroon.
9. **Cashu escrow is not packaged.** Upstream can run without LND in Cashu mode; this package requires LND and leaves `[cashu]` unset.
10. **Changing Lightning node identity with open escrow is blocked.** `allow_node_change` is pinned false.
11. **Reputation import and export stay off.** The import block is pinned off and the export block is never written.

---

## Quick Reference for AI Consumers

```yaml
package_id: mostro
image: mostrop2p/mostro
architectures:
  - x86_64
  - aarch64
subcontainers:
  - mostro-sub
volumes:
  main: /mostro # settings.toml + mostro.db; LND's public admin/ tier (admin.macaroon, tls.cert) is read-only at /mnt/lnd (idmapped 0→1000)
file_models:
  - settings.toml # the entire configuration, including the nsec
startos_managed_env_vars: [] # everything is settings.toml
dependencies:
  - lnd # required, kind: running, healthChecks: [sync-progress], admin macaroon
interfaces: {} # none declared — Mostro is reached through Nostr relays
actions:
  - nostr-key
  - nostr-relays
  - ln-settings
  - mostro-settings
  - expiration-settings
  - anti-abuse-bond-settings
  - price-settings
  - payer-history-settings
tasks:
  - { action: nostr-key, severity: critical } # install only, raised from the actual config
  - { action: nostr-relays, severity: critical } # install only, raised from the actual config
health_checks:
  - primary # displayed "Mostro Daemon"; only says the local admin RPC is bound
```
