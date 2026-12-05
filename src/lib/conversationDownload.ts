import { projectMemoryV3ExportItems, type MemoryV3ExportItem, type MemoryV3ViewerSourceItem } from '../../supabase/functions/_shared/memoryV3/viewerProjection';
import { splitPhotoBlocks } from './photoBlocks';
import {safetyExportLines,parseSafetyExportRows,type SafetyExportRow} from './conversationSafetyExport';

/**
 * A conversation as a file the person takes away before deleting it: a plain text file (it opens on any phone and loses
 * nothing, emoji included) with the messages, the memory facts of the conversation, the facts «Обо мне» that were
 * taken from it and its month summaries. The database gives them through export_my_conversation (migrations 116 and 122),
 * also for a closed conversation.
 */

export interface ConversationExport {
  conversationSafety?:SafetyExportRow[];
  title: string;
  messages: Array<{ sender: 'user' | 'ai'; content: string; createdAt: string }>;
  facts: MemoryV3ExportItem[];
  sharedFacts: MemoryV3ExportItem[];
  monthSummaries: Array<{ content: string; createdAt: string }>;
  /** «Твои итоги и открытия», made when the free messages ran out. */
  trialReports: Array<{ content: string; createdAt: string }>;
}

export interface FileOptions {
  now?: Date;
  /** The person's own time zone when not given. */
  timeZone?: string;
}

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;

function parseMessage(value: unknown): ConversationExport['messages'][number] | null {
  const row = record(value);
  if (!row || (row.sender !== 'user' && row.sender !== 'ai') || typeof row.content !== 'string' || typeof row.createdAt !== 'string') return null;
  return { sender: row.sender, content: row.content, createdAt: row.createdAt };
}

function parseSummary(value: unknown): ConversationExport['monthSummaries'][number] | null {
  const row = record(value);
  if (!row || typeof row.content !== 'string' || typeof row.createdAt !== 'string') return null;
  return { content: row.content, createdAt: row.createdAt };
}

function parseFact(value: unknown): MemoryV3ViewerSourceItem | null {
  const row = record(value);
  if (!row || typeof row.memoryKey !== 'string' || typeof row.claim !== 'string' || typeof row.status !== 'string'
    || !['event', 'recurrence', 'hypothesis'].includes(row.kind as string)) return null;
  return row as unknown as MemoryV3ViewerSourceItem;
}

function parseList<T>(value: unknown, parse: (item: unknown) => T | null): T[] | null {
  if (!Array.isArray(value)) return null;
  const items = value.map(parse);
  return items.every((item) => item !== null) ? items as T[] : null;
}

/** Null for anything of another shape: a broken answer must never become a file the person believes is complete. */
export function parseConversationExport(data: unknown): ConversationExport | null {
  const row = record(data);
  if (!row || typeof row.title !== 'string') return null;
  const messages = parseList(row.messages, parseMessage);
  const facts = parseList(row.facts, parseFact);
  const sharedFacts = parseList(row.sharedFacts, parseFact);
  // Absent before migrations 122 and 125.
  const monthSummaries = parseList(row.monthSummaries ?? [], parseSummary);
  const trialReports = parseList(row.trialReports ?? [], parseSummary);
  if (!messages || !facts || !sharedFacts || !monthSummaries || !trialReports) return null;
  let safety:SafetyExportRow[]|undefined;
  if('conversationSafetyVersion' in row||'conversationSafety' in row){
    if(row.conversationSafetyVersion!==1)return null;
    const parsed=parseSafetyExportRows(row.conversationSafety);if(!parsed)return null;safety=parsed;
  }
  return { title: row.title, messages, facts: projectMemoryV3ExportItems(facts), sharedFacts: projectMemoryV3ExportItems(sharedFacts), monthSummaries, trialReports,...(safety?{conversationSafety:safety}:{}) };
}

const nameOf = (title: string) => title.trim() || 'Новая беседа';

