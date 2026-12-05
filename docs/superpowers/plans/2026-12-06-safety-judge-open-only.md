# Safety judge only while open — implementation plan

**Goal:** Implement Nastya's correction relayed in `D:/Project/GPT JARVIS/knowledge/claude-to-codex-judge-only-while-open-2026-12-06.md`. Ordinary chat never calls the judge; existing assistant-contact detection opens an episode atomically with the saved pair. Existing guardrails, exports and recovery stay.

**Architecture:** Keep an integrity-protected open bit in the conversation metadata already fetched by the context builder. A state-table trigger maintains it, and a conversation trigger prevents client edits from changing it. Thus normal turns need no extra state query. Only an open hint loads the private snapshot; the runtime additionally rejects normal snapshots before model dispatch. An owner-scoped atomic contact opener handles normal-state revisions without a pre-save state read and keeps the originating user message of the saved contact-bearing reply as evidence. Contacts in a clear turn may reopen the saved episode atomically; no user-text triggers are added.

**Constraints:** Draft/OFF; no paid calls, keys, deployment, merge or export wording changes. Reuse passive contact detector, including its known standalone103/112 false positives; absence of contacts means no opening. Preserve immutable ownership, CAS, latest-user fences, cancel/retry and quota recovery. The source reference is the user message paired with the contact-bearing reply, not an assistant quote passed as user evidence.

- [ ] RED→GREEN runtime: disabled/normal never dispatch judge; open dispatches, failures preserve context.
- [ ] RED→GREEN SQL: atomic contact opening, hint integrity, revision after prior clear, current-source/owner/cancel/idempotence, concurrent state preservation.
- [ ] Wire normal legacy saver and contact opener; reuse existing bounded idempotent retry/fallback without another generation or quota reservation.
- [ ] Adapt synthetic handler fixture and DB cases to opening by assistant contacts. Assert normal zero extra state RPC and zero judge; open every turn; clear returns to silence; own/other chats; plain103/embedded numbers; no contacts remains normal.
- [ ] Update operational cost/limitations documentation, preserve earlier paid results as historical evidence of a rejected all-turn preflight design. Use measured judge costs as estimates, not price guarantees.
- [ ] Free focused/offline/typecheck/isolated SQL CI, fresh independent review of changed path, update Draft406 and final report. No release.
