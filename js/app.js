import {
  COPY_SUCCESS_MS,
  COMBINED_STATES,
  DRIVE_STATES,
  FILTERS,
  SLACK_STATES,
  TODO_FILTER,
  combinedState,
  isInScope,
  stateMatrix,
  todoTransactions,
  actionSummary,
  attachmentResultView,
  countOf,
  shareRestrictionRemark,
  filterTransactions,
  formatMemoText,
  formatYen,
  loadMemoDrafts,
  MEMO_FIELDS,
  MEMO_STORAGE_KEY,
  memoDefaults,
  statusTone,
  sumOf,
} from "./logic.js";
import { ledgerAcquiredAt, normalizeAcquiredAt } from "./acquired-at.js";
import { memoTone } from "./memo-presence.js";

const LOCAL_ONLY_NOTE = "Slackの参照・メモ追加・証憑添付はブラウザのみ。API・MCP・Webhook等の連携機能は使用しません。";
const OPS_MEMO_LEAD = "運用メモ";
const TABLE_COLUMNS = 11;

const state = {
  ledger: null,
  filter: "すべて",
  memos: {},
  copiedId: null,
  copySeq: 0,
  copyTimer: 0,
};

const app = document.querySelector("#app");

init().catch((error) => {
  console.error(error);
  app.textContent = "台帳を読み込めませんでした。";
  document.body.dataset.ready = "error";
});

async function init() {
  const response = await fetch(new URL("../data/ledger.json", import.meta.url));
  if (!response.ok) throw new Error(`ledger ${response.status}`);
  state.ledger = await response.json();
  const drafts = readMemoDrafts();
  for (const tx of state.ledger.transactions) {
    state.memos[tx.id] = drafts[tx.id] ? { ...drafts[tx.id] } : memoDefaults(tx);
  }
  render();
  app.addEventListener("click", onClick);
  app.addEventListener("input", onInput);
  document.body.dataset.ready = "true";
}

function render() {
  const { ledger } = state;
  app.replaceChildren();

  const header = el("header", { class: "page-header" });
  header.append(
    el("h1", {}, ledger.title),
    el("p", { class: "summary" }, ledger.summary),
    el("p", { class: "lead" }, ledger.lead),
    renderAcquiredAt(ledger),
    renderPolicy(),
    renderInstruction(),
  );
  app.append(
    header,
    renderAttachmentResult(ledger),
    renderActionCount(ledger),
    renderMatrix(ledger),
    renderTodo(ledger),
    renderMetrics(),
    renderAggregation(),
  );

  const list = el("section", { "aria-labelledby": "tx-heading" });
  list.append(
    el("h2", { id: "tx-heading" }, "取引一覧"),
    renderFilters(),
    el("div", { class: "tx-scroll" }, renderTable()),
  );
  const empty = el("p", { class: "empty", "data-empty": "" }, "該当する取引はありません。");
  empty.hidden = filterTransactions(ledger.transactions, state.filter).length !== 0;
  list.append(empty);
  app.append(list);

  const detailIntro = el("section");
  detailIntro.append(
    el("h2", {}, ledger.detailHeading),
    el("p", { class: "detail-intro" }, ledger.detailIntro),
  );
  app.append(detailIntro);

  for (const detail of ledger.details) app.append(renderDetail(detail));

  const caution = el("section", { class: "caution" });
  caution.append(el("h2", {}, ledger.cautionHeading), el("p", {}, ledger.caution));
  app.append(caution);
  // 操作部と件数・取引表を先に出す。チェック履歴は台帳の並び（新しい順）のまま、注意と運用メモの後に固定する。
  appendTrailingCallouts(ledger.callouts);
}

function appendTrailingCallouts(callouts) {
  const items = Array.isArray(callouts) ? callouts : [];
  for (const callout of items) {
    if (isOpsMemo(callout)) app.append(renderCallout(callout));
  }
  for (const callout of items) {
    if (isCheckLog(callout)) app.append(renderCallout(callout));
  }
}

function isOpsMemo(callout) {
  return Boolean(callout) && callout.lead === OPS_MEMO_LEAD;
}

function isCheckLog(callout) {
  return Boolean(callout) && !isOpsMemo(callout);
}

