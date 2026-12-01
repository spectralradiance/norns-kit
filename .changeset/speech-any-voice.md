---
'@norn-apps/speech': minor
---

The Speaker takes any voice type with a `lang`, given an engine for it
(`new Speaker<Segment, KokoroVoice>({ engine })`), and passes the next segment to the engine's
optional `prepare` while one is spoken, so an engine that makes audio first has no gap.
Web Speech remains the default, so existing code is unchanged.
