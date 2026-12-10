---
title: Follow YouTube channels
summary: Choose where YouTube videos land, then follow channels from a Channels library so new videos download on their own.
audience: admin
routes: ["/settings?tab=youtube", "/subscriptions", "/channel/*"]
---

YouTube is the one thing Stream fetches itself. Videos land in a folder,
a folder per channel, and a **Channels** library reads them like any other.

1. Open [Settings › YouTube](/settings?tab=youtube).
2. Under **Download folder**, set the folder videos should land in. It
   must be one Stream can write to: on fog, the YouTube folder fog mounts
   at `/media/youtube`; without fog, a folder you mounted into Stream's
   containers without making it read-only.
3. Add a **Channels** library that reads the same folder
   ([Add a library](add-a-library.md)).
4. Follow a channel from the Channels library's page. New videos are
   checked for and downloaded from then on. **Following** in Settings ›
   YouTube lists every channel followed.

Also in Settings › YouTube:

- **SponsorBlock**: the community's marks for sponsor reads and the like.
  Each profile chooses what to skip in
  [Settings › Viewing](/settings?tab=viewing).
- **End screen**: what to watch next, laid over a video's last frame when
  nothing is queued after it.

To stop fetching, set the download folder to **Don't download from
YouTube**.
