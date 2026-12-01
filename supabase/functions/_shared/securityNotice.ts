/**
 * The daily reading of the server's journals (scripts/security-watch.mjs, 29.11.2026) sends here only the kind of what it
 * saw and how many times. The words are fixed here, so nothing from outside gets into a message to the owner.
 */
import { composeOwnerAlert } from "./ownerAlertText.ts";

const LINES = {
  password_tries: (n: number) => `кто-то подбирал пароль к приложению: ${n} неудачных попыток за сутки`,
  admin_call: (n: number) => `чужой адрес получил ответ от служебной функции базы (деньги или админка): ${n} раз`,
  maintenance_call: (n: number) => `чужой адрес получил ответ от служебной программы сервера: ${n} раз`,
  flood: (n: number) => `сервер притормаживал слишком частые запросы: ${n} раз за сутки`,
  ssh_login: (n: number) => `был вход на сервер с незнакомым ключом или по паролю: ${n} раз`,
  keys_changed: (n: number) => `изменился список ключей, которыми входят на сервер (${n})`,
  spend: (n: number) => `у некоторых аккаунтов расход за сутки больше 300 ₽: ${n}`,
  backup: () => "ежедневная копия базы не сделана или повреждена",
  offsite_backup: () => "ночная копия базы не отправлена в Яндекс",
} as const;

export type SecurityFinding = { code: keyof typeof LINES; count: number };

export function parseFindings(body: unknown): SecurityFinding[] | null {
  const list = (body as { findings?: unknown } | null)?.findings;
  if (!Array.isArray(list) || list.length === 0 || list.length > 20) return null;
  const found: SecurityFinding[] = [];
  for (const item of list) {
    const { code, count } = (item ?? {}) as { code?: unknown; count?: unknown };
    if (typeof code !== "string" || !Object.hasOwn(LINES, code) || !Number.isSafeInteger(count) || (count as number) < 1) return null;
    found.push({ code: code as SecurityFinding["code"], count: count as number });
  }
  return found;
}

/** Sent once when the watch is switched on, so that the way to the owner is seen to work. */
export function composeSecurityHello(at: Date): string {
  return composeOwnerAlert({
    title: "разбор журналов подключён",
    happened: "Это проверочное сообщение: ничего плохого не произошло.",
    effect: "Раз в сутки, около 9:00 по Москве, сервер читает свои журналы и пишет вам, только если нашёл подозрительное.",
    action: "Ничего делать не нужно.",
    marks: "разбор журналов, проверка связи",
  }, at);
}

export function composeSecurityNotice(findings: SecurityFinding[], at: Date): string {
  if (findings.every((finding) => finding.code === "backup")) {
    return composeOwnerAlert({
      title: "не сделана копия базы",
      happened: "Ночная копия переписок и аккаунтов не появилась или повреждена.",
      effect: "Если сейчас что-то сломается, пропадёт всё, что появилось после последней целой копии.",
      action: "Перешлите это сообщение разработчику.",
      marks: "разбор журналов, код backup",
    }, at);
  }
  if (findings.every((finding) => finding.code === "offsite_backup")) {
    return composeOwnerAlert({
      title: "копия базы не ушла в Яндекс",
      happened: "Ночная копия на самом сервере есть, а вторая, вне сервера, не отправилась.",
      effect: "Если пропадёт сам сервер, пропадёт всё, что появилось после последней отправленной копии.",
      action: "Перешлите это сообщение разработчику.",
      marks: "разбор журналов, код offsite_backup",
    }, at);
  }
  return composeOwnerAlert({
    title: "проверка журналов нашла подозрительное",
    happened: findings.map(({ code, count }) => `• ${LINES[code](count)}`).join("\n"),
    effect: "Это может быть чья-то проверка защиты из интернета, а может быть и ваша или моя работа. Само сообщение не значит, что кто-то проник.",
    action: "Перешлите это сообщение разработчику. Если вы сами в это время ничего не делали на сервере и пришло «вход на сервер», напишите сразу.",
    marks: `разбор журналов, коды ${findings.map((finding) => finding.code).join(", ")}`,
  }, at);
}