function renderCallout(callout) {
  const attrs = { class: `callout ${callout.tone}` };
  if (isOpsMemo(callout)) attrs["data-ops-memo"] = "";
  if (isCheckLog(callout)) attrs["data-check-log"] = "";
  const box = el("aside", attrs);
  box.append(el("strong", {}, callout.lead), el("p", {}, callout.body));
  return box;
}

function renderAcquiredAt(ledger) {
  const acquired = ledgerAcquiredAt(ledger);
  const recorded = acquired.source === "asOf"
    ? ledger.asOf
    : acquired.source === "memoCheck.asOf"
      ? ledger.memoCheck.asOf
      : undefined;
  const box = el("div", { class: "acquired-at" });
  const line = el("p", { "data-acquired-at": "" });
  line.append(
    el("span", {}, "最終取得日時"),
    document.createTextNode(" "),
    el("time", { "data-acquired-value": "", datetime: recorded }, acquired.text),
  );
  box.append(line);
  if (typeof ledger.dataAcquiredAtLabel === "string" && ledger.dataAcquiredAtLabel.trim()) {
    box.append(el("p", { class: "acquired-note" }, ledger.dataAcquiredAtLabel));
  }
  const pdfRaw = ledger.evidencePatrol && ledger.evidencePatrol.lastSuccessfulAcquisitionAt;
  const pdf = normalizeAcquiredAt(pdfRaw);
  if (pdf) {
    const pdfLine = el("p", { "data-pdf-saved-at": "" });
    pdfLine.append(
      el("span", {}, "証憑PDF取得成功"),
      document.createTextNode(" "),
      el("time", { datetime: pdfRaw }, pdf),
    );
    box.append(pdfLine);
  }
  return box;
}

function renderPolicy() {
  const box = el("aside", { class: "callout info", "data-local-only": "" });
  box.append(
    el("strong", {}, "連携機能は使いません"),
    el("p", {}, LOCAL_ONLY_NOTE),
    el("p", {}, "秘密情報やトークンは送りません。"),
  );
  return box;
}

function renderInstruction() {
  const box = el("form", { class: "instruction-box", "data-instruction-form": "" });
  box.addEventListener("submit", (event) => event.preventDefault());
  const area = el("textarea", {
    id: "instruction-text",
    name: "instruction",
    rows: "4",
    "data-instruction": "",
    autocomplete: "off",
    autocapitalize: "sentences",
    enterkeyhint: "enter",
    inputmode: "text",
  });
  box.append(
    el("label", { for: "instruction-text" }, "手元のメモ"),
    area,
    el("p", { class: "instruction-note", "data-instruction-status": "" }, "この欄はブラウザの中だけです。送信しません。"),
  );
  return box;
}

function renderAttachmentResult(ledger) {
  const view = attachmentResultView(ledger);
  if (!view) return el("div");
  const section = el("section", { class: "attachment-result", "data-attachment-result": "" });
  const summary = el("aside", { class: view.manual ? "callout info" : "callout warning" });
  summary.append(
    el("strong", {}, "今回の添付結果"),
    el("p", {}, view.manual
      ? view.note
      : "連携経由の添付が共有制限で拒否された。"),
    el("p", { "data-attachment-counts": "" }, `成功${view.succeeded}件／未完了${view.incomplete}件`),
    el("p", { "data-attachment-checked": "" }, `確認時刻 ${view.checkedAt}`),
  );
  if (!view.manual) {
    summary.append(el("p", {}, "証憑のDrive保存とSlackへの添付は別です。ここに出した取引は保存済みで、添付は未完了です。登録完了にはしていません。"));
  }
  section.append(summary);
  for (const tx of view.rows) {
    const article = el("article", { class: "detail", "data-unattached": tx.id });
    article.append(el("h2", {}, `${tx.datetime} ${tx.merchant}`));
    const props = el("dl", { class: "props" });
    props.append(el("dt", {}, "注文"), el("dd", {}, tx.orderNumber || ""));
    props.append(el("dt", {}, "金額"), el("dd", {}, tx.amount));
    props.append(el("dt", {}, "添付"), el("dd", {}, "添付試行済み・共有制限で未添付"));
    const drive = el("dd", {});
    drive.append(evidenceLink(tx.drive, "保存済みの証憑"));
    props.append(el("dt", {}, "Drive証憑"), drive);
    const slack = el("dd", {});
    slack.append(evidenceLink(tx.slack, "取引スレッド"));
    props.append(el("dt", {}, "Slack"), slack);
    article.append(props);
    section.append(article);
  }
  return section;
}

