# SDD ledger — plan: docs/superpowers/plans/2026-11-30-ui-loading-picker.md

Approved short design and audit: user replied «да» to fixing the picker and calm loading. Inline implementation continues the established workflow. Existing isolated worktree reused; branch codex/ui-loading-picker-20261130 starts at origin/main a1d3a97. Pricing commits preserved on their own branch; other worktrees and audit artifacts untouched.

Pre-flight: no shared task interfaces. Both tasks meet in the browser fixture only; product props remain stable. Ruling: preserve native details rather than replace with custom select — fixes narrow root causes, avoids unrelated redesign; cost: native scrollbar appearance remains platform-dependent.

Baseline: full offline3458/3458 PASS (1912shared+60frontend+522TS scripts+964JS scripts), exit0. The previous 127.0.0.1 diagnostic could not connect; a loopback-only localhost Vite server on5186 now answers HTTP200. No network configuration changed.

Ruling: bundled Bash sdd-workspace helper exits1 without creating a ledger on this Windows host; persistent manual ledger here is the fallback — no silent reset/re-run of work; cost: helper-generated task briefs unavailable, plan checked directly.

Task1: complete. Browser RED5/11 (scrollbar-focus, nested wheel, two boundaries, outside pointer)→GREEN11/11 using actual components/DOM. Manual native scrollbar arrow remained open and advanced list20.8px; native wheel then advanced list760px, still open. Full offline3458/3458 PASS, exit0. Nearest nested scrollable owns wheel at its edges; keyboard exit checked after native focus movement, pointer outside captured independently of focus. Empty/one/100 choices, Escape, last selection, textarea, ordinary background scrolling covered. No backend traffic. Physical mobile acceptance pending.
