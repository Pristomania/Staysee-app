import { createRoot } from 'react-dom/client';
import { VoiceChoiceSheet } from '../../src/components/chat/VoiceChoiceSheet';
import { VoiceFirstListenCard } from '../../src/components/chat/VoiceFirstListenCard';
import { ThemeProvider, useTheme } from '../../src/context/ThemeContext';
import '../../src/index.css';

// The voice of a conversation on the screen, with the server played by this page: ?show=card is the question at the first «Слушать»,
// ?show=sheet the list of the voices. Nothing is sent anywhere; the samples are the real files of the app.

const show = new URLSearchParams(location.search).get('show') ?? 'sheet';

function Page() {
  const { theme } = useTheme();
  return (
    <div className={`min-h-screen ${theme.bg} px-4 pt-6`}>
      <p className={`${theme.textSecondary} text-xs font-light`}>Вымышленная беседа для проверки экрана.</p>
      <div className="fixed inset-x-0 bottom-0 px-4 pb-4">
        {show === 'card' && (
          <VoiceFirstListenCard
            onChoose={() => { document.title = 'chose'; }}
            onLater={() => { document.title = 'later'; }}
            borderClass={theme.border}
            surfaceClass={theme.surface}
            textClass={theme.textSecondary}
            mutedClass={theme.textMuted}
          />
        )}
      </div>
      {show === 'sheet' && (
        <VoiceChoiceSheet
          view={{ kind: 'choose', current: 'confident', chosen: false }}
          onChoose={async (id) => { await new Promise((resolve) => setTimeout(resolve, 300)); return id; }}
          onClose={() => { document.title = "closed"; }}
          onDone={() => { document.title = "done"; }}
        />
      )}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<ThemeProvider><Page /></ThemeProvider>);