function renderActionCount(ledger) {
  const summary = actionSummary(ledger.transactions);
  if (!summary.inScope) {
    return el(
      "p",
      { class: "action-count", "data-action-count": "" },
      `要処理 ${summary.action}件。登録完了${summary.done}件。除外${summary.excluded}件（返金${summary.refund}件、本人以外の課金${summary.notOwner}件）は含めません。`,
    );
  }
  return el(
    "p",
    { class: "action-count", "data-action-count": "" },
    `対象${summary.inScope}件のうち、Slackで要対応 ${summary.slackTodo}件（メモなし・証憑なし${summary.slack["メモなし・証憑なし"]}件、メモあり・証憑なし${summary.slack["メモあり・証憑なし"]}件、メモなし・証憑あり${summary.slack["メモなし・証憑あり"]}件）。Slackは済みでDrive保存だけ残り${summary.driveOnly}件。完了（メモあり・証憑あり／証憑ゲット済）${summary.done}件。Drive証憑未ゲットは計${summary.driveMissing}件。除外${summary.excluded}件（返金${summary.refund}件、本人以外の課金${summary.notOwner}件、確認決済¥0 ${summary.confirmZero}件）は含めません。`,
  );
}

// Slack 4区分 × Drive 2区分の件数表。セルを押すとその組み合わせで取引一覧を絞り込む。
function renderMatrix(ledger) {
  const model = ledger.statusModel;
  const section = el("section", { class: "matrix-section", "aria-labelledby": "matrix-heading", "data-state-matrix": "" });
  section.append(el("h2", { id: "matrix-heading" }, "Slack × Drive の状態（4×2）"));
  if (model && typeof model.source === "string") section.append(el("p", { class: "matrix-note" }, model.source));
  const table = el("table", { class: "matrix-table panel" });
  const head = el("tr");
  head.append(el("th", { scope: "col" }, "Slackのスレッド ＼ Driveの証憑"));
  for (const drive of DRIVE_STATES) head.append(el("th", { scope: "col", class: "num" }, drive));
  head.append(el("th", { scope: "col", class: "num" }, "計"));
  table.append(el("caption", { class: "sr-only" }, "Slackの4区分とDriveの2区分の組み合わせ件数"), el("thead", {}, head));
  const body = el("tbody");
  const rows = stateMatrix(ledger.transactions);
  const driveTotals = DRIVE_STATES.map(() => 0);
  for (const row of rows) {
    const tr = el("tr", { "data-matrix-row": row.slackState });
    const th = el("th", { scope: "row" });
    th.append(statusPill(row.slackState));
    tr.append(th);
    row.cells.forEach((cellData, index) => {
      driveTotals[index] += cellData.count;
      const label = combinedState(row.slackState, cellData.driveState);
      const td = el("td", { class: "num", "data-matrix-cell": label });
      td.append(el("button", {
        type: "button",
        class: `matrix-btn ${cellData.count ? statusTone(label) : "neutral"}`,
        "data-filter": label,
        "aria-pressed": state.filter === label ? "true" : "false",
        "aria-label": `${label} ${cellData.count}件で絞り込む`,
      }, String(cellData.count)));
      tr.append(td);
    });
    tr.append(el("td", { class: "num" }, String(row.total)));
    body.append(tr);
  }
  const foot = el("tr", { class: "matrix-total" });
  foot.append(el("th", { scope: "row" }, "計"));
  for (const total of driveTotals) foot.append(el("td", { class: "num" }, String(total)));
  foot.append(el("td", { class: "num" }, String(driveTotals.reduce((a, b) => a + b, 0))));
  body.append(foot);
  table.append(body);
  section.append(table);
  if (model && typeof model.memoRule === "string") section.append(el("p", { class: "matrix-note" }, `メモの数え方：${model.memoRule}`));
  if (model && typeof model.evidenceRule === "string") section.append(el("p", { class: "matrix-note" }, `証憑の数え方：${model.evidenceRule}`));
  return section;
}

