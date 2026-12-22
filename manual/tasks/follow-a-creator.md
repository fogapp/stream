---
title: Follow a creator
summary: Add a person, not a channel, and Stream works out who they are, their channels and where else to find them.
audience: admin
routes: ["/creators", "/creator/*"]
---

A channel is one place; a **creator** is a person, whichever channels
they're on.

1. Open [Creators](/creators) and choose **Add creator**.
2. Type their name, or paste a link to their YouTube channel.
3. Pick who it is. Someone marked **Channel only** isn't on Wikidata, so
   their page starts with just that channel.

Stream then looks them up, which takes about half a minute. Their page shows who they are, the names they go by, their own
channels, links to everywhere else they are, and articles about them.

Then choose **Scan now** on their page to search YouTube for them. The first
time can take half an hour, and what's found shows up as it's found: their
channels, clip channels, guest appearances and whole streams.

- **Watch** is what's in your library already, and what everyone else
  sees of them.
- **Found** is everything they're in, each with the reason it's there. Hover
  a picture to select it, then **Download** it or **Ignore** it.
- **Full streams** are kept apart: anything three hours or longer.
- **Channels** groups where they were found. **Included** channels are
  downloaded from as they post: you choose how far back to start, and see
  how much that is first. **Ask me** leaves each video to you, and
  **Ignored** hides the channel and what's on it. Their own channels start
  included.
- **Ignored** holds what you set aside, in case you change your mind.

Full streams, Shorts and anything Stream isn't sure about are only
downloaded if you pick them. **Edit** has a switch for Shorts, and how much
disk their videos may take: 100 GB to start with. When it's full, videos
somebody finished longest ago are deleted to make room. Ones nobody has
finished never are; new downloads wait instead, and the page says so.

## How often it scans

Stream scans when you choose **Scan now**, on a creator's page or for
everyone on [Creators](/creators). A scan makes many requests, and YouTube
can turn away an address that asks too often, which would stop your other
YouTube downloads too.

To have it done for you, turn on **Scan automatically** in
[Settings › YouTube](/settings?tab=youtube). Stream then checks each channel
about as often as it posts, from hourly to once a week, searches YouTube
between once a day and once a week, and looks up who they are again once a
month. Turn it off at any time: a scan that's already
running finishes, and downloads you've asked for still come. Channels you
follow yourself are checked either way.

Either way, Stream asks a little at a time, however many creators you have.
If YouTube asks it to slow down, scans, checks and downloads all wait, for an
hour the first time, and carry on by themselves. The creator's page and
Settings say until when, and so does Activity.

A correction to someone's names or channels counts from the next scan.

## Tell it when it's wrong

Choose **Bad match** from a video's menu, from a selection, or under the
video while you watch it, and say what's wrong. "Not them" and "not my kind
of thing" teach Stream different things, so pick the one that fits. If
Stream downloaded the file, it's deleted straight away; **Undo** downloads
it again. A file you put there yourself is never touched.

At the top of the page Stream asks about a few videos it isn't sure of.
**Yes** or **No** on those teaches it the most. After a handful it starts to
set similar videos aside by itself: they're under **Ignored**, and
**Bring back** tells it that it was wrong. The **Learning** tab shows how
often it has been right, and lets you undo anything you've said.

## Listening for them

If your household has think, Stream learns what a creator sounds like once
three of their own videos are in your library. Then, after a scan, it listens
to a few videos it isn't sure they're in. One it hears them in says **Sounds like
them**; one it doesn't is left for you to decide. The **Learning** tab says
how that's going. Nothing it listens to is kept, and the listening is done
by your own machines.

## When several channels have the same moment

Editors often cut the same bit of the same stream. When titles and dates
look alike, the tile says **Looks like the same moment as** and names the
others, and Stream downloads only one of them by itself. If you have two,
it listens to both: the ones that match say **Same moment as**, and only one
shows up to watch. No file is deleted for it.

To choose whose cut is kept, press the star on their channel under
**Channels**. You can still **Download** any of the others.

## Where downloads go

Downloads go to the folder set in [Settings › YouTube](/settings?tab=youtube).

Everything on the **About** tab says where it came from. If something's wrong, choose
**Correct** or **Not right, hide it** from its menu, or **Add** what's
missing. Looking them up again never undoes what you changed.

Articles come from web search, which needs a SearXNG address in
[Settings › Integrations](/settings?tab=integrations). Its JSON format has
to be turned on, under `search.formats` in SearXNG's own settings.
