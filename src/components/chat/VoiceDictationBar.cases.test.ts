import React, { isValidElement, type ReactElement, type ReactNode } from 'react';

Object.assign(globalThis, { React });
const { VoiceDictationBar } = await import('./VoiceDictationBar');

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function childrenOf(node: ReactNode): ReactNode[] {
  if (!isValidElement<{ children?: ReactNode }>(node)) return [];
  const children = node.props.children;
  if (Array.isArray(children)) return children;
  return children === undefined || children === null ? [] : [children];
}

function walk(node: ReactNode, visit: (value: ReactNode) => void): void {
  visit(node);
  for (const child of childrenOf(node)) walk(child, visit);
}

function findByProp(
  root: ReactNode,
  name: string,
  value: unknown,
): ReactElement<Record<string, unknown>> {
  let match: ReactElement<Record<string, unknown>> | null = null;
  walk(root, (node) => {
    if (!isValidElement<Record<string, unknown>>(node)) return;
    if (node.props[name] === value) match = node;
  });
  if (match === null) throw new Error(`missing ${name}=${String(value)}`);
  return match as ReactElement<Record<string, unknown>>;
}

function includesText(root: ReactNode, expected: string): boolean {
  let matched = false;
  walk(root, (node) => {
    if (typeof node === 'string' && node.includes(expected)) matched = true;
  });
  return matched;
}

function countVoiceBars(root: ReactNode): number {
  let count = 0;
  walk(root, (node) => {
    if (!isValidElement<Record<string, unknown>>(node)) return;
    if (typeof node.props['data-voice-bar'] === 'string') count += 1;
  });
  return count;
}

let stopCalls = 0;
const tree = VoiceDictationBar({
  elapsedMs: 65_000,
  level: 0.5,
  phase: 'listening',
  onStop: () => { stopCalls += 1; },
  textClass: 'text-test',
  mutedClass: 'muted-test',
});

const status = findByProp(tree, 'role', 'status');
assert(status.props['aria-live'] === 'polite', 'recording state is announced politely');
assert(includesText(tree, 'Слушаю…'), 'visible listening label');
assert(includesText(tree, '1:05'), 'visible duration');
assert(countVoiceBars(tree) === 9, 'nine deterministic voice bars');

const stopButton = findByProp(tree, 'aria-label', 'Остановить голосовой ввод');
assert(stopButton.props.type === 'button', 'stop control is a button');
assert(typeof stopButton.props.onClick === 'function', 'stop handler exists');
(stopButton.props.onClick as () => void)();
assert(stopCalls === 1, 'stop handler called once');

const fallbackTree = VoiceDictationBar({
  elapsedMs: 0,
  level: 0,
  phase: 'starting',
  onStop: () => undefined,
  textClass: 'text-test',
  mutedClass: 'muted-test',
});
assert(includesText(fallbackTree, 'Подготавливаю…'), 'starting state does not claim to be listening');
assert(
  findByProp(fallbackTree, 'data-voice-wave', 'fallback').props.className
    ?.toString().includes('voice-wave-fallback'),
  'zero level uses calm fallback animation',
);

// The bars must be seen to move with an ordinary voice. The level is the loudness of the sound (0..1), and speech into a
// phone is only about 0.01–0.1 of it: shown as it is, every bar stayed at its lowest and nobody could see it recording.
function barScales(level: number, phase: 'listening' | 'starting' = 'listening'): number[] {
  const shown = VoiceDictationBar({ elapsedMs: 0, level, phase, onStop: () => undefined, textClass: 't', mutedClass: 'm' });
  return Array.from({ length: 9 }, (_, index) => {
    const style = findByProp(shown, 'data-voice-bar', `bar-${index}`).props.style as { transform: string };
    return Number(/scaleY\(([\d.]+)\)/.exec(style.transform)?.[1]);
  });
}
const tallest = (level: number) => Math.max(...barScales(level));
assert(tallest(0.0005) <= 0.2, 'silence stays low');
assert(tallest(0.01) >= 0.3, `quiet speech is seen: ${tallest(0.01)}`);
assert(tallest(0.04) >= 0.55, `ordinary speech stands clearly higher: ${tallest(0.04)}`);
assert(tallest(0.12) >= 0.75, `loud speech is tall: ${tallest(0.12)}`);
assert(tallest(0.005) < tallest(0.02) && tallest(0.02) < tallest(0.08) && tallest(1) <= 1, 'louder is taller, never over the top');

const micClass = (phase: 'listening' | 'starting') => {
  const shown = VoiceDictationBar({ elapsedMs: 0, level: 0.02, phase, onStop: () => undefined, textClass: 't', mutedClass: 'm' });
  return String(findByProp(shown, 'data-voice-mic', 'mic').props.className);
};
assert(micClass('listening').includes('animate-pulse'), 'the microphone blinks while it records, even in silence');
assert(!micClass('starting').includes('animate-pulse'), 'and not before it records');

console.log('VoiceDictationBar.cases.test.ts — all passed');
