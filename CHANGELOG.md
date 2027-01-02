## [1.12.4](https://github.com/jkrumm/rollhook-action/compare/v1.12.3...v1.12.4) (2027-01-02)


### Bug Fixes

* state the MIT licence and correct the action's texts ([28502b5](https://github.com/jkrumm/rollhook-action/commit/28502b525ca90d00d62c9a317180fb2442f01a34))

## [1.12.3](https://github.com/jkrumm/rollhook-action/compare/v1.12.2...v1.12.3) (2027-01-01)


### Bug Fixes

* bump bundled undici to 6.29.2 ([d3b8e90](https://github.com/jkrumm/rollhook-action/commit/d3b8e90c36675530ae90da01756353cec2de6c4f))

## [1.12.2](https://github.com/jkrumm/rollhook-action/compare/v1.12.1...v1.12.2) (2026-12-30)


### Bug Fixes

* send a deploy again when it meets a RollHook restart ([2dae593](https://github.com/jkrumm/rollhook-action/commit/2dae59348cca9aa44df202de6965792355d5b7a9))

## [1.12.1](https://github.com/jkrumm/rollhook-action/compare/v1.12.0...v1.12.1) (2026-12-30)


### Bug Fixes

* say what happened to the job when a deploy step fails or is slow ([e3ab7fd](https://github.com/jkrumm/rollhook-action/commit/e3ab7fd8ef9313450c0dfb3d8121f9a3be8c4d8a))

# [1.12.0](https://github.com/jkrumm/rollhook-action/compare/v1.11.0...v1.12.0) (2026-12-30)


### Features

* **deploy:** name the failure kind, hint and trace of a red deploy ([c6ba471](https://github.com/jkrumm/rollhook-action/commit/c6ba4710e567d09cd36cf6dd68278780b2200930))

# [1.11.0](https://github.com/jkrumm/rollhook-action/compare/v1.10.1...v1.11.0) (2026-12-30)


### Features

* **deploy:** send the deployed commit with the deploy ([b7807c4](https://github.com/jkrumm/rollhook-action/commit/b7807c40db28a3fc9b9edd99be7193a38eef9482))

## [1.10.1](https://github.com/jkrumm/rollhook-action/compare/v1.10.0...v1.10.1) (2026-12-01)


### Bug Fixes

* **auth:** mask the registry and deploy tokens ([ccbdffa](https://github.com/jkrumm/rollhook-action/commit/ccbdffa55e3c42d66fd4b00a56fad008f21c0a01))

# [1.10.0](https://github.com/jkrumm/rollhook-action/compare/v1.9.0...v1.10.0) (2026-09-26)


### Features

* **cache:** rebuild Cloudflare purge as its own module with typed results ([ed7d588](https://github.com/jkrumm/rollhook-action/commit/ed7d588e8277f8bea6a252bc0751b062861c77ca))

# [1.9.0](https://github.com/jkrumm/rollhook-action/compare/v1.8.0...v1.9.0) (2026-09-26)


### Features

* **cache:** purge Cloudflare edge cache after a successful deploy ([0bcdb25](https://github.com/jkrumm/rollhook-action/commit/0bcdb25ae28f44167f9d88006be08fdeabf9bfda))

# [1.8.0](https://github.com/jkrumm/rollhook-action/compare/v1.7.0...v1.8.0) (2026-07-31)


### Features

* **errors:** diagnose RollHook failures with a one-line verdict ([ec7c0c9](https://github.com/jkrumm/rollhook-action/commit/ec7c0c960f3194bf91c93a07b769049caa6a995b))

# [1.7.0](https://github.com/jkrumm/rollhook-action/compare/v1.6.0...v1.7.0) (2026-05-13)


### Features

* **build:** add build_args input for docker build ([c5e3495](https://github.com/jkrumm/rollhook-action/commit/c5e34956774a9d3b8ec807a7a7067718246ed23c))

# [1.6.0](https://github.com/jkrumm/rollhook-action/compare/v1.5.0...v1.6.0) (2026-03-17)


### Features

* **auth:** use secret from /auth/token for stable polling and streaming ([2cf3a8a](https://github.com/jkrumm/rollhook-action/commit/2cf3a8a0a177319fc2352e567e7792518c079038))

## [1.4.4](https://github.com/jkrumm/rollhook-action/compare/v1.4.3...v1.4.4) (2026-03-17)


### Bug Fixes

* **push:** use crane with serialized uploads ([5217c84](https://github.com/jkrumm/rollhook-action/commit/5217c848634d652b6ed0921dea04231c1d5516e3))

## [1.4.3](https://github.com/jkrumm/rollhook-action/compare/v1.4.2...v1.4.3) (2026-03-17)


### Bug Fixes

* **push:** retry entire skopeo copy on Cloudflare 520 ([85e9ba3](https://github.com/jkrumm/rollhook-action/commit/85e9ba38c7235dfc8075a664d861097f577f5601))

## [1.4.2](https://github.com/jkrumm/rollhook-action/compare/v1.4.1...v1.4.2) (2026-03-17)


### Bug Fixes

* **push:** add retry and remove unnecessary TLS skip ([9ad2cbc](https://github.com/jkrumm/rollhook-action/commit/9ad2cbcfac856a104e3ecc03ee34a16ff9c2d533))

## [1.4.1](https://github.com/jkrumm/rollhook-action/compare/v1.4.0...v1.4.1) (2026-03-17)


### Bug Fixes

* **push:** replace docker push with skopeo ([2ba4558](https://github.com/jkrumm/rollhook-action/commit/2ba4558f77164bcd9844ddf4c421851000cb67aa))

# [1.4.0](https://github.com/jkrumm/rollhook-action/compare/v1.3.0...v1.4.0) (2026-03-17)


### Features

* **push:** retry docker push up to 3 times with exponential backoff ([4920972](https://github.com/jkrumm/rollhook-action/commit/4920972268787c1abb6e230d492b553eaeba75dc))

# [1.3.0](https://github.com/jkrumm/rollhook-action/compare/v1.2.0...v1.3.0) (2026-03-17)


### Features

* **action:** zero-secret build+push+deploy via OIDC ([63fb398](https://github.com/jkrumm/rollhook-action/commit/63fb3985b51db8a5333c15cd9a9b0aef6a3533b4))

# [1.2.0](https://github.com/jkrumm/rollhook-action/compare/v1.1.0...v1.2.0) (2026-03-16)


### Features

* **auth:** replace token input with GitHub Actions OIDC ([cd19c52](https://github.com/jkrumm/rollhook-action/commit/cd19c52d9d39d80f8f6005c5795704a3002aeee4))
* **runtime:** upgrade to Node.js 24 ([44209d0](https://github.com/jkrumm/rollhook-action/commit/44209d0f907f439137df886eaaa55ae237a0f49f))

# [1.1.0](https://github.com/jkrumm/rollhook-action/compare/v1.0.3...v1.1.0) (2026-02-28)


### Features

* derive app from image_tag, remove app input ([9667015](https://github.com/jkrumm/rollhook-action/commit/966701572441eeb3013c423c22161303be7ccf07))

## [1.0.3](https://github.com/jkrumm/rollhook-action/compare/v1.0.2...v1.0.3) (2026-02-28)


### Bug Fixes

* **url:** normalize base URL — strip path, add https:// if missing ([de4beb5](https://github.com/jkrumm/rollhook-action/commit/de4beb57752b28728d8cbb6f29bc7b24542c3c85))

## [1.0.2](https://github.com/jkrumm/rollhook-action/compare/v1.0.1...v1.0.2) (2026-02-28)


### Bug Fixes

* add admin_token input for job polling and log streaming ([50f0c19](https://github.com/jkrumm/rollhook-action/commit/50f0c19b9c8b25d5928430407ad3b86bce41e68b))

## [1.0.1](https://github.com/jkrumm/rollhook-action/compare/v1.0.0...v1.0.1) (2026-02-28)


### Bug Fixes

* **ci:** use node 22 for semantic-release (requires ^22.14.0) ([610eb0e](https://github.com/jkrumm/rollhook-action/commit/610eb0ecc56bb7b7c4fbb95a50fe29743b03936f))