// Slackの「メモなし・証憑なし」「メモあり・証憑なし」を無くすためのやることリスト。
function renderTodo(ledger) {
  const section = el("section", { class: "todo-section", "aria-labelledby": "todo-heading", "data-todo": "" });
  const todo = todoTransactions(ledger.transactions);
  section.append(
    el("h2", { id: "todo-heading" }, `やることリスト：Slackの証憑なしを無くす（${todo.length}件）`),
    el("p", { class: "matrix-note" }, "メモなし・証憑なしを先に、次にメモあり・証憑なしを並べます。Driveにある証憑はそのままSlackに添付できます。メモ案は5項目で、コピーしてスレッドに貼れます。この画面からは送信しません。"),
  );
  for (const slack of ["メモなし・証憑なし", "メモあり・証憑なし"]) {
    const rows = todo.filter((tx) => tx.slackState === slack);
    const group = el("div", { class: "todo-group", "data-todo-group": slack });
    const title = el("h3", {});
    title.append(statusPill(slack), document.createTextNode(` ${rows.length}件`));
    group.append(title);
    for (const tx of rows) group.append(renderTodoItem(tx));
    section.append(group);
  }
  const memoOnly = ledger.transactions.filter((tx) => isInScope(tx) && tx.slackState === "メモなし・証憑あり");
  if (memoOnly.length) {
    const fold = el("details", { class: "todo-fold", "data-todo-group": "メモなし・証憑あり" });
    fold.append(el("summary", {}, `参考：メモを投稿すれば済む（メモなし・証憑あり）${memoOnly.length}件`));
    for (const tx of memoOnly) fold.append(renderTodoItem(tx));
    section.append(fold);
  }
  const driveOnly = ledger.transactions.filter((tx) => isInScope(tx) && tx.slackState === "メモあり・証憑あり" && tx.driveState === "証憑未ゲット");
  if (driveOnly.length) {
    const fold = el("details", { class: "todo-fold", "data-todo-group": "Drive保存のみ" });
    fold.append(el("summary", {}, `参考：Slackは済み、Driveへの保存だけ残り ${driveOnly.length}件`));
    for (const tx of driveOnly) fold.append(renderTodoItem(tx));
    section.append(fold);
  }
  return section;
}

function renderTodoItem(tx) {
  const article = el("article", { class: "todo-item", "data-todo-id": tx.id });
  const no = tx.auditNo ? `#${tx.auditNo} ` : "";
  article.append(el("h4", {}, `${no}${tx.datetime} ${tx.merchant} ${tx.amount}`));
  const pills = el("p", { class: "todo-pills" });
  pills.append(statusPill(tx.slackState), document.createTextNode(" "), statusPill(tx.driveState));
  article.append(pills);
  if (textOf(tx.anomaly)) article.append(el("p", { class: "todo-anomaly", "data-anomaly": "" }, `注意：${tx.anomaly}`));
  const props = el("dl", { class: "props" });
  props.append(el("dt", {}, "次の作業"), el("dd", { "data-next-action": "" }, textOf(tx.nextAction)));
  props.append(el("dt", {}, "内容"), el("dd", {}, textOf(tx.content)));
  props.append(el("dt", {}, "Slackメモ"), el("dd", {}, textOf(tx.slackMemoBasis)));
  const driveDd = el("dd", {});
  if (tx.driveFile && typeof tx.driveFile.url === "string") {
    driveDd.append(el("a", { href: tx.driveFile.url, target: "_blank", rel: "noopener noreferrer" }, tx.driveFile.name));
    if (textOf(tx.driveFile.folder)) driveDd.append(el("span", { class: "memo-note" }, `保存場所：${tx.driveFile.folder}`));
  } else {
    driveDd.textContent = "Driveに証憑ファイルなし";
  }
  if (textOf(tx.driveNote)) driveDd.append(el("span", { class: "memo-note" }, tx.driveNote));
  props.append(el("dt", {}, "Drive証憑"), driveDd);
  const slackDd = el("dd", {});
  slackDd.append(slackLink(tx.slack));
  props.append(el("dt", {}, "Slack"), slackDd);
  article.append(props);
  if (tx.slackMemo === "なし") {
    const fold = el("details", { class: "memo-fold", open: "" });
    fold.append(el("summary", {}, "メモ案（5項目）"), renderMemo(tx, "todo-memo"));
    article.append(fold);
  }
  return article;
}

