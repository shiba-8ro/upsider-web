import {
  RESULT_LABELS,
  TERMINAL_REQUEST_STATUSES,
  formatJst,
  isRequestId,
  resultHeadline,
  validateResult,
} from "./result.js";

export * from "./result.js";

export const NOT_OWNER_STATUS = "本人以外の課金（シバタさん回答 2026-11-10）";
export const NOT_OWNER_STATUS_20261111 = "本人以外の課金（シバタさん回答 2026-11-11）";

export const NOT_OWNER_STATUSES = [NOT_OWNER_STATUS, NOT_OWNER_STATUS_20261111];

export function isNotOwnerStatus(status) {
  return NOT_OWNER_STATUSES.includes(status);
}

// Slackスレッドの状態（4区分）と、Driveの証憑状態（2区分）。この2軸の組み合わせを各取引のステータスにする。
export const SLACK_STATES = ["メモあり・証憑あり", "メモなし・証憑あり", "メモあり・証憑なし", "メモなし・証憑なし"];
export const DRIVE_STATES = ["証憑ゲット済", "証憑未ゲット"];
export const TODO_FILTER = "要対応（Slack）";
export const CONFIRM_ZERO_FILTER = "確認決済（¥0）";
export const REFUND_STATUS_LABEL = "返金（メモ・証憑不要）";

export function combinedState(slackState, driveState) {
  return `${slackState}／${driveState}`;
}

export const COMBINED_STATES = SLACK_STATES.flatMap((slack) => DRIVE_STATES.map((drive) => combinedState(slack, drive)));

export const FILTERS = [
  "すべて",
  TODO_FILTER,
  ...SLACK_STATES,
  ...DRIVE_STATES,
  REFUND_STATUS_LABEL,
  ...NOT_OWNER_STATUSES,
  CONFIRM_ZERO_FILTER,
];

export function isInScope(tx) {
  return Boolean(tx) && SLACK_STATES.includes(tx.slackState) && DRIVE_STATES.includes(tx.driveState);
}

export function isConfirmZero(tx) {
  return Boolean(tx) && typeof tx.status === "string" && tx.status.startsWith("確認決済");
}

// フィルタ名で取引を選ぶ。合成ステータス・Slack区分・Drive区分・従来ステータスのどれでも引ける。
export function matchesFilter(tx, filter) {
  if (!tx) return false;
  if (filter === "すべて") return true;
  if (filter === TODO_FILTER) return isInScope(tx) && tx.slackState !== "メモあり・証憑あり";
  if (filter === CONFIRM_ZERO_FILTER) return isConfirmZero(tx);
  if (SLACK_STATES.includes(filter)) return tx.slackState === filter;
  if (DRIVE_STATES.includes(filter)) return tx.driveState === filter;
  return tx.status === filter;
}

export const COPY_SUCCESS_MS = 2000;

export const STORAGE_KEY = "upsider-monitor.execution-requests.v1";

export const SLACK_CHANNEL_ID = "C0BG07UF1EY";

export const REQUEST_STATUSES = ["未実行", "送信中", "受付済み", "処理中", "確認停止", "成功", "変更なし", "失敗", "エラー"];

export const STORAGE_VERSION = 3;

const REQUEST_KEYS = [
  "transactionId",
  "slackThread",
  "memoLines",
  "savedAt",
  "updatedAt",
  "status",
  "requestId",
  "errorMessage",
  "acceptedAt",
  "pollAttempts",
  "lastCheckedAt",
  "result",
];

const PAYLOAD_KEYS = ["requestId", "transactionId", "slackThread", "memoLines", "savedAt"];
const INSTRUCTION_KEYS = ["kind", "requestId", "text", "savedAt"];

export const INSTRUCTION_TEXT_MAX = 400;

export const SLACK_THREAD_PATTERN = /^https:\/\/app\.slack\.com\/client\/T0AS9K3390T\/C0BG07UF1EY\/thread\/C0BG07UF1EY-\d{10}\.\d{6}$/;

export function statusTone(status) {
  if (typeof status !== "string") return "neutral";
  if (status === combinedState("メモあり・証憑あり", "証憑ゲット済") || status === "証憑ゲット済" || status === "メモあり・証憑あり") return "success";
  if (status.startsWith("メモなし・証憑なし") || status.startsWith("メモあり・証憑なし") || status === TODO_FILTER) return "danger";
  if (status.startsWith("メモなし・証憑あり") || status.startsWith("メモあり・証憑あり") || status === "証憑未ゲット") return "warning";
  if (status === "登録完了") return "success";
  if (status === "メモなし" || status === "証憑なし" || status === "証憑保存済・Slack未添付") return "warning";
  if (status === "メモ・証憑なし" || status === "証憑不一致") return "danger";
  return "neutral";
}

