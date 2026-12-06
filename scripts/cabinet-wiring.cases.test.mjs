// The cabinet («Контекст») after the owner's remarks of 04.12.2026: the list of documents stays open after a document is read, and the
// screen says which address is signed in (she switches between accounts and could not tell them apart).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r/g, '');
const profile = read('src/components/screens/ProfileScreen.tsx');

describe('the list of documents in the cabinet', () => {
  it('comes back open after a document is read, so the others can be read too', () => {
    assert.match(profile, /const \[legalOpen, setLegalOpen\] = useState\(\(\) => documentsOpenOnReturn\(\)\);/);
    assert.match(profile, /keepDocuments\.current = true;\n\s+navigateTo\(screen, \{ legalReturnScreen: 'profile' \}\);/, 'the press of a document says it before leaving');
  });

  it('closes by itself when the person goes anywhere else, and the memory is kept only while a document is being read', () => {
    assert.match(profile, /const keepDocuments = useRef\(false\);/);
    assert.match(profile, /useEffect\(\(\) => \(\) => \{ setDocumentsOpenOnReturn\(keepDocuments\.current\); \}, \[\]\);/, 'leaving the cabinet for anything but a document forgets it');
    assert.match(read('src/lib/cabinetDocuments.ts'), /export function setDocumentsOpenOnReturn\(open: boolean\): void/);
  });
});

describe('the address in the cabinet', () => {
  it('is shown at the top, before the sections, in plain words', () => {
    assert.match(read('src/lib/roomCopy.ts'), /signedInAs: 'Вы вошли как'/);
    const at = profile.indexOf('ROOM_COPY.signedInAs');
    assert.ok(at > 0, 'the line is there');
    assert.ok(at < profile.indexOf('data-tour="cabinet-sections"'), 'above the sections');
    assert.match(profile, /\{user\?\.email && \(/);
    assert.match(profile, /\{user\.email\}/);
    assert.match(profile, /break-all/, 'a long address wraps instead of leaving the screen');
  });
});

describe('the way back from the payment page (06.12.2026)', () => {
  it('marks that the person left for payment right before the browser goes there', () => {
    const billing = read('src/lib/billingBrowser.ts');
    assert.match(billing, /import \{markLeavingForPayment\} from '\.\/bootScreen';/);
    const mark = billing.indexOf('markLeavingForPayment();');
    const submit = billing.indexOf('HTMLFormElement.prototype.submit.call(form)');
    assert.ok(mark > 0 && submit > mark, 'the mark is written before the form is submitted');
  });
});

describe('the name and the way back (06.12.2026)', () => {
  const main = read('src/components/screens/MainScreen.tsx');
  it('the cabinet button on the list says «Личный кабинет», with words on a wide screen', () => {
    assert.match(main, /aria-label="Личный кабинет"/);
    assert.doesNotMatch(main, /aria-label="Контекст"/);
    assert.match(main, /title="Личный кабинет"/);
    assert.match(main, /<span className=\{`hidden sm:inline[^`]*`\}>Личный кабинет<\/span>/);
  });
  it('the cabinet arrow says where it leads, from one place', () => {
    assert.match(profile, /backText=\{CABINET_BACK_TEXT\}/);
    assert.doesNotMatch(profile, /backText="К беседам"/);
  });
  it('the arrow of «Тарифы» tells where the person came from', () => {
    const tariffs = read('src/components/screens/TariffsScreen.tsx');
    assert.match(tariffs, /backText=\{product \? undefined : tariffsBackText\(tariffsCameFrom\)\}/);
    const context = read('src/context/AppContext.tsx');
    assert.match(context, /tariffsCameFrom: Screen \| null;/);
    assert.match(context, /if \(screen === 'tariffs'\) setTariffsCameFrom\(currentScreenRef\.current\);/);
  });
});

describe('a way into the cabinet from a conversation (06.12.2026)', () => {
  const chat = read('src/components/screens/ChatScreen.tsx');
  const menu = read('src/components/chat/MobileChatActions.tsx');
  const controls = read('supabase/functions/_shared/productUsageControls.ts');
  it('the header of a wide screen has a button «Личный кабинет», and the menu of a narrow one has a row', () => {
    assert.match(chat, /aria-label="Личный кабинет"/);
    assert.ok((chat.match(/leaveChatFor\('profile'\)/g) ?? []).length >= 2, 'the header button and the menu both open the cabinet');
    assert.match(chat, /onCabinet=\{\(\) => leaveChatFor\('profile'\)\}/);
    assert.match(menu, /onCabinet: \(\) => void;/);
    assert.match(menu, /action\(onCabinet\)/);
    assert.match(menu, /Личный кабинет/);
  });
  it('the cabinet row is the first row of the menu, before the memory of the conversation', () => {
    const cabinetAt = menu.indexOf('action(onCabinet)');
    assert.ok(cabinetAt >= 0 && cabinetAt < menu.indexOf('action(onMemory)'));
  });
  it('both new controls are in the register of the product statistics', () => {
    for (const id of ['ChatScreen.button.cabinet', 'MobileChatActions.button.cabinet']) {
      assert.ok(chat.includes(`data-usage-id="${id}"`) || menu.includes(`data-usage-id="${id}"`), `${id} is on the page`);
      assert.ok(controls.includes(`"${id}"`), `${id} is in the register`);
    }
  });
});

describe('«Тарифы и лимиты» in the cabinet (06.12.2026)', () => {
  it('the card with the limits at the top is gone; the counter stays on the screen «Тарифы»', () => {
    assert.doesNotMatch(profile, /<UsageSummary/);
    assert.doesNotMatch(profile, /renewalLine/);
    assert.match(read('src/components/screens/TariffsScreen.tsx'), /<UsageSummary/);
  });
  it('a row «Тарифы и лимиты» opens the screen «Тарифы» (it never expands) and is the first of the sections', () => {
    const row = profile.indexOf('title="Тарифы и лимиты"');
    assert.ok(row > profile.indexOf('data-tour="cabinet-sections"'), 'inside the sections');
    assert.ok(row < profile.indexOf('title="Динамика бесед"'), 'before the others');
    const block = profile.slice(profile.lastIndexOf('<CabinetRow', row), profile.indexOf('/>', row));
    assert.match(block, /navigateTo\('tariffs'\)/);
    assert.doesNotMatch(block, /trailing=|expanded=/);
  });
  it('the row is known to the statistics of use', () => {
    assert.match(read('src/components/CabinetRow.tsx'), /'Тарифы и лимиты':'tariffs'/);
    assert.match(read('supabase/functions/_shared/productUsageCatalog.ts'), /'CabinetRow\.button\.1': \{[^}]*tariffs:'Тарифы и лимиты'/);
  });
});
