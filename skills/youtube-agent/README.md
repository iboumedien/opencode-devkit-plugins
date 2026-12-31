# youtube-agent (OpenCode skill)

OpenCode-compatible port of [jakeschincariol/youtube-agent-skill](https://github.com/jakeschincariol/youtube-agent-skill) by Jake Schincariol (MIT).

> New here? Read **[QUICK-GUIDE.md](QUICK-GUIDE.md)** for trigger examples, tool commands, inputs and troubleshooting.

The original Claude pack ships eleven separate skills. OpenCode exposes this port as **one skill**, `youtube-agent`, with the eleven workflows as reference files and the six Python tools preserved:

```text
youtube-agent/
├── SKILL.md                  # router + shared rules + voice-profile and publish gate
├── QUICK-GUIDE.md            # quick start, triggers, tool cheat sheet, troubleshooting
├── references/
│   ├── yt-script.md          # script + scored hooks
│   ├── yt-package.md         # title + thumbnail linting
│   ├── yt-edit.md            # edit decision list from transcript
│   ├── yt-comment.md         # comment triage + replies
│   ├── yt-plan.md            # weekly/content plan
│   ├── yt-viral.md           # niche outliers by channel median
│   ├── yt-retention.md       # retention CSV analysis
│   ├── yt-shorts.md          # Shorts inside long videos
│   ├── yt-seo.md             # description, tags, queries
│   ├── yt-chapters.md        # validated chapters
│   └── yt-audit.md           # whole-channel audit to one fix
├── scripts/
│   ├── yt-script/{hookscore.py,hooks.json}
│   ├── yt-package/title.py
│   ├── yt-edit/deadair.py
│   ├── yt-chapters/chapters.py
│   ├── yt-retention/retention.py
│   └── yt-viral/swipe.py
├── assets/voice.md           # template for ~/.config/opencode/youtube/voice.md
└── LICENSE                   # MIT (original author)
```

## Install / location

Installed globally for OpenCode at:

```text
~/.config/opencode/skills/youtube-agent/   (Windows: C:\Users\<you>\.config\opencode\skills\youtube-agent\)
```

OpenCode discovers it automatically. Mention `@youtube-agent` or ask any YouTube-related question to trigger it.

## Voice profile

Copy `assets/voice.md` to `~/.config/opencode/youtube/voice.md` (Windows: `C:\Users\<you>\.config\opencode\youtube\voice.md`) and fill it in, or ask the agent to infer it from three of your own videos.

## Notes

- Scripts need Python 3 only (standard library). On Windows use `python` or `py -3` if `python3` is unavailable.
- Nothing publishes to YouTube; every workflow ends with the gate question: **Ship it, or change it?**
- Differences from the original: workflows are routed through one `SKILL.md` and `references/yt-*.md`, paths are relative to the skill base directory, the voice profile defaults to the OpenCode config folder (falling back to `~/.claude/youtube/voice.md`), and `swipe.py` reads UTF-8 JSON with optional BOM on Windows.
