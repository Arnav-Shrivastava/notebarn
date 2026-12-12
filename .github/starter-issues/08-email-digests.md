---
title: "A digest of what your follows found, without a server"
labels: ["help wanted", "enhancement"]
---

Notebarn follows authors, venues and searches and lists new papers in the app. Email digests were left out because they would need a server holding a copy of what each person follows, which Notebarn does not have and will not add.

A design that keeps to that is welcome. For example: a button that writes the new items since the last digest to an HTML or `.eml` file the person can send to themselves, or a weekly summary notification from the app.

**Rules:** no server of ours, no account, no new network request, nothing sent anywhere without the person doing it. The ideas documents for other left-out features ([docs/contributing-ideas-phase7.md](https://github.com/Arnav-Shrivastava/notebarn/blob/main/docs/contributing-ideas-phase7.md), [docs/contributing-ideas-phase8.md](https://github.com/Arnav-Shrivastava/notebarn/blob/main/docs/contributing-ideas-phase8.md)) show the level of detail expected: please write your design in the issue before coding.

**Where to look:** `apps/desktop/src/components/discovery/` and `apps/desktop/src/components/feed/`.
