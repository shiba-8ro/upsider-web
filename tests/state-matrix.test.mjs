import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { COMBINED_STATES, DRIVE_STATES, SLACK_STATES, countOf, isInScope, stateMatrix, todoTransactions } from "../js/logic.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ledger = JSON.parse(fs.readFileSync(path.join(root, "data/ledger.json"), "utf8"));
const failures = [];
const check = (condition, message) => { if (!condition) failures.push(message); };
const rows = ledger.transactions.filter(isInScope);
const model = ledger.statusModel;

check(rows.length === model.total, `in-scope rows ${rows.length} match model total ${model.total}`);
check(ledger.transactions.length - rows.length === model.excluded, "excluded rows match the model");
for (const tx of rows) {
  check(tx.status === `${tx.slackState}／${tx.driveState}`, `${tx.id} status is the combined label`);
  check(SLACK_STATES.includes(tx.slackState) && DRIVE_STATES.includes(tx.driveState), `${tx.id} uses the 4x2 vocabulary`);
  check(typeof tx.nextAction === "string" && tx.nextAction.trim() && !tx.nextAction.includes("null"), `${tx.id} has a next action`);
  if (tx.slackMemo === "なし") {
    for (const field of ["purpose", "seg1", "seg2", "category", "content"]) {
      const value = tx.memoDefault && tx.memoDefault[field];
      const unmatchedPurpose = tx.id === "tx-20261212-2253-amazon-5998" && field === "purpose";
      check(
        typeof value === "string" && value.trim() && (unmatchedPurpose ? value === "要確認" : !value.includes("要確認")),
        `${tx.id} memo ${field} is filled`,
      );
    }
  }
}
const matrix = stateMatrix(ledger.transactions);
for (const cell of model.matrix) {
  const row = matrix.find((r) => r.slackState === cell.slackState);
  const found = row.cells.find((c) => c.driveState === cell.driveState);
  check(found.count === cell.count, `${cell.slackState}／${cell.driveState} ${found.count} vs ${cell.count}`);
}
check(COMBINED_STATES.reduce((sum, label) => sum + countOf(ledger.transactions, label), 0) === rows.length, "combined filters cover every row");
const todo = todoTransactions(ledger.transactions);
check(todo.length === model.slackCounts["メモなし・証憑なし"] + model.slackCounts["メモあり・証憑なし"], "todo lists every Slack evidence gap");
check(JSON.stringify(todo.map((tx) => tx.id)) === JSON.stringify(model.todoIds), "todo order matches the model");
check(!JSON.stringify(ledger).includes(":null,\"status\""), "no null status");

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log(`ok: state matrix ${rows.length} rows`);