function textOf(value) {
  return typeof value === "string" ? value : "";
}

function evidenceLink(url, label) {
  if (typeof url !== "string" || !url.startsWith("https://")) return el("span", {}, url || "");
  return el("a", { href: url, target: "_blank", rel: "noopener noreferrer" }, label);
}

function renderMetrics() {
  const wrap = el("div", { class: "metrics" });
  for (const status of FILTERS.slice(1)) {
    const card = el("article", { class: `metric ${statusTone(status)}` });
    card.append(el("b", {}, String(countOf(state.ledger.transactions, status))), el("span", {}, status));
    wrap.append(card);
  }
  return wrap;
}

function renderAggregation() {
  const section = el("section", { "aria-labelledby": "agg-heading" });
  const table = el("table", { class: "agg-table panel" });
  const head = el("tr");
  head.append(el("th", { scope: "col" }, "区分"), el("th", { scope: "col", class: "num" }, "件数"), el("th", { scope: "col", class: "num" }, "金額"));
  table.append(el("caption", { class: "sr-only" }, "ステータス別の件数と金額"), el("thead", {}, head));
  const body = el("tbody");
  const rows = [["すべて", state.ledger.transactions.length, sumOf(state.ledger.transactions)]];
  for (const status of FILTERS.slice(1)) {
    rows.push([status, countOf(state.ledger.transactions, status), sumOf(state.ledger.transactions, status)]);
  }
  for (const status of COMBINED_STATES) {
    rows.push([status, countOf(state.ledger.transactions, status), sumOf(state.ledger.transactions, status)]);
  }
  for (const [label, count, amount] of rows) {
    const tr = el("tr");
    tr.append(el("td", {}, label), el("td", { class: "num" }, String(count)), el("td", { class: "num" }, formatYen(amount)));
    body.append(tr);
  }
  table.append(body);
  section.append(el("h2", { id: "agg-heading" }, "集計"), table);
  return section;
}

function renderFilters() {
  const group = el("div", { class: "filters", role: "group", "aria-label": "ステータスフィルタ" });
  for (const filter of FILTERS) {
    const count = filter === "すべて"
      ? state.ledger.transactions.length
      : countOf(state.ledger.transactions, filter);
    const button = el("button", {
      type: "button",
      "data-filter": filter,
      "aria-pressed": filter === state.filter ? "true" : "false",
    });
    button.append(document.createTextNode(filter), el("span", { class: "count" }, String(count)));
    group.append(button);
  }
  return group;
}

function renderTable() {
  const table = el("table", { class: "tx-table panel" });
  const head = el("tr");
  const columns = [
    ["No.", "num"],
    ["日時", ""],
    ["利用先", ""],
    ["金額", "num"],
    ["内容", ""],
    ["ステータス（Slack／Drive）", ""],
    ["メモ", ""],
    ["次の作業", ""],
    ["Slack", ""],
    ["Drive証憑", ""],
    ["備考", ""],
  ];
  for (const [label, className] of columns) {
    head.append(el("th", { scope: "col", class: className }, label));
  }
  table.append(el("caption", { class: "sr-only" }, "取引一覧"), el("thead", {}, head));
  const body = el("tbody", { "data-tx-body": "" });
  for (const tx of filterTransactions(state.ledger.transactions, state.filter)) {
    body.append(renderRow(tx), renderMemoRow(tx));
  }
  table.append(body);
  return table;
}

// 各取引行の直下に、詳細カードと同じ5欄のメモ入力を畳んで置く。ステータスでは分けない。
function renderMemoRow(tx) {
  const tr = el("tr", { class: "memo-row", "data-memo-row": tx.id });
  const td = el("td", { colspan: String(TABLE_COLUMNS) });
  const details = el("details", { class: "memo-fold" });
  details.append(el("summary", {}, "メモ作成"), renderMemo(tx, "row-memo"));
  td.append(details);
  tr.append(td);
  return tr;
}

