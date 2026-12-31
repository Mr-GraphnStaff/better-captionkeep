# 6.0.4 maintenance implementation and verification

December 31, 2026. Recommendation: Development build ready for the named live
acceptance below. This is not a Store release, a frozen candidate, or full provider
certification. All 6.0.4 release gates remain false; no 6.0.3 exception is inherited.

## Delivered source

| Defect | Correction | Evidence |
| --- | --- | --- |
| #218 / Azure 393 | `popup.js::requestMicrosoft365HostAccess` and connection handlers consume explicit worker outcomes; `service_worker.js` serializes permission intent and connection state. Connector authentication generations and queued storage prevent a canceled OAuth/refresh completion restoring credentials. | 50 focused runtime cases independently executed by QA; security source review approved the four runtime files. |
| #255 / Azure 414 | `graphTranscriptConnector.js::listTranscripts` distinguishes malformed collections from a valid empty response; `popup.js::graphErrorMessage` gives truthful account/meeting guidance without claiming Microsoft is still processing. | Empty, malformed, denied and authentication cases remain distinct in connector and UI tests. |
| #267 / Azure 452 | `browserCompat.js::openWorkspace` falls back to a separate extension tab when Chromium refuses the panel. The originating tab is preserved; fallback failure remains visible. | Functional API fixtures cover panel success/refusal, options/query failure, missing window/API, and failed tab creation. Actual Edge PWA acceptance is still open. |

Runtime source commit: `a916733`. The reviewed and tested service worker SHA-256 is
`9b51be346b6c3ca1f0e80ecacbda0992182c2f954637a508a8e52aa80f492134`.
Follow-up changes affect QA drivers and evidence, not these runtime bytes.
Extension/package/manifests/Store draft identify 6.0.4 Development. The signed
Administrator Setup stays pinned to 6.0.3. No permission, host or Graph scope was added.

## Release-control work completed in Development

- #269 fixes released-record artifact verification while retaining strict frozen
  source/hash checks, and adds a pinned-base four-file publication metadata route.
  Its two mutable-state test fixtures were corrected before merging.
- #270 / Azure 454 records GitHub's default public `pull_request_target` block.
  Independently reviewed policy 44920 allows only that event for the exact existing
  `.github/workflows/promotion.yml`; branch protections and owner gates remain intact.
  A real promotion run and normal protected merge verified restoration.
- #271 separates complete-history push context `validate-push` from required
  pinned-base PR context `validate`, retaining every validation step and guard.
- #265 records confirmed 6.0.3 publication as released, passing only the three
  Store-side gates. Frozen candidate fields, hashes, owner exception and unfinished
  certifications remain unchanged. Dated evidence distinguishes owner confirmations
  from agent observations. Normal protected merge succeeded at `53786d3`.

No administrator bypass, forged status, tag replacement, Store submission or tenant
operation was used. Earlier historical/nonshipping push failures remain visible.

## Automated and browser evidence

The [hosted candidate run](https://github.com/Mr-GraphnStaff/better-captionkeep/actions/runs/53017486310)
for `a916733` executed 597 shipping tests: **592 passed, 0 failed, 5 skipped**, plus
45 passing branch-control checks. Lint, surface audit (8 pages / 57 scripts), Store
metadata, package verification and CodeQL passed. Packages were generated as
Development evidence; generation does not establish release approval.

Independent QA ran the three runtime suites: **50 passed, 0 failed, 0 skipped**.
The administrator contract suite passed 16/16 after replacing a historical fixed
version assertion with exact package/manifest/metadata parity. The signed installer
download pin and optional nativeMessaging/disclosure assertions remain checked.

Windows 10.0.26300 results:

| Browser | Executed evidence | Limit |
| --- | --- | --- |
| Chrome 159.0.8154.113 | Final integrated driver: 101/101 rendered and 8/8 native unpacked assertions passed in run `bfde8535cbf04e42a2cf7160a98db3bf`. Actual updated loaded-extension test also passed 1/1 in run `32699e14961f458289cd337a51b1340e`. | No live OAuth, provider meeting or Store upgrade. |
| Edge 160.0.4443.35 | Final integrated driver: 101/101 rendered and 8/8 native unpacked assertions passed in the same `bfde8535cbf04e42a2cf7160a98db3bf` run. The delivered build also passed 8/8 native checks in run `5c25b29ec32f4dc58d1bc5cdc37b9d1f`. Exact worker hash matches above. | No Edge PWA/provider certification. |

Native assertions exercise legacy archive loading, preferences, recovery, source
deletion, marker replay protection and native tab discard metadata. Rendered fixtures
exercise five surfaces and theme behavior; screenshots establish bounded layout/focus
evidence, not comprehensive final contrast or live capture.

The initial full Windows run `f3779cecd927460fb356852a01495b31` is retained:
597 tests, 593 passed and 4 failed. Failures were the historical version assertion,
Chrome surface shutdown, unpacked-load timeout, and one documentation-routing result.
The full run must not be represented as passing. All four failed cases subsequently
passed targeted retests: administrator suite 16/16 (`66ad250dfd4c4dcd9f982e1bcd3f6978`),
actual loaded test 1/1 (`32699e14961f458289cd337a51b1340e`), and the Chrome advanced
rendered case plus documentation routing 2/2 (`b8be6bc92732492aa4b0a101de4d0f1d`).
These later passes do not erase the initial full-run result. Final integration CI
is recorded with [PR #272](https://github.com/Mr-GraphnStaff/better-captionkeep/pull/272).

QA-driver defect #273 / Azure 455 records the 15-second default applied to an entire
multi-step native fixture and Windows Edge compatibility relaunch. Native startup
and the complete fixture now have bounded 60/120-second budgets. Only Windows
`msedge.exe` receives the compatibility-relaunch flag recommended in
[Microsoft's Playwright issue](https://github.com/microsoft/playwright/issues/36292#issuecomment-3010395541).
Other command budgets, exact origin/runtime identity, all eight assertions, exception
checks, sandbox controls and cleanup checks remain intact. No registry, service,
parent environment or usual browser profile was changed. Fifteen startup/cleanup
regressions passed in run `50e883ec4a4145b295b8a24ad8848411`.

## Review build and remaining acceptance

The local review build is `Dev/maintenance-6.0.4` in the approved project root.
All 116 files were copied with before/after SHA-256 equality and checked against the
shipping boundary. The sibling `Dev/maintenance-6.0.4-verification.json` contains its
inventory. Existing Development files and the frozen 6.0.3 distribution were preserved.
`working/` is excluded from source staging and extension packaging.

Remaining live checks: native permission prompt expiry/retry/cancel, signed-in OAuth,
authorized synthetic Teams transcript selection/import/viewer/history/provenance,
regular Edge and Edge PWA panel-refusal recovery, and required browser/provider
certifications. A test account and synthetic meeting are needed. Underlying runtime
defects remain open until these named checks are recorded. Store-installed upgrade,
candidate freeze, unchanged window and publication retain their separate gates.

The existing root build dependency audit reports three moderate findings and no
high-threshold failure; #253 remains open. This work does not claim a vulnerability-free
dependency graph or resolve unrelated backlog items.
