# Better CaptionKeep 6.0.4 maintenance

Development source and review build. Publication requires its own frozen identity,
acceptance and protected promotion; the 6.0.3 exception is not inherited.

<!-- captionkeep-6.0.4-status:start -->
> **6.0.4 delivery status:** 6.0.4 is development on `dev`. Candidate frozen: no.
> Live provider certification outstanding: chrome, edge, brave, firefox, opera.
> Open release gates: fullScopeAcceptance, accessibilityAndFailureUat, artworkApproved, unchangedWindow, storeApproval, publicParity, installedUpgrade. Azure Boards epic: **#395**.
> This development record does not change prior publication records or inherit prior owner exceptions.
<!-- captionkeep-6.0.4-status:end -->

## Corrections

- #218 / Azure Bug 393: delayed Microsoft 365 permission approval reports an expired
  intent and offers a fresh Connect action. Cancel sign-in retires pending work;
  late authentication or token refresh cannot restore a canceled session.
- #255 / Azure Bug 414: a successful empty transcript lookup reports no returned
  transcript and suggests checking account and meeting selection. Malformed
  transcript responses receive a separate error. Existing permission/authentication
  errors remain distinct.
- #267 / Azure Bug 452: when Chromium refuses a side panel, Live Workspace opens
  in a separate extension tab and preserves the originating meeting tab.

The fixed signed Administrator Setup remains version 6.0.3. This maintenance
extension does not rebuild or replace that installer, frozen 6.0.3 packages or tags.

## Observable acceptance

Expired unstarted permission intents never launch OAuth. A fresh Connect gesture
can retry; Cancel remains reachable while connecting and stale completion cannot
overwrite the current status. Empty/malformed/denied Graph results remain distinct.
Panel success keeps the panel behavior; panel refusal opens a usable workspace tab;
failure of the fallback reaches the existing error display.

Source/synthetic regressions and independent review are separate from actual native
permission prompts, signed-in transcript import, Edge PWA recovery, Store upgrades
and five-browser live-provider certification. Keep defects open until their named
live acceptance is recorded. No real meeting data is used by synthetic tests.