function renderRow(tx) {
  const tr = el("tr", { "data-tx-id": tx.id });
  tr.append(
    cell("No.", tx.auditNo ? String(tx.auditNo) : "", "num"),
    cell("日時", tx.datetime),
    cell("利用先", tx.merchant),
    cell("金額", tx.amount, "num"),
    cell("内容", tx.content),
    cell("ステータス", null, "", renderStatusCell(tx)),
    renderMemoStatus(tx),
    cell("次の作業", textOf(tx.nextAction), "next-action"),
    cell("Slack", null, "", slackLink(tx.slack)),
    renderDrive(tx),
    cell("備考", remarkText(tx), "remark"),
  );
  return tr;
}

function renderStatusCell(tx) {
  if (!isInScope(tx)) return statusPill(tx.status);
  const wrap = el("div", { class: "state-pair", "data-combined-state": tx.status });
  wrap.append(
    el("span", { class: "state-axis" }, "Slack"),
    statusPill(tx.slackState),
    el("span", { class: "state-axis" }, "Drive"),
    statusPill(tx.driveState),
  );
  return wrap;
}

function remarkText(tx) {
  const parts = [];
  if (textOf(tx.anomaly)) parts.push(`注意：${tx.anomaly}`);
  if (textOf(tx.driveNote)) parts.push(tx.driveNote);
  const share = shareRestrictionRemark(tx);
  if (share) parts.push(share);
  return parts.join(" / ");
}

function renderMemoStatus(tx) {
  if (isInScope(tx)) {
    const wrap = el("div", {});
    const label = tx.slackMemo === "あり" ? "メモあり" : "メモなし";
    wrap.append(el("span", { class: `status ${tx.slackMemo === "あり" ? "success" : "warning"}` }, label));
    if (textOf(tx.slackMemoBasis)) wrap.append(el("span", { class: "memo-note" }, tx.slackMemoBasis));
    return cell("メモ", null, "", wrap);
  }
  const status = tx.memoStatus || "未確認";
  const notices = Array.isArray(tx.memoEvidence) ? tx.memoEvidence : [];
  const wrap = el("div", {});
  wrap.append(el("span", { class: `status ${memoTone(status)}` }, status));
  if (status === "あり") wrap.append(el("span", { class: "memo-note" }, `完了通知${notices.length}件`));
  return cell("メモ", null, "", wrap);
}

function renderDetail(detail) {
  const tx = state.ledger.transactions.find((row) => row.id === detail.transactionId);
  const article = el("article", { class: "detail", "data-detail": tx.id });
  article.append(el("h2", {}, detail.heading), el("p", { class: "detail-intro" }, detail.intro));

  const props = el("dl", { class: "props" });
  for (const item of detail.properties) {
    props.append(el("dt", {}, item.label));
    const dd = el("dd", {});
    if (item.kind === "slack") dd.append(slackLink(item.value));
    else if (item.label === "ステータス") dd.append(statusPill(item.value));
    else dd.textContent = item.value;
    props.append(dd);
  }
  article.append(props);
  if (detail.image) article.append(renderImage(detail.image));
  article.append(renderMemo(tx));
  return article;
}

function renderMemo(tx, idPrefix = "memo") {
  const memo = state.memos[tx.id];
  const box = el("div", { class: "memo", "data-memo-card": tx.id });
  const fields = [
    ["purpose", "用途："],
    ["seg1", "セグメント1："],
    ["seg2", "セグメント2："],
    ["category", "分類："],
    ["content", "内容："],
  ];
  for (const [field, label] of fields) {
    const id = `${idPrefix}-${tx.id}-${field}`;
    const wrap = el("label", { class: "memo-field", for: id });
    const input = el("input", {
      id,
      type: "text",
      value: memo[field],
      autocomplete: "off",
      "data-memo-id": tx.id,
      "data-memo-field": field,
    });
    wrap.append(el("span", {}, label), input);
    box.append(wrap);
  }

  const actions = el("div", { class: "memo-actions" });
  const noteId = `${idPrefix}-exec-note-${tx.id}`;
  actions.append(
    el("button", { type: "button", class: "btn primary", "data-copy": tx.id }, "クリップボードにコピー"),
    el("button", { type: "button", class: "btn secondary tiny", "data-memo-reset": tx.id }, "初期値に戻す"),
  );
  const status = el("p", { class: "copy-status", "data-copy-status": "", role: "status" }, "");
  status.hidden = true;
  const fallback = el("div", { class: "copy-fallback", "data-copy-fallback": "" });
  fallback.hidden = true;
  fallback.append(
    el("p", {}, "自動コピーに失敗しました。下の5行を選択してコピーしてください。"),
    el("textarea", { readonly: "", "data-copy-fallback-text": "" }),
  );
  box.append(actions, status, fallback, el("p", { class: "exec-note", id: noteId }, "このメモはブラウザの中だけです。編集内容はこのブラウザに残ります。送信しません。"));
  return box;
}

