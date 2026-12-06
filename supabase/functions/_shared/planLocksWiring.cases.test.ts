/**
 * What the person sees of their plan: closed things stay visible and say "Доступно после оплаты", the cabinet has a
 * working counter, a warning comes ten messages before the end, and the tariffs screen exists. Source-level wiring
 * checks over the screens (the visual side was looked at in a browser).
 * Run: ./node_modules/.bin/tsx.cmd supabase/functions/_shared/planLocksWiring.cases.test.ts
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const src = (path: string) => readFileSync(new URL(`../../../src/${path}`, import.meta.url), "utf8");
const chat = src("components/screens/ChatScreen.tsx");
const memory = src("components/screens/MemoryScreen.tsx");
const dynamics = src("components/screens/ConversationDynamicsScreen.tsx");
const profile = src("components/screens/ProfileScreen.tsx");
const hub = src("components/ConversationHubNav.tsx");
const app = src("App.tsx");
const appContext = src("context/AppContext.tsx");
const types = src("types/index.ts");
const screensIndex = src("components/screens/index.ts");

describe("the tariffs screen exists and can be reached", () => {
  it("is a screen of the app, for signed-in people, with a way back", () => {
    assert.match(types, /\|\s*'tariffs'/);
    assert.match(appContext, /AUTHENTICATED_SCREENS: Screen\[\] = \[[^\]]*'tariffs'/);
    assert.match(appContext, /case 'tariffs':/);
    assert.match(app, /case 'tariffs':\s*return user \? <TariffsScreen \/> : <WelcomeScreen \/>/);
    assert.match(screensIndex, /export \{ TariffsScreen \} from '\.\/TariffsScreen'/);
  });

  it("the plan and the paywall are available to every screen", () => {
    assert.match(app, /<PlanProvider>/);
    assert.match(app, /<PaywallProvider>\s*<AppContent \/>\s*<\/PaywallProvider>/);
  });
});

describe("the chat", () => {
  it("the attach button and the microphone stay visible; closed, they open the notice instead of the picker", () => {
    assert.match(chat, /has\('fileAttachments'\) \? fileInputRef\.current\?\.click\(\) : openPaywall\(\)/);
    assert.match(chat, /has\('voiceInput'\) \? handleVoicePress\(\) : openPaywall\(\)/);
    assert.match(chat, /!has\('fileAttachments'\) &&[^]*?<Lock/);
    assert.match(chat, /!has\('voiceInput'\) &&[^]*?<Lock/);
  });

  it("warns from ten messages left and refreshes the counter after every answered message", () => {
    assert.match(chat, /counter && counter\.warn && !counter\.unlimited && \(\s*<LowMessagesNotice counter=\{counter\} \/>/);
    const save = chat.indexOf("await conversationClient.touch(convId)");
    const refresh = chat.indexOf("void refreshPlan();", save);
    assert.ok(save > 0 && refresh > save, "the counter is read again after the turn is saved");
  });
});

describe("the sections", () => {
  it("memory: the whole content is replaced by the closed panel on a plan without memory (the export too)", () => {
    assert.match(memory, /!planHas\('crossMemory'\) \? \(\s*<LockedMemoryPanel\s+cardBase=\{cardBase\}/);
  });

  it("dynamics: both periods remain visible, unavailable periods hide their content and data reads", () => {
    assert.match(dynamics, /weeklyAllowed = planHas\('conversationDynamics'\)/);
    assert.match(dynamics, /monthlyAllowed = planHas\('monthSummary'\)/);
    assert.match(dynamics, /!activeAllowed \? <LockedFeaturePanel/);
    assert.match(dynamics, /if \(!user \|\| !convId \|\| !weeklyAllowed\)/);
    assert.match(dynamics, /!allowed && <Lock/);
  });

  it("the section tabs show a lock on what is closed", () => {
    assert.match(hub, /feature: 'crossMemory'/);
    assert.match(hub, /feature: 'conversationDynamics'/);
    assert.match(hub, /<Lock /);
  });
});

describe("the cabinet", () => {
  // 06.12.2026: the card with the limits at the top of the cabinet is gone; the row «Тарифы и лимиты» opens the screen «Тарифы»,
  // which shows the real counter (the shared block, line by line). The old daily figure is still nowhere.
  it("leads to the real counter on the tariffs screen, not the old daily figure", () => {
    assert.match(src("components/screens/TariffsScreen.tsx"), /<UsageSummary[^>]*counter=\{counter\}/);
    assert.match(profile, /navigateTo\('tariffs'\)/);
    assert.match(profile, /title="Тарифы и лимиты"/);
    assert.doesNotMatch(profile, /сегодня \$\{remaining\}/);
    assert.doesNotMatch(profile, /fetchUsageTier/);
  });
});

describe("what the audit found", () => {
  it("a failed read of the plan keeps known rights until their verified deadline", async () => {
    const {BillingSnapshotController}=await import('../../../src/lib/billingSnapshot.ts');
    let failed=false;
    const model=new BillingSnapshotController('own',async()=>{
      if(failed)throw Error('offline');
      return {version:1,userId:'own',serverNow:'2026-11-20T12:00:00Z',usage:{tier:'basic',period_requests_used:0,period_started_at:'2026-11-01T00:00:00Z',last_request_at:null,unlimited_usage:false,max_conversations_override:null,access_source:'manual',paid_access_until:null,first_real_purchase_at:null},packs:[]};
    });
    try {await model.refresh();failed=true;await model.refresh();assert.equal(model.state.tier,'basic');assert.equal(model.state.loaded,true);}finally{model.dispose();}
  });

  it("the number of conversations comes from the database (the plan or a number given by hand), not from a list in the app", async () => {
    const rooms = src("lib/roomLimits.ts");
    assert.doesNotMatch(rooms, /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/, "no person's id in the app");
    assert.match(src("context/PlanContext.tsx"), /getMaxRooms\(tier, row\?\.max_conversations_override\)/);
    const main = src("components/screens/MainScreen.tsx");
    const {canCreateFromConversationList}=await import('../../../src/lib/roomLimits.ts');
    assert.equal(canCreateFromConversationList([{can_read:false}],1),true,'closed archives do not consume new free slot');
    assert.equal(canCreateFromConversationList([{can_read:true}],1),false,'one live free slot remains bounded');
    assert.doesNotMatch(main, /hasUnlimitedRooms/);
  });

  it("the checkout stays wired to the real handler and the independent sales gate", () => {
    const tariffs = src("components/screens/TariffsScreen.tsx");
    assert.equal((tariffs.match(/disabled=\{!loaded/g)??[]).length,3,'navigation to checkout requires verified current tier');
    assert.equal((tariffs.match(/onClick=\{\(\)=>\{if\(loaded/g)??[]).length,3,'opening checkout is navigation, not a money request');
    assert.match(src('components/payments/BillingPaymentEntry.tsx'),/enabled=\{PAYMENT_AVAILABLE\}/);
    assert.match(src('lib/billingBrowser.ts'),/if\(!PAYMENT_AVAILABLE\)throw Error\('payments_disabled'\)/,'provider form cannot submit while sales are closed');
    assert.doesNotMatch(tariffs, /PAYMENT_AVAILABLE \? 'Оплатить'/, "no label that promises a payment the button cannot take");
  });

  it("a late answer of the previous person never becomes the next person's plan, and the plan is read again when the person returns", () => {
    const context = src("context/PlanContext.tsx");
    assert.match(context, /if \(currentUserRef\.current !== userId\) return;/);
    assert.match(context, /visibilitychange/);
  });

  it("the counter is read again after every send, whatever the result, and the limit notice has one managed timer", () => {
    const chatScreen = src("components/screens/ChatScreen.tsx");
    const sent = chatScreen.indexOf("const aiResult = await sendAiMessage(");
    const refresh = chatScreen.indexOf("void refreshPlan();", sent);
    const verdict = chatScreen.indexOf("if (!isAiSendSuccess(aiResult))", sent);
    assert.ok(sent > 0 && refresh > sent && refresh < verdict, "the counter is read before the result is judged, so a refusal or a failure refreshes it too");
    const main = src("components/screens/MainScreen.tsx");
    assert.match(main, /limitTimerRef/);
    assert.match(main, /window\.clearTimeout\(limitTimerRef\.current\)/);
    assert.equal((main.match(/limitTimerRef\.current\s*=\s*window\.setTimeout\(/g) ?? []).length, 1, "one managed limit-notice timer; independent hold gesture has its own timer");
  });

  it("no document or text sends anybody to the policy address that never existed", () => {
    for (const file of ["content/legal/offer.ts", "content/legal/privacy.ts"]) {
      assert.doesNotMatch(src(file), /staysee\.ru\/privacy/, file);
    }
  });

  it("the free refusal and the card say the months correctly (from the one helper)", () => {
    for (const file of ["lib/planCopy.ts", "lib/messageCounter.ts"]) {
      assert.match(src(file), /monthsPhrase\(/, file);
      assert.doesNotMatch(src(file), /renewAfterIdleMonths[^\n]*месяца/, `${file}: no hand-written plural`);
    }
  });
});

describe("the words", () => {
  it("the label of a closed thing is written once, in planCopy, and used everywhere", () => {
    const planCopy = src("lib/planCopy.ts");
    assert.match(planCopy, /LOCKED_LABEL = 'Доступно после оплаты'/);
    for (const file of ["context/PaywallContext.tsx", "components/LockedBadge.tsx"]) {
      assert.match(src(file), /LOCKED_LABEL/, file);
      assert.doesNotMatch(src(file), /'Доступно после оплаты'/, `${file} does not repeat the words`);
    }
  });
});
