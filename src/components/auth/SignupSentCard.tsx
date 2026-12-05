import { useEffect, useRef } from 'react';
import { Mail } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import { ACCENT_TEXT_CLASS } from '../layout';
import { signupSentCopy, type SignupSentNotice } from '../../lib/signupSentNotice';

/** The clear step after registration: «Проверьте почту», the address, what to do next. Shown on top of the sign-in screen. */
export function SignupSentCard({ notice }: { notice: SignupSentNotice }) {
  const { theme } = useTheme();
  const heading = useRef<HTMLHeadingElement>(null);
  // A screen reader says it at once, and the keyboard starts here instead of at the top of the page.
  useEffect(() => { heading.current?.focus(); }, []);
  const copy = signupSentCopy(notice);
  return (
    <section role="status" data-signup-sent className={`mb-8 rounded-2xl border px-5 py-6 text-center sm:mb-10 ${theme.surface} ${theme.border}`}>
      <Mail className={`mx-auto mb-3 h-7 w-7 ${ACCENT_TEXT_CLASS}`} strokeWidth={1.25} aria-hidden="true" />
      <h1 ref={heading} tabIndex={-1} className={`${theme.textPrimary} mb-3 text-xl font-light outline-none`}>{copy.title}</h1>
      {copy.lines.map((line) => (
        <p key={line} className={`${theme.textSecondary} mb-2 break-words text-sm font-light leading-relaxed last:mb-0`}>{line}</p>
      ))}
    </section>
  );
}