function renderImage(image) {
  const figure = el("figure", { class: image.readable ? "shot" : "shot is-damaged" });
  if (!image.readable) figure.append(el("p", { class: "shot-note" }, image.notice));
  figure.append(el("img", {
    src: image.src,
    alt: image.alt,
    width: String(image.width),
    height: String(image.height),
  }));
  return figure;
}

function onClick(event) {
  const filterButton = event.target.closest("[data-filter]");
  if (filterButton) {
    state.filter = filterButton.dataset.filter;
    paintFilter();
    if (filterButton.classList.contains("matrix-btn")) {
      const heading = app.querySelector("#tx-heading");
      if (heading && typeof heading.scrollIntoView === "function") heading.scrollIntoView({ block: "start" });
    }
    return;
  }
  const resetButton = event.target.closest("[data-memo-reset]");
  if (resetButton) {
    event.preventDefault();
    resetMemo(resetButton.dataset.memoReset);
    return;
  }
  const copyButton = event.target.closest("[data-copy]");
  if (copyButton) {
    event.preventDefault();
    copyMemo(copyButton.dataset.copy, copyButton.closest("[data-memo-card]"));
  }
}

function onInput(event) {
  const input = event.target.closest("[data-memo-field]");
  if (!input) return;
  const id = input.dataset.memoId;
  const field = input.dataset.memoField;
  if (!state.memos[id]) return;
  state.memos[id][field] = input.value;
  for (const node of app.querySelectorAll(`[data-memo-id="${CSS.escape(id)}"][data-memo-field="${CSS.escape(field)}"]`)) {
    if (node !== input) node.value = input.value;
  }
  persistMemos();
}

function paintFilter() {
  for (const button of app.querySelectorAll("[data-filter]")) {
    button.setAttribute("aria-pressed", button.dataset.filter === state.filter ? "true" : "false");
  }
  const body = app.querySelector("[data-tx-body]");
  body.replaceChildren();
  const rows = filterTransactions(state.ledger.transactions, state.filter);
  for (const tx of rows) body.append(renderRow(tx), renderMemoRow(tx));
  app.querySelector("[data-empty]").hidden = rows.length !== 0;
}

function copyMemo(id, card) {
  if (!card || !state.memos[id]) return;
  const text = formatMemoText(state.memos[id]);
  const legacyOk = execCommandCopy(text);
  const clipboard = navigator.clipboard;
  if (legacyOk) {
    hideFallback(card);
    markCopied(card);
    if (clipboard && typeof clipboard.writeText === "function") {
      clipboard.writeText(text).catch(() => {});
    }
    return;
  }
  if (clipboard && typeof clipboard.writeText === "function") {
    clipboard.writeText(text).then(
      () => {
        hideFallback(card);
        markCopied(card);
      },
      () => copyWithClipboardItem(card, text),
    );
    return;
  }
  copyWithClipboardItem(card, text);
}

function copyWithClipboardItem(card, text) {
  const clipboard = navigator.clipboard;
  if (clipboard && typeof clipboard.write === "function" && typeof ClipboardItem !== "undefined") {
    const item = new ClipboardItem({ "text/plain": new Blob([text], { type: "text/plain" }) });
    clipboard.write([item]).then(
      () => {
        hideFallback(card);
        markCopied(card);
      },
      () => showFallback(card, text),
    );
    return;
  }
  showFallback(card, text);
}

function execCommandCopy(text) {
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.top = "0";
  area.style.left = "0";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.focus();
  area.select();
  area.setSelectionRange(0, text.length);
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  area.remove();
  return ok;
}