function moment(iso: string, timeZone: string | undefined): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone }).format(date);
}

function factLines(facts: MemoryV3ExportItem[]): string[] {
  return facts.map((fact) => `• ${fact.claim}${fact.kind === 'hypothesis' ? ' (догадка)' : ''}`);
}

export function conversationsFileText(conversations: ConversationExport[], options: FileOptions = {}): string {
  const { now = new Date(), timeZone } = options;
  const lines = ['StaySee AI — сохранённые беседы', `Сохранено: ${moment(now.toISOString(), timeZone)}`];
  const written = new Set<string>();
  for (const conversation of conversations) {
    lines.push('', '', `════════ Беседа «${nameOf(conversation.title)}» ════════`);
    if (conversation.messages.length === 0) lines.push('', 'Сообщений нет.');
    for (const message of conversation.messages) {
      const { text, photos } = message.sender === 'user' ? splitPhotoBlocks(message.content) : { text: message.content, photos: [] as string[] };
      lines.push('', `${moment(message.createdAt, timeZone)} · ${message.sender === 'user' ? 'Вы' : 'StaySee'}`);
      if (text) lines.push(text);
      photos.forEach((description, index) => lines.push(`Фото ${index + 1}: ${description}`));
    }
    // A fact «Обо мне» taken from several conversations is written once.
    const shared = conversation.sharedFacts.filter((fact) => !written.has(fact.memoryKey));
    shared.forEach((fact) => written.add(fact.memoryKey));
    lines.push('', '──── Факты памяти из этой беседы ────');
    lines.push(...(conversation.facts.length > 0 ? factLines(conversation.facts) : ['Фактов нет.']));
    if (shared.length > 0) lines.push('', '──── Факты «Обо мне», взятые из этой беседы ────', ...factLines(shared));
    const looks = [
      ...conversation.trialReports.map((report) => ({ ...report, name: 'Твои итоги и открытия' })),
      ...conversation.monthSummaries.map((summary) => ({ ...summary, name: 'Итоги месяца' })),
    ];
    for (const look of looks) {
      lines.push('', `──── ${look.name}, ${moment(look.createdAt, timeZone)} ────`, look.content.replace(/^#{1,6}\s+/gm, '').replace(/\*\*/g, ''));
    }
    if(conversation.conversationSafety?.length)lines.push('',...safetyExportLines(conversation.conversationSafety));
  }
  // Windows line ends: the old Notepad shows the file as it is meant.
  return `${lines.join('\n').replace(/\r\n?/g, '\n').replace(/\n/g, '\r\n')}\r\n`;
}

export function conversationsFileName(titles: string[], options: FileOptions = {}): string {
  const { now = new Date(), timeZone } = options;
  const day = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone }).format(now);
  // eslint-disable-next-line no-control-regex
  const clean = (title: string) => title.replace(/[\u0000-\u001f\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60).trim();
  const subject = titles.length === 1 ? clean(nameOf(titles[0])) || 'Беседа' : 'все беседы';
  return `StaySee — ${subject} — ${day}.txt`;
}

/** Hands the file to the browser. It cannot learn whether the person kept it, so nothing is deleted on its word. */
export function saveTextFile(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob(['﻿', text], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Some phones read the file a moment after the press.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * All of the conversations asked for, or nothing: one that cannot be read fails the whole download.
 * `stillWanted` is asked before the file is handed over (the account on the screen may have changed meanwhile).
 */
export async function downloadConversations(
  ids: string[],
  read: (id: string) => Promise<ConversationExport>,
  save: (name: string, text: string) => void = saveTextFile,
  stillWanted: () => boolean = () => true,
): Promise<boolean> {
  const taken: ConversationExport[] = [];
  for (const id of ids) taken.push(await read(id));
  if (!stillWanted()) return false;
  save(conversationsFileName(taken.map((conversation) => conversation.title)), conversationsFileText(taken));
  return true;
}