export function countOf(transactions, status) {
  return transactions.filter((tx) => matchesFilter(tx, status)).length;
}

const SHARE_RESTRICTION_ERROR = "mcp_externally_shared_channel_restricted";

// 対象内（Slack 4区分×Drive 2区分）の行は「メモあり・証憑あり／証憑ゲット済」以外が要処理。
// 返金・本人以外の課金・確認決済（¥0）は除外する。
export function needsAction(tx) {
  if (isInScope(tx)) return tx.status !== combinedState("メモあり・証憑あり", "証憑ゲット済");
  if (isConfirmZero(tx)) return false;
  return tx.status !== "登録完了" && tx.status !== REFUND_STATUS_LABEL && !isNotOwnerStatus(tx.status);
}

export function actionSummary(transactions) {
  const rows = Array.isArray(transactions) ? transactions : [];
  const refund = rows.filter((tx) => tx.status === REFUND_STATUS_LABEL).length;
  const notOwner = rows.filter((tx) => isNotOwnerStatus(tx.status)).length;
  const confirmZero = rows.filter(isConfirmZero).length;
  const inScope = rows.filter(isInScope);
  const slack = {};
  for (const state of SLACK_STATES) slack[state] = inScope.filter((tx) => tx.slackState === state).length;
  return {
    action: rows.filter(needsAction).length,
    refund,
    notOwner,
    confirmZero,
    excluded: refund + notOwner + confirmZero,
    done: rows.filter((tx) => (isInScope(tx) ? tx.status === combinedState("メモあり・証憑あり", "証憑ゲット済") : tx.status === "登録完了")).length,
    inScope: inScope.length,
    slackTodo: inScope.filter((tx) => tx.slackState !== "メモあり・証憑あり").length,
    driveOnly: inScope.filter((tx) => tx.slackState === "メモあり・証憑あり" && tx.driveState === "証憑未ゲット").length,
    driveMissing: inScope.filter((tx) => tx.driveState === "証憑未ゲット").length,
    slack,
  };
}

// 4×2 の件数表。行はSlack区分、列はDrive区分。
export function stateMatrix(transactions) {
  const rows = (Array.isArray(transactions) ? transactions : []).filter(isInScope);
  return SLACK_STATES.map((slack) => ({
    slackState: slack,
    cells: DRIVE_STATES.map((drive) => ({
      driveState: drive,
      count: rows.filter((tx) => tx.slackState === slack && tx.driveState === drive).length,
    })),
    total: rows.filter((tx) => tx.slackState === slack).length,
  }));
}

export function todoTransactions(transactions) {
  const rows = (Array.isArray(transactions) ? transactions : []).filter(isInScope);
  const order = { "メモなし・証憑なし": 0, "メモあり・証憑なし": 1 };
  return rows
    .filter((tx) => tx.slackState in order)
    .sort((a, b) => (order[a.slackState] - order[b.slackState]) || ((a.auditNo || 0) - (b.auditNo || 0)));
}

export function attachmentResultView(ledger) {
  const summary = ledger && ledger.slackReceiptAttachment;
  if (!summary || typeof summary.attached !== "number" || typeof summary.blocked !== "number") return null;
  const checkedAt = typeof summary.checkedAt === "string" ? summary.checkedAt : "";
  const blockedRows = (ledger.transactions || []).filter((tx) => (
    tx.status === "証憑保存済・Slack未添付"
    && tx.slackAttachmentError === SHARE_RESTRICTION_ERROR
  ));
  if (summary.blocked === 0 && summary.attached > 0 && blockedRows.length === 0) {
    return {
      succeeded: summary.attached,
      incomplete: 0,
      checkedAt,
      rows: [],
      manual: true,
      note: typeof summary.note === "string" ? summary.note : "",
    };
  }
  if (summary.error !== SHARE_RESTRICTION_ERROR) return null;
  return {
    succeeded: summary.attached,
    incomplete: summary.blocked,
    checkedAt,
    rows: blockedRows,
    manual: false,
    note: "",
  };
}

export function shareRestrictionRemark(tx) {
  if (!tx || tx.slackAttachmentError !== SHARE_RESTRICTION_ERROR || tx.status !== "証憑保存済・Slack未添付") return "";
  return "添付試行済み・共有制限で未添付。連携経由の添付が共有制限で拒否された。";
}