function markCopied(card) {
  state.copiedId = card?.dataset.memoCard || null;
  state.copySeq += 1;
  const seq = state.copySeq;
  for (const node of app.querySelectorAll("[data-copy-status]")) {
    const active = node.closest("[data-memo-card]") === card;
    node.hidden = !active;
    node.textContent = active ? "コピーしました" : "";
  }
  window.clearTimeout(state.copyTimer);
  state.copyTimer = window.setTimeout(() => {
    if (seq !== state.copySeq) return;
    state.copiedId = null;
    for (const node of app.querySelectorAll("[data-copy-status]")) {
      node.hidden = true;
      node.textContent = "";
    }
  }, COPY_SUCCESS_MS);
}

function hideFallback(card) {
  const node = card?.querySelector("[data-copy-fallback]");
  if (node) node.hidden = true;
}

function showFallback(card, text) {
  for (const node of app.querySelectorAll("[data-copy-status]")) {
    node.hidden = true;
    node.textContent = "";
  }
  state.copiedId = null;
  const fallback = card.querySelector("[data-copy-fallback]");
  const area = fallback.querySelector("[data-copy-fallback-text]");
  area.value = text;
  fallback.hidden = false;
  area.focus();
  area.select();
}

function resetMemo(id) {
  const tx = state.ledger.transactions.find((row) => row.id === id);
  if (!tx || !state.memos[id]) return;
  state.memos[id] = memoDefaults(tx);
  for (const field of MEMO_FIELDS) {
    for (const node of app.querySelectorAll(`[data-memo-id="${CSS.escape(id)}"][data-memo-field="${field}"]`)) {
      node.value = state.memos[id][field];
    }
  }
  for (const card of app.querySelectorAll(`[data-memo-card="${CSS.escape(id)}"]`)) {
    hideFallback(card);
    const status = card.querySelector("[data-copy-status]");
    if (status) {
      status.hidden = true;
      status.textContent = "";
    }
  }
  persistMemos();
}

function readMemoDrafts() {
  try {
    return loadMemoDrafts(localStorage.getItem(MEMO_STORAGE_KEY));
  } catch {
    return {};
  }
}

function persistMemos() {
  const memos = {};
  for (const tx of state.ledger.transactions) {
    const memo = state.memos[tx.id];
    if (!memo) continue;
    const defaults = memoDefaults(tx);
    const edited = MEMO_FIELDS.some((field) => memo[field] !== defaults[field]);
    if (!edited) continue;
    memos[tx.id] = {};
    for (const field of MEMO_FIELDS) memos[tx.id][field] = memo[field];
  }
  try {
    localStorage.setItem(MEMO_STORAGE_KEY, JSON.stringify({ version: 1, memos }));
  } catch {
    // 保存できなくても画面上の編集とコピーはそのまま使える。
  }
}

function renderDrive(tx) {
  if (tx.driveFile && typeof tx.driveFile.url === "string" && tx.driveFile.url.startsWith("https://")) {
    const wrap = el("div", {});
    wrap.append(el("a", { href: tx.driveFile.url, target: "_blank", rel: "noopener noreferrer" }, tx.driveFile.name));
    if (textOf(tx.driveFile.folder)) wrap.append(el("span", { class: "memo-note" }, tx.driveFile.folder));
    return cell("Drive証憑", null, "", wrap);
  }
  if (isInScope(tx) && tx.driveState === "証憑未ゲット") return cell("Drive証憑", "なし");
  if (typeof tx.drive === "string" && tx.drive.startsWith("https://")) {
    return cell("Drive証憑", null, "", el("a", {
      href: tx.drive,
      target: "_blank",
      rel: "noopener noreferrer",
    }, tx.drive));
  }
  return cell("Drive証憑", tx.drive);
}

function slackLink(url) {
  const link = el("a", { href: url, target: "_blank", rel: "noopener noreferrer" }, url);
  return link;
}

function statusPill(status) {
  return el("span", { class: `status ${statusTone(status)}` }, status);
}

function cell(label, text, className = "", node) {
  const attrs = { "data-label": label };
  if (className) attrs.class = className;
  const td = el("td", attrs);
  if (node) td.append(node);
  else td.textContent = text;
  return td;
}

function el(tag, attrs = {}, text) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null) continue;
    if (key === "class") node.className = value;
    else node.setAttribute(key, value === true ? "" : String(value));
  }
  if (text instanceof Node) node.append(text);
  else if (text !== undefined) node.textContent = text;
  return node;
}
