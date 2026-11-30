import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

const screen = await readFile(
  new URL("../../../../src/components/screens/MemoryScreen.tsx", import.meta.url),
  "utf8",
);

describe("MemoryScreen legacy visibility", () => {
  it("uses an explicit profile capability instead of account age", () => {
    assert.match(screen, /isLegacyMemoryCompatibilityEnabled\(profile\)/u);
    assert.doesNotMatch(screen, /MEMORY_V3_VIEWER_LAUNCH_CUTOFF|user\.created_at/u);
  });

  it("does not query or render legacy memory without compatibility", () => {
    assert.match(
      screen,
      /capabilities\.showAccountWideMemory && showLegacyCompatibility/u,
    );
    assert.match(screen, /showLegacyCompatibility && \(\s*<details/gu);
    assert.match(screen, /Старая память беседы — для сравнения/u);
    assert.match(screen, /Прежние общие записи — для сравнения/u);
  });

  it("presents Memory V3 as the primary dialogue and account-wide lists", () => {
    const dialogueList = screen.indexOf("items={memoryV3Dialogue}");
    const legacyDialogue = screen.indexOf("Старая память беседы — для сравнения");
    const accountList = screen.indexOf("items={memoryV3AccountWide}");
    const legacyAccount = screen.indexOf("Прежние общие записи — для сравнения");
    assert.ok(dialogueList >= 0 && dialogueList < legacyDialogue);
    assert.ok(accountList >= 0 && accountList < legacyAccount);
  });

  it("uses the selected conversation setting and keeps shared facts read-only from chat", () => {
    assert.match(screen, /enabled=\{conversationCrossMemoryOn\}/u);
    assert.match(screen, /onChanged=\{setConversationCrossMemoryOn\}/u);
    assert.match(screen, /readOnly=\{!capabilities\.showAccountWideMemory\}/u);
    assert.match(screen, /showLegacyCompatibility && capabilities\.showAccountWideMemory &&/u);
  });

  it("puts conversation facts before the shared-memory control and opens the preview explicitly", () => {
    const toggle = screen.indexOf("<ConversationCrossMemoryToggle");
    const preview = screen.indexOf("selectedConvId && showSharedFacts && (");
    const dialogueList = screen.indexOf("items={memoryV3Dialogue}");
    assert.ok(dialogueList >= 0 && dialogueList < toggle && toggle < preview);
    assert.match(screen, /\[showSharedFacts, setShowSharedFacts\] = useState\(false\)/u);
    assert.match(screen, /aria-expanded=\{showSharedFacts\}/u);
  });

  it("keeps the chat memory copy free of repeated conversation labels", () => {
    assert.doesNotMatch(screen, /Текущая беседа/u);
    assert.match(
      screen,
      /currentConversation\?\.title \|\| 'Эта беседа'/u,
    );
    assert.match(screen, /capabilities\.canChooseConversation \? \(/u);
    assert.doesNotMatch(screen, /Что помнит StaySee|Личная память беседы/u);
  });
});