export function sumOf(transactions, status) {
  const rows = status ? transactions.filter((tx) => matchesFilter(tx, status)) : transactions;
  return rows.reduce((total, tx) => total + tx.amountYen, 0);
}

export function formatYen(amount) {
  const value = Number(amount);
  const body = Math.abs(value).toLocaleString("ja-JP");
  return value < 0 ? `-¥${body}` : `¥${body}`;
}

export function filterTransactions(transactions, filter) {
  if (filter === "すべて") return transactions.slice();
  return transactions.filter((tx) => matchesFilter(tx, filter));
}

export const MEMO_FIELDS = ["purpose", "seg1", "seg2", "category", "content"];

export const MEMO_STORAGE_KEY = "upsider-monitor.memos.v1";

export function initialMemo(content) {
  return {
    purpose: content,
    seg1: "AIハンド",
    seg2: "",
    category: "消耗品",
    content,
  };
}

// 内容がある行はその文言を初期値にする。空の行だけ、台帳にある利用先・金額・日時・注文書番号・品目・用途から組む。
export function memoSeedText(tx) {
  const content = typeof tx?.content === "string" ? tx.content.trim() : "";
  if (content) return content;
  if (!tx || typeof tx !== "object") return "";
  const bits = [];
  if (tx.merchant) bits.push(String(tx.merchant));
  if (tx.amount) bits.push(String(tx.amount));
  if (tx.datetime) bits.push(String(tx.datetime));
  else if (tx.paidAt) bits.push(String(tx.paidAt));
  if (typeof tx.orderNumber === "string" && tx.orderNumber.trim()) bits.push(`注文書番号${tx.orderNumber.trim()}`);
  if (Array.isArray(tx.items) && tx.items.length) bits.push(tx.items.map((item) => String(item)).join("、"));
  if (typeof tx.purpose === "string" && tx.purpose.trim()) bits.push(tx.purpose.trim());
  return bits.join(" ");
}

function presetText(value) {
  return typeof value === "string" && value.trim() ? value : "";
}

// セグメント1が空なら AIハンド にする。AIハンド決済用の行は空のままにしない。
function withSegment1(memo) {
  return {
    purpose: memo.purpose,
    seg1: presetText(memo.seg1) || "AIハンド",
    seg2: memo.seg2,
    category: memo.category,
    content: memo.content,
  };
}

// 行に memoDefault があるときは、空でない欄だけそれを使う。空欄は内容文から組んだ初期値に戻す。
export function memoDefaults(tx) {
  const seed = initialMemo(memoSeedText(tx));
  const preset = tx && tx.memoDefault;
  if (!preset || typeof preset !== "object" || Array.isArray(preset) || !MEMO_FIELDS.every((field) => typeof preset[field] === "string")) {
    return withSegment1(seed);
  }
  return withSegment1({
    purpose: presetText(preset.purpose) || seed.purpose,
    seg1: presetText(preset.seg1) || seed.seg1,
    seg2: presetText(preset.seg2) || seed.seg2,
    category: presetText(preset.category) || seed.category,
    content: presetText(preset.content) || seed.content,
  });
}

export function loadMemoDrafts(raw) {
  if (!raw) return {};
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!parsed || parsed.version !== 1 || typeof parsed.memos !== "object" || parsed.memos === null || Array.isArray(parsed.memos)) {
    return {};
  }
  const memos = Object.create(null);
  for (const [id, value] of Object.entries(parsed.memos)) {
    if (id === "__proto__" || id === "prototype" || id === "constructor") continue;
    const draft = sanitizeMemoDraft(value);
    if (draft) memos[id] = draft;
  }
  return memos;
}

function sanitizeMemoDraft(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const draft = {};
  for (const field of MEMO_FIELDS) {
    if (typeof value[field] !== "string") return null;
    draft[field] = value[field];
  }
  return draft;
}

export function formatMemoText(memo) {
  return [
    `用途：${memo.purpose}`,
    `セグメント1：${memo.seg1}`,
    `セグメント2：${memo.seg2}`,
    `分類：${memo.category}`,
    `内容：${memo.content}`,
  ].join("\n");
}

export function buildExecutionRequest({ transactionId, slackThread, memo, savedAt, updatedAt = savedAt }) {
  return {
    transactionId,
    slackThread,
    memoLines: formatMemoText(memo).split("\n"),
    savedAt,
    updatedAt,
    status: "未実行",
    requestId: null,
    errorMessage: "",
    acceptedAt: null,
    pollAttempts: 0,
    lastCheckedAt: null,
    result: null,
  };
}

