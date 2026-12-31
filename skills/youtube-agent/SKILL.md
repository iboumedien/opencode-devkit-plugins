---
name: youtube-agent
description: >-
  Run a YouTube channel end to end: write video scripts and score hooks off 21
  formulas, lint title + thumbnail pairings, turn transcripts into edit decision
  lists, triage comments and draft replies in the creator's voice, plan a week
  of uploads, read audience-retention exports, find Shorts inside long videos,
  write descriptions/tags/chapters, research viral outliers by channel-relative
  multiple, and audit a whole channel down to one priority fix. Use whenever
  the user mentions YouTube videos, Shorts, hooks, titles, thumbnails, CTR,
  retention, comments, chapters, timestamps, descriptions, tags, SEO, content
  calendars, channel growth, virality or competitor research, or wants to
  script, package, edit, repurpose or audit a YouTube video, even if they do
  not name this skill.
license: MIT
compatibility: Python 3 (standard library only)
---

# YouTube Agent

An OpenCode port of Jake Schincariol's `youtube-agent-skill`: eleven YouTube workflows backed by six dependency-free Python tools. In OpenCode this pack is exposed as **one skill**. Route the user's request to the right workflow below, read only the reference file(s) needed, and run the bundled tool(s) when the workflow calls for them.

**Never publish anything for the user.** These workflows write scripts, titles, plans, reports and replies. The user uploads, schedules and posts. Every output ends with a copyable block and the question: **Ship it, or change it?**

## Shared rules (apply to every workflow)

- **Voice profile first.** Read `~/.config/opencode/youtube/voice.md` if it exists. On Windows that is `C:\Users\<name>\.config\opencode\youtube\voice.md`; if absent but `~/.claude/youtube/voice.md` exists, read that instead. It records who the creator is talking to, how they actually talk, words they never use, what they will not claim, and their format. If no voice profile exists, ask for **three of their own videos** (transcripts or links), infer the voice, and write `~/.config/opencode/youtube/voice.md` from `assets/voice.md` before writing in their voice. A script in the wrong voice is unreadable on camera.
- **Never invent a number, result, source, date, or quote.** If a figure would strengthen the work and you do not have it, ask for it or write the line without it.
- **Read, do not scrape.** For research use public listings only. Never log in as the user, touch their credentials, or pretend to have insider access.
- **Ask for missing inputs.** If a tool needs a file the user has not supplied (transcript, retention CSV, collected JSON, three videos), ask for it or explain how to export/collect it. Do not guess timings, analytics, or view counts.
- **Paths and Python.** All paths below are relative to the folder containing this `SKILL.md` (the skill base directory). Run scripts with `python3 <path>`; on Windows use `python <path>` or `py -3 <path>` if `python3` is unavailable. The scripts use only the Python 3 standard library.
- **Tools are heuristics, not verdicts.** Hook scores and title-lint scores are useful signals; present them as signals, never as promises of virality or click-through.
- **Be specific and honest, like the original pack.** One best fix beats twenty vague ones. Name the single biggest leak/fix, show real tool output, and say when the problem is packaging rather than the video itself.

## Routing table

Pick the workflow that matches the request and read its reference before acting. If several apply (for example a full channel audit), follow the primary workflow and pull in the others only where it directs you.

| Workflow | Use it for | Read this reference | Bundled tool(s) |
| --- | --- | --- | --- |
| `yt-script` | Video script from an idea, hooks, opening first 15 seconds, "what should I say" | `references/yt-script.md` | `scripts/yt-script/hookscore.py`, `scripts/yt-script/hooks.json` |
| `yt-package` | Title + thumbnail as one pairing, CTR/packaging, renaming an existing video | `references/yt-package.md` | `scripts/yt-package/title.py` |
| `yt-edit` | Transcript into an edit decision list: dead air, filler cues, retakes, timecodes | `references/yt-edit.md` | `scripts/yt-edit/deadair.py` |
| `yt-comment` | Triage comments into four piles and draft replies in the creator's voice | `references/yt-comment.md` | — |
| `yt-plan` | Week/month upload plan sized to the creator's real capacity | `references/yt-plan.md` | — |
| `yt-viral` | What works in a niche; rank outliers by multiple over each channel's own median | `references/yt-viral.md` | `scripts/yt-viral/swipe.py` |
| `yt-retention` | Audience-retention CSV/export: hook leak, cliffs, slide, and what to change | `references/yt-retention.md` | `scripts/yt-retention/retention.py` |
| `yt-shorts` | Find the Shorts already inside a long video and write each one | `references/yt-shorts.md` | `scripts/yt-script/hookscore.py` |
| `yt-seo` | Description, tags that matter, and the search queries the video should win | `references/yt-seo.md` | — |
| `yt-chapters` | Chapters/timestamps validated against YouTube's own rendering rules | `references/yt-chapters.md` | `scripts/yt-chapters/chapters.py` |
| `yt-audit` | Whole-channel audit ending in ONE priority fix | `references/yt-audit.md` | `scripts/yt-package/title.py`, `scripts/yt-script/hookscore.py` |

## Working method

1. **Identify the workflow.** If the request clearly matches one row above, use it. For "what should I fix on my channel / why isn't it growing / review my videos", use `yt-audit`. If the user gives a broad YouTube goal with no artifact, ask one short disambiguating question before choosing.
2. **Apply the shared rules.** Load the voice profile (create it from `assets/voice.md` if missing) and check that the inputs the workflow needs are present.
3. **Read only the matching reference file** and follow it. Run any bundled tools it requires, inspect the actual output, and use that output in the answer (for example `hookscore.py` before recommending a hook, `title.py` before recommending a title, `retention.py` before diagnosing retention).
4. **Deliver the workflow's artifact**, beat by beat or item by item, ending with a copyable block and the gate question: **Ship it, or change it?**

## Tool quick reference

```bash
python3 scripts/yt-script/hookscore.py --hook "one line"          # 5-property hook panel
python3 scripts/yt-script/hookscore.py hooks.txt                  # rank hook options
python3 scripts/yt-package/title.py --title "..." --thumb "..."   # title + thumbnail linter
python3 scripts/yt-edit/deadair.py transcript.srt                 # edit decision list
python3 scripts/yt-chapters/chapters.py transcript.srt            # validated chapters
python3 scripts/yt-retention/retention.py retention.csv           # where they left, and why
python3 scripts/yt-viral/swipe.py collected.json --min 2.0        # outliers by own-channel multiple
```

## Voice profile template

The template lives at `assets/voice.md`. Tell the user to copy it to `~/.config/opencode/youtube/voice.md` (Windows: `C:\Users\<you>\.config\opencode\youtube\voice.md`) and fill it in, or ask for three of their own videos and write the profile from them. Every workflow reads that file.

## Provenance and limits

Port of [jakeschincariol/youtube-agent-skill](https://github.com/jakeschincariol/youtube-agent-skill) (MIT, author Jake Schincariol). The original ships eleven Claude skills; this OpenCode adaptation keeps all workflows, scripts, templates and license, and routes them through one skill. Nothing here publishes to YouTube: every output ends with the gate question.
