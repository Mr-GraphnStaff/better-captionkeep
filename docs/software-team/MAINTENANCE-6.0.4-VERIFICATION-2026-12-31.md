# 6.0.4 maintenance implementation and verification

Final revision: r2. PR review of the first build found that the tab fallback also
needed an originating-source binding and its own Close behavior. R2 corrects both
and passes the complete rendered journey described below. The first build and its
results are retained as historical evidence; use the r2 review build.

December 31, 2026. Recommendation: Development build ready for the named live
acceptance below. This is not a Store release, a frozen candidate, or full provider
certification. All 6.0.4 release gates remain false; no 6.0.3 exception is inherited.

## Delivered source

| Defect | Correction | Evidence |
| --- | --- | --- |
| #218 / Azure 393 | `popup.js::requestMicrosoft365HostAccess` and connection handlers consume explicit worker outcomes; `service_worker.js` serializes permission intent and connection state. Connector authentication generations and queued storage prevent a canceled OAuth/refresh completion restoring credentials. | 50 focused runtime cases independently executed by QA; security source review approved the four runtime files. |
| #255 / Azure 414 | `graphTranscriptConnector.js::listTranscripts` distinguishes malformed collections from a valid empty response; `popup.js::graphErrorMessage` gives truthful account/meeting guidance without claiming Microsoft is still processing. | Empty, malformed, denied and authentication cases remain distinct in connector and UI tests. |
| #267 / Azure 452 | `browserCompat.js::openWorkspace` binds the fallback to its source tab and exact URL fingerprint. `sidepanel.js` revalidates that source before and after context reads. Close verifies/removes its own tab; archive-only fallback never follows an active tab. Capture Moment verifies visibility in the source window. | Independent nonbrowser regressions and complete rendered source/Close/closed-source journeys pass. Actual Edge PWA/provider acceptance is still open. |

Initial runtime source commit: `a916733`; final r2 integration is recorded in PR #272.
The reviewed and tested service worker SHA-256 is
`9b51be346b6c3ca1f0e80ecacbda0992182c2f954637a508a8e52aa80f492134`.
R2 adds the source-bound workspace flow. Independently reviewed source SHA-256:

```text
browserCompat.js 2586442ae42d989e1d34517645eff2c055853f139597809fab31fe8cd1ae1d74
sidepanel.js     d0a4845ce91f5ad4072831627c2f7104a9d526504cd571004eeb054bab5e63e2
popup.js         9dbd4933e2e956d0d1d1d61644b4f9cf8a08aece6a4e8ac34bb6c0bbb0a19bc4
```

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

Independent QA ran the initial runtime suites: **50 passed, 0 failed, 0 skipped**.
For r2, independent QA ran the workspace and Graph permission/connector regressions:
**75 passed, 0 failed, 0 skipped**, run `3b4cead0f7bc47578c1730ed4d380989`.
Independent QA also executed the new rendered fallback test: **1 passed, 0 failed,
0 skipped**, run `62d031d3d57d42db925e377b8f9fbdca`. Its completion receipt records
four owned descendants at that instant; later browser-process inspection found none
referencing that run. The receipt is retained. The separate final two-browser run
`0debad022ecf42d4b4de665c56a16f2d` completed with zero remaining owned processes.
The administrator contract suite passed 16/16 after replacing a historical fixed
version assertion with exact package/manifest/metadata parity. The signed installer
download pin and optional nativeMessaging/disclosure assertions remain checked.

Windows 10.0.26300 results:

| Browser | Executed evidence | Limit |
| --- | --- | --- |
| Chrome 159.0.8154.113 | R2 final integrated driver: **105/105 rendered and 8/8 native unpacked assertions** passed in run `0debad022ecf42d4b4de665c56a16f2d`. Actual updated loaded-extension test also passed 1/1 in run `32699e14961f458289cd337a51b1340e`. | No live OAuth, provider meeting or Store upgrade. |
| Edge 160.0.4443.35 | R2 final integrated driver: **105/105 rendered and 8/8 native unpacked assertions** passed in the same `0debad022ecf42d4b4de665c56a16f2d` run. Exact worker and source hashes match above. | No Edge PWA/provider certification. |

Native assertions exercise legacy archive loading, preferences, recovery, source
deletion, marker replay protection and native tab discard metadata. Rendered fixtures
exercise five surfaces and theme behavior; screenshots establish bounded layout/focus
evidence, not comprehensive final contrast or live capture.

The four added r2 rendered checks call the actual compatibility helper under synthetic
panel refusal, navigate to its generated URL, and exercise the actual workspace DOM
and handlers. They verify visible originating title/caption while the workspace is
active, Close removing only that workspace with the source still open, and the live
view clearing after source closure without following a decoy. These are coupled
rendered fixtures, not actual Teams content-script or native panel-refusal tests.
The first build's 101/8-per-browser result in `bfde8535cbf04e42a2cf7160a98db3bf` remains
historical and did not establish this complete flow.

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

CodeQL annotated a test-only negative hostname-substring assertion. It was replaced
with stronger exact parsed URL origin/path/query/value assertions, without changing
runtime validation, dismissing the alert or adding a suppression. The eight affected
browser-platform tests passed; fresh hosted CodeQL remains part of final PR acceptance.

## Review build and remaining acceptance

The final local review build is `Dev/maintenance-6.0.4-r2` in the approved project root.
All 116 files were copied with before/after SHA-256 equality and checked against the
shipping boundary. The sibling `Dev/maintenance-6.0.4-r2-verification.json` contains its
inventory. The first build, existing Development files and frozen 6.0.3 distribution
were preserved; the r1 verification file marks it superseded.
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