export function isExecutionRequest(id, request) {
  return migrateExecutionRequest(id, request) !== null;
}

export function migrateExecutionRequest(id, request) {
  if (!request || typeof request !== "object" || Array.isArray(request)) return null;
  if (Object.keys(request).some((key) => !REQUEST_KEYS.includes(key))) return null;
  if (request.transactionId !== id) return null;
  if (typeof request.slackThread !== "string" || !request.slackThread.startsWith("https://app.slack.com/")) return null;
  if (!Array.isArray(request.memoLines) || request.memoLines.length !== 5) return null;
  if (!request.memoLines.every((line) => typeof line === "string")) return null;
  if (!REQUEST_STATUSES.includes(request.status)) return null;
  if (typeof request.savedAt !== "string" || Number.isNaN(Date.parse(request.savedAt))) return null;
  if (request.updatedAt !== undefined && (typeof request.updatedAt !== "string" || Number.isNaN(Date.parse(request.updatedAt)))) {
    return null;
  }
  if (request.requestId !== undefined && request.requestId !== null && typeof request.requestId !== "string") return null;
  if (request.errorMessage !== undefined && typeof request.errorMessage !== "string") return null;
  if (!isOptionalIso(request.acceptedAt) || !isOptionalIso(request.lastCheckedAt)) return null;
  if (request.pollAttempts !== undefined && (!Number.isInteger(request.pollAttempts) || request.pollAttempts < 0)) return null;
  const result = request.result === undefined || request.result === null ? null : validateResult(request.result);
  if (request.result !== undefined && request.result !== null && !result) return null;
  const migrated = {
    transactionId: request.transactionId,
    slackThread: request.slackThread,
    memoLines: request.memoLines.slice(),
    savedAt: request.savedAt,
    updatedAt: request.updatedAt || request.savedAt,
    status: request.status,
    requestId: request.requestId || null,
    errorMessage: request.errorMessage || "",
    acceptedAt: request.acceptedAt || null,
    pollAttempts: request.pollAttempts || 0,
    lastCheckedAt: request.lastCheckedAt || null,
    result,
  };
  if (migrated.status === "送信中") {
    migrated.status = "エラー";
    migrated.errorMessage = migrated.errorMessage || "送信結果が残っていません。同じ依頼IDで再試行できます。";
  }
  // v2 までの「受付済み」は受付時刻を持たない。最終更新を受付時刻とみなし、結果の確認対象にする。
  if (migrated.status === "受付済み" && !migrated.acceptedAt) migrated.acceptedAt = migrated.updatedAt;
  // 結果のない終了状態はありえないので、結果待ちに戻す（表示は確認後まで出さない）。
  if (TERMINAL_REQUEST_STATUSES.includes(migrated.status) && !migrated.result) {
    migrated.status = migrated.acceptedAt ? "処理中" : "エラー";
  }
  if (!TERMINAL_REQUEST_STATUSES.includes(migrated.status)) migrated.result = null;
  if (migrated.result && RESULT_LABELS[migrated.result.status] !== migrated.status) return null;
  return migrated;
}

export function loadStoredRequests(raw) {
  if (!raw) return {};
  const parsed = JSON.parse(raw);
  if (!parsed || ![1, 2, STORAGE_VERSION].includes(parsed.version)) return {};
  if (typeof parsed.requests !== "object" || parsed.requests === null || Array.isArray(parsed.requests)) return {};
  const requests = {};
  for (const [id, request] of Object.entries(parsed.requests)) {
    const migrated = migrateExecutionRequest(id, request);
    if (migrated) requests[id] = migrated;
  }
  return requests;
}

export function slackChannelId(url) {
  return SLACK_THREAD_PATTERN.test(url) ? SLACK_CHANNEL_ID : "";
}

export function isAllowedSlackThread(url, transactions, transactionId) {
  const tx = transactions.find((row) => row.id === transactionId);
  if (!tx || url !== tx.slack) return false;
  return SLACK_THREAD_PATTERN.test(url);
}

export function normalizeGasUrl(value) {
  if (typeof value !== "string") return "";
  const gasUrl = value.trim();
  if (!gasUrl) return "";
  try {
    const parsed = new URL(gasUrl);
    const localhost = parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost";
    if (parsed.protocol === "https:") return parsed.toString();
    if (parsed.protocol === "http:" && localhost) return parsed.toString();
    return "";
  } catch {
    return "";
  }
}

