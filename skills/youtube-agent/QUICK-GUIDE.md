# YouTube Agent — Quick Guide

A practical cheat sheet for the `youtube-agent` OpenCode skill (port of [jakeschincariol/youtube-agent-skill](https://github.com/jakeschincariol/youtube-agent-skill)).

- **Skill ID:** `youtube-agent`
- **Location:** `~/.config/opencode/skills/youtube-agent/` (Windows: `C:\Users\<you>\.config\opencode\skills\youtube-agent\`)
- **Requires:** Python 3 only (standard library; no `pip install`)
- **Never publishes:** all outputs end with a copyable block and the question **Ship it, or change it?**

---

## 1. First-time setup (2 minutes)

1. Create your voice profile at `~/.config/opencode/youtube/voice.md` (Windows: `C:\Users\<you>\.config\opencode\youtube\voice.md`).
2. Start from `assets/voice.md` in this folder, or simply give the agent **three of your own videos** and ask it to write the profile for you.

The voice profile covers: who you talk to, how you actually talk, words you never use, what you will not claim, and your video format. Every workflow reads it.

---

## 2. How to trigger it

Just describe your YouTube task in normal language; no slash command is required. You can also mention `@youtube-agent` explicitly.

| You want to… | Say something like… | Workflow |
| --- | --- | --- |
| Write a video script or hook | "Write a YouTube script about…" / "Give me hooks for…" / "What should I say in the first 15 seconds?" | `yt-script` |
| Improve title + thumbnail | "Give me title ideas" / "Write thumbnail text" / "My CTR is bad" / "Repackage this video" | `yt-package` |
| Tighten a recording | "Cut the dead air" / "Make an edit list from this transcript" / "I rambled" | `yt-edit` |
| Handle comments | "Reply to these comments" / "Triage my comment section" / "What should I pin?" | `yt-comment` |
| Plan uploads | "Plan my week" / "Content calendar" / "What should I post next?" | `yt-plan` |
| Research a niche | "What's working in my niche?" / "Find viral videos in my niche" / "Why did this blow up?" | `yt-viral` |
| Read retention | "Why do people stop watching?" / "Analyze my retention CSV" / "Fix my pacing" | `yt-retention` |
| Cut Shorts from a long video | "Find Shorts in this video" / "Clip this transcript" / "Repurpose this video" | `yt-shorts` |
| Write description / tags / SEO | "Write my description" / "Tags for this video" / "Help this video get found" | `yt-seo` |
| Add chapters / timestamps | "Add chapters" / "Make timestamps" / "Break this video into sections" | `yt-chapters` |
| Audit the whole channel | "Audit my channel" / "Why isn't my channel growing?" / "Review my videos" | `yt-audit` |

If you give a broad goal ("help me grow on YouTube"), the agent asks one short question to pick the right workflow.

---

## 3. What to provide for best results

| Workflow | Useful inputs |
| --- | --- |
| `yt-script` | Topic/idea, audience, desired length, any real numbers or examples you have |
| `yt-package` | Current title, thumbnail text, video premise; the script or transcript if available |
| `yt-edit` | Transcript file in `.srt`, `.vtt`, or Whisper `.json` |
| `yt-comment` | Pasted comments/thread or exported comments |
| `yt-plan` | Hours available this week, what is already half-made, best posting day from analytics |
| `yt-viral` | At least 4 videos per channel (JSON list: channel, title, views, url, duration) |
| `yt-retention` | Audience-retention CSV from YouTube Studio (optionally the transcript too) |
| `yt-shorts` | Full video transcript with timestamps |
| `yt-seo` | Video topic/transcript, the three queries you want to win |
| `yt-chapters` | Transcript with timestamps (`.srt`, `.vtt`, Whisper `.json`) |
| `yt-audit` | Channel URL or last 10 titles + thumbnails, first 15 seconds of recent videos, upload rhythm, retention export if available |

The agent will not guess missing timings, view counts or analytics: it asks for the file or explains how to export/collect it.

---

## 4. Tool cheat sheet

Run from this skill folder (or pass the full script path). On Windows, use `python` or `py -3` if `python3` is not available.

```bash
# Score one hook or rank a hooks file (5 properties + formula match)
python3 scripts/yt-script/hookscore.py --hook "97% of people quit before video 30. Here is what the other 3% do differently."
python3 scripts/yt-script/hookscore.py hooks.txt

# Lint a title + thumbnail as one pairing
python3 scripts/yt-package/title.py --title "How I Grew From 400 to 200,000 Subscribers in 7 Months" --thumb "7 MONTHS"
python3 scripts/yt-package/title.py titles.txt

# Edit decision list: dead air, filler cues, retakes
python3 scripts/yt-edit/deadair.py transcript.srt
python3 scripts/yt-edit/deadair.py transcript.srt --floor 0.35 --json

# Chapters validated against YouTube's rules (00:00 start, 3+, 10s min each)
python3 scripts/yt-chapters/chapters.py transcript.srt --target 8

# Retention: hook leak, cliffs, slide (add --transcript to see what was said)
python3 scripts/yt-retention/retention.py retention.csv --duration 600
python3 scripts/yt-retention/retention.py retention.csv --transcript transcript.srt

# Rank collected videos by multiple over their own channel's median
python3 scripts/yt-viral/swipe.py collected.json --min 2.0
```

`collected.json` format:

```json
[{"channel":"Alpha","title":"7 Hacks That Grew My Channel","views":120000,"url":"https://youtube.com/watch?v=...","duration":600}]
```

At least 4 videos per channel are required for a median; thinner channels are skipped and reported.

---

## 5. Example prompts

```text
Write a 8-minute YouTube script for beginner developers about why their side projects never ship.
Give me 5 hooks scored with hookscore, then the full script beat by beat with [ON SCREEN] notes.

Here are 10 title ideas and my thumbnail text "SHIP IT". Lint the pairing and keep the best 2.

My retention export is attached as retention.csv (10 min video) and transcript.srt.
Why do people leave and what should I change first?

Find the 5 best Shorts inside transcript.srt and write a new first line + on-screen text for each.

Plan next week: I have 6 hours, already recorded one interview, and my audience is most active on Thursday.

Audit my channel from these 10 recent titles, thumbnails, and the first 15 seconds of my 3 newest videos.
End with ONE fix to do this week.
```

---

## 6. Rules the agent follows

- **Voice first:** reads/crafts `~/.config/opencode/youtube/voice.md` before writing in your voice.
- **No invented facts:** numbers, results, sources, dates and quotes must come from you or be omitted.
- **Public data only:** research reads public listings; it never logs in as you or touches credentials.
- **Heuristics are labelled as heuristics:** hook scores and title lint scores are signals, not promises.
- **One priority fix:** audits and retention reports name the biggest lever, not twenty vague tips.
- **No publishing:** it writes; you upload, schedule and post.

---

## 7. Files map

```text
youtube-agent/
├── SKILL.md                  # OpenCode entry point (router + shared rules)
├── README.md                 # package overview
├── QUICK-GUIDE.md            # this file
├── assets/voice.md           # voice profile template
├── references/yt-*.md        # 11 workflow guides
├── scripts/yt-*/             # 6 Python tools + hooks.json
└── LICENSE                   # MIT (original author)
```

---

## 8. Troubleshooting

- **Skill doesn't trigger:** mention `@youtube-agent` or say "use the youtube-agent skill".
- **Python not found:** try `python scripts/...` or `py -3 scripts/...` instead of `python3`.
- **Agent asks for a voice profile:** copy `assets/voice.md` to `~/.config/opencode/youtube/voice.md`, or paste three of your video transcripts.
- **Transcript missing:** generate `.srt`/`.vtt` with Whisper/faster-whisper, or download YouTube's auto-captions from an unlisted upload.
- **Retention CSV missing:** YouTube Studio → video → Analytics → Engagement → audience-retention chart → download icon → "Audience retention".
- **`swipe.py` says channel skipped:** fewer than 4 videos were collected for that channel; add more so the median is meaningful.