export function createRequestId() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return `req-${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`;
}

export function resolveRequestId(previous, memoLines, createId = createRequestId) {
  const sameMemo = Boolean(
    previous
    && previous.requestId
    && previous.memoLines.join("\n") === memoLines.join("\n"),
  );
  // 失敗した依頼を同じメモでもう一度押したときは、新しい依頼として新しいIDを振る（GASは同じIDを重複として捨てるため）。
  if (sameMemo && previous.status !== "未実行" && previous.status !== "失敗") return previous.requestId;
  return createId();
}

export function buildGasPayload(request) {
  const payload = {
    requestId: request.requestId,
    transactionId: request.transactionId,
    slackThread: request.slackThread,
    memoLines: request.memoLines.slice(),
    savedAt: request.savedAt,
  };
  const keys = Object.keys(payload);
  if (keys.length !== PAYLOAD_KEYS.length || PAYLOAD_KEYS.some((key) => !keys.includes(key))) {
    throw new Error("payload keys");
  }
  if (!Array.isArray(payload.memoLines) || payload.memoLines.length !== 5) throw new Error("memo lines");
  if (payload.memoLines.some((line) => typeof line !== "string")) throw new Error("memo lines");
  if (typeof payload.savedAt !== "string" || Number.isNaN(Date.parse(payload.savedAt))) throw new Error("savedAt");
  return payload;
}

export function buildInstructionPayload({ requestId, text, savedAt }) {
  const body = typeof text === "string" ? text.trim() : "";
  if (!body) throw new Error("empty");
  if (body.length > INSTRUCTION_TEXT_MAX) throw new Error("text length");
  if (!isRequestId(requestId)) throw new Error("requestId");
  if (typeof savedAt !== "string" || Number.isNaN(Date.parse(savedAt))) throw new Error("savedAt");
  const payload = { kind: "instruction", requestId, text: body, savedAt };
  const keys = Object.keys(payload);
  if (keys.length !== INSTRUCTION_KEYS.length || INSTRUCTION_KEYS.some((key) => !keys.includes(key))) {
    throw new Error("payload keys");
  }
  if ("memoLines" in payload || "transactionId" in payload || "slackThread" in payload) {
    throw new Error("memo fields");
  }
  return payload;
}

export function encodeGasBody(payload) {
  return new URLSearchParams({ payload: JSON.stringify(payload) }).toString();
}

export async function postGasPayload(gasUrl, payload, fetchImpl = globalThis.fetch) {
  if (!normalizeGasUrl(gasUrl)) throw new Error("unconfigured");
  const response = await fetchImpl(gasUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: encodeGasBody(payload),
    mode: "cors",
    credentials: "omit",
    redirect: "follow",
    cache: "no-store",
  });
  const text = await response.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = null;
  }
  if (!response.ok || !data || data.ok !== true) {
    const error = new Error(data && data.ok === false ? "rejected" : "abnormal-response");
    error.serverError = data && typeof data.error === "string" ? data.error : "";
    error.httpStatus = response.status;
    throw error;
  }
  if (typeof data.requestId === "string" && data.requestId !== payload.requestId) {
    const error = new Error("request-id-mismatch");
    error.serverError = "";
    error.httpStatus = response.status;
    throw error;
  }
  return data;
}

export function requestStateText(request, configured) {
  if (!request) return "";
  if (request.status === "送信中") return "送信中。受付APIへ実行依頼を送っています。";
  if (request.status === "受付済み") return "受付済み。証憑ゲッターロボへ受け渡しました。実行結果を確認します。";
  if (request.status === "処理中") return "処理中。証憑ゲッターロボの実行結果を確認しています。";
  if (request.status === "確認停止") return "結果待ち。実行結果がまだ届いていないため、自動確認を停止しました。「結果を再確認」で確認できます。";
  if (TERMINAL_REQUEST_STATUSES.includes(request.status) && request.result) return resultHeadline(request.result);
  if (request.status === "エラー") return "エラー。受付APIの応答を確認できませんでした。同じ依頼IDで再試行できます。";
  if (!configured) return "未実行。受付URLが未設定のため、実行は行われていません。";
  return "未実行。実行は行われていません。";
}

function isOptionalIso(value) {
  if (value === undefined || value === null) return true;
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

export function resultCheckedText(request) {
  if (!request || !request.lastCheckedAt) return "";
  return `最終確認: ${formatJst(request.lastCheckedAt)}`;
}
