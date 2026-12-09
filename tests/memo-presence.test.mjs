import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { UPSIDER_BOT_ID, memoPresence } from "../js/memo-presence.js";

const failures = [];
let passed = 0;
const check = (condition, message) => {
  if (condition) passed += 1;
  else failures.push(message);
};

const completion = (text, extra = {}) => ({ author: "upsider", kind: "message", text, ...extra });

check(memoPresence([completion("メモを追加しました")]) === "メモあり", "plain completion");
check(memoPresence([completion("メモを追加しました。")]) === "メモあり", "completion with period");
check(memoPresence([completion("決済メモを追加しました！")]) === "メモあり", "payment memo completion");
check(memoPresence([completion("登録が終わりました。「決済メモを追加しました！」")]) === "メモあり", "completion inside the bot message");
check(memoPresence([{ bot: true, appName: "UPSIDER", text: "決済メモを追加しました！" }]) === "メモあり", "app name identifies UPSIDER");
check(memoPresence.length === 1, "evidence is not a parameter");
check(memoPresence([completion("決済メモを追加しました！")], { drive: "あり" }) === "メモあり", "extra evidence argument is ignored when present");
check(memoPresence([], { drive: "あり" }) === "未確認", "evidence alone is not a memo");

const fiveLines = [
  "用途：工具",
  "セグメント1：AIハンド",
  "セグメント2：",
  "分類：消耗品",
  "内容：工具",
].join("\n");
check(memoPresence([completion("決済メモを追加しました！")]) === "メモあり", "completion without the five-line body");
check(memoPresence([{ author: "human", text: fiveLines }]) === "未確認", "five-line body from a human is not enough");
check(memoPresence([completion(fiveLines)]) === "未確認", "five-line body from UPSIDER is not enough");

check(memoPresence([{ author: "human", text: "決済メモを追加しました！" }]) === "未確認", "human text is not the app");
check(memoPresence([{ author: "human", kind: "quote", text: "決済メモを追加しました！" }]) === "未確認", "human quote");
check(memoPresence([{ author: "upsider", kind: "quote", quoted: true, text: "メモを追加しました" }]) === "未確認", "quoted completion is not the app's own post");
check(memoPresence([{ author: "upsider", kind: "button", text: "メモを追加しました" }]) === "未確認", "button");
check(memoPresence([completion("準備完了")]) === "未確認", "準備完了");
check(memoPresence([{ author: "upsider", kind: "button", text: "準備完了" }]) === "未確認", "準備完了 button");
check(memoPresence([{ bot: true, appName: "証憑ゲッター", text: "UPSIDERの「決済メモを追加しました！」の返信がありました。" }]) === "未確認", "another bot relaying the phrase");
check(memoPresence([completion("メモを追加しましたか？")]) === "未確認", "question is not completion");
check(memoPresence([completion("メモを追加できませんでした")]) === "未確認", "failure is not completion");
check(memoPresence([]) === "未確認", "empty thread");
check(memoPresence(null) === "未確認", "missing observations");
check(memoPresence([
  { author: "human", kind: "quote", text: "決済メモを追加しました！" },
  completion("メモを追加しました"),
]) === "メモあり", "a real completion still counts beside a human quote");

check(memoPresence([{ botId: UPSIDER_BOT_ID, body: "決済メモを追加しました！:bulb:\n本文は別にあっても判定には不要" }]) === "メモあり", "ledger bot id and body");
check(memoPresence([{ botId: "B0OTHER", body: "決済メモを追加しました！" }]) === "未確認", "other bot id is not UPSIDER");
check(memoPresence([{ botId: UPSIDER_BOT_ID, kind: "button", body: "メモを追加しました" }]) === "未確認", "button with the bot id");

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ledgerText = fs.readFileSync(path.join(root, "data/ledger.json"), "utf8");
const ledger = JSON.parse(ledgerText);
check(!ledgerText.includes("slack-bots.com"), "published ledger has no raw slack address");
check(!ledgerText.includes("f99d7404-b1c7-4259-b639-e923ee35ade0"), "published ledger has no card user id");
check(!ledgerText.includes('"raw"'), "published ledger has no raw slack log");
const present = ledger.transactions.filter((tx) => tx.memoPresent === true);
const unconfirmed = ledger.transactions.filter((tx) => tx.memoStatus === "未確認");
const exempt = ledger.transactions.filter((tx) => tx.memoStatus === "不要");
check(present.length === 78, `memo present ${present.length}`);
const priorUnconfirmed = ["tx-20261109-1754-github-392", "tx-20261109-1755-github-783", "tx-20261110-1051-github-47"];
const github22Id = "tx-20261111-1259-github-22";
const stillUnconfirmed = [
  "tx-20261111-1553-amazon-0",
  "tx-20261115-2140-google-0",
  "tx-20261120-1654-paypal-0",
  "tx-20261205-0017-internettuhan-0",
  "tx-20261205-bijinesu-2339941",
];
check(unconfirmed.length === 9, `unconfirmed memo ${unconfirmed.length}`);
check(JSON.stringify(unconfirmed.map((tx) => tx.id)) === JSON.stringify([...priorUnconfirmed, github22Id, ...stillUnconfirmed]), "unconfirmed threads have no memo completion");
check(unconfirmed.every((tx) => tx.memoPresent !== true && (tx.memoEvidence == null || (tx.id === "tx-20261120-1655-seeed-691525" && tx.memoEvidence.every((item) => item.notice !== "決済メモを追加しました！")))), "unconfirmed rows have no invented notice");
check(priorUnconfirmed.every((id) => ledger.transactions.find((tx) => tx.id === id)?.status === "本人以外の課金（シバタさん回答 2026-11-10）"), "prior github rows stay not-owner");
const github22 = ledger.transactions.find((tx) => tx.id === github22Id);
check(github22?.memoStatus === "未確認" && github22?.status === "本人以外の課金（シバタさん回答 2026-11-11）", "github 22 stays unconfirmed and is not-owner");
check(ledger.transactions.find((tx) => tx.id === "tx-20261111-1940-misumi-44189")?.memoStatus === "あり" && ledger.transactions.find((tx) => tx.id === "tx-20261111-2343-amazon-2399")?.status === "メモあり・証憑あり／証憑ゲット済" && ledger.transactions.find((tx) => tx.id === "tx-20261111-2343-amazon-2399")?.memoStatus === "あり", "misumi memo is present and amazon 2399 is memo-registered");
check(ledger.transactions.find((tx) => tx.id === "tx-20261113-0053-monotaro-18678")?.memoStatus === "あり" && ledger.transactions.find((tx) => tx.id === "tx-20261113-0053-monotaro-18678")?.memoPresent === true, "monotaro 18678 has a completion notice");
check(["tx-20261111-1404-monotaro-30017", "tx-20261111-1546-monotaro-4065"].every((id) => {
  const tx = ledger.transactions.find((row) => row.id === id);
  return tx?.memoStatus === "あり" && tx?.memoPresent === true;
}), "monotaro rows gained a completion notice");
check(!ledgerText.includes("d16e28d2-5189-4b49-abec-738db26c8a5f"), "published ledger has no saas card user id");
const danballace = ledger.transactions.find((tx) => tx.id === "tx-20261106-1553-danballace-7160");
check(danballace.memoStatus === "あり" && danballace.memoPresent === true, "DANBALLACE 7160 memo confirmed");
check(exempt.length === 1 && exempt[0].status === "返金（メモ・証憑不要）" && exempt[0].memoPresent == null, "refund is exempt");
for (const tx of present) {
  check(tx.memoStatus === "あり" && tx.memoEvidence.length > 0, `evidence for ${tx.id}`);
  const messages = tx.memoEvidence.map((item) => ({
    botId: item.botId,
    body: item.notice,
    author: item.postedBy === "UPSIDER" ? "upsider" : undefined,
  }));
  check(memoPresence(messages) === "メモあり", `notice confirms ${tx.id}`);
  const completionNotice = (item) => item.notice === "決済メモを追加しました！" && (
    item.botId === UPSIDER_BOT_ID
    || (tx.id === "tx-20261106-1553-danballace-7160" && item.noticeBy === "UPSIDER アプリ" && item.slackUiTime === "2026-11-08 00:59 JST" && !item.botId && !item.ts)
    || (item.postedBy === "UPSIDER" && typeof item.postedAt === "string" && item.ts === null && !item.botId)
  );
  const seeedContext = tx.id === "tx-20261120-1655-seeed-691525"
    && tx.memoEvidence.some(completionNotice);
  check(seeedContext || tx.memoEvidence.every(completionNotice), `notice text ${tx.id}`);
  if (seeedContext) {
    check(tx.memoEvidence.every((item) => completionNotice(item) || (typeof item.note === "string" && item.note.includes("決済メモ完了通知ではない"))), `notice text ${tx.id} context`);
  }
}
check(danballace.memoEvidence.length === 2 && danballace.status === "メモあり・証憑あり／証憑ゲット済", "extra Slack UI observation stays after registration");
check(present.filter((tx) => tx.memoEvidence.some((item) => !item.botId)).map((tx) => tx.id).join() === [
  "tx-20261106-1553-danballace-7160",
  "tx-20261111-1404-monotaro-30017",
  "tx-20261111-1546-monotaro-4065",
  "tx-20261111-1940-misumi-44189",
  "tx-20261111-2343-amazon-2399",
  "tx-20261113-0053-monotaro-18678",
  "tx-20261113-1023-monotaro-1318",
  "tx-20261113-2255-wilco-20900",
  "tx-20261114-0123-monotaro-439",
  "tx-20261114-0209-monotaro-3953",
  "tx-20261114-0426-misumi-3267",
  "tx-20261115-2123-amazon-3080",
  "tx-20261115-2134-amazon-14549",
  "tx-20261115-2140-eventpay-9000",
  "tx-20261115-2152-switchscience-3560",
  "tx-20261115-2230-monotaro-17151",
  "tx-20261115-2231-monotaro-2198",
  "tx-20261116-0006-monotaro-1868",
  "tx-20261116-0023-amazon-49704",
  "tx-20261116-0232-amazon-5003",
  "tx-20261116-2027-monotaro-8965",
  "tx-20261116-2030-monotaro-2109",
  "tx-20261117-0001-jlcpcb-25017",
  "tx-20261117-1823-monotaro-10993",
  "tx-20261117-1831-misumi-7878",
  "tx-20261118-2127-misumi-10890",
  "tx-20261118-2211-nejikuru-5782",
  "tx-20261118-2234-misumi-5984",
  "tx-20261119-1514-misumi-8745",
  "tx-20261119-2351-jtbamarys-8000",
  "tx-20261120-0345-adam-33246",
  "tx-20261120-1655-seeed-691525",
  "tx-20261122-1841-dhl-4500",
  "tx-20261122-2126-monotaro-23857",
  "tx-20261123-0353-nejikuru-27379",
  "tx-20261124-1730-monotaro-27779",
  "tx-20261125-1732-amazon-6741",
  "tx-20261125-1841-monotaro-34056",
  "tx-20261125-1846-monotaro-16803",
  "tx-20261126-0238-nejikuru-3300",
  "tx-20261126-0340-monotaro-5498",
  "tx-20261126-0753-amazon-6990",
  "tx-20261127-1652-rakutentravel-88647",
  "tx-20261128-2137-adam-8156",
  "tx-20261128-2138-adam-8156",
  "tx-20261129-0003-adam-7347",
  "tx-20261129-0029-adam-7400",
  "tx-20261129-0124-adam-7367",
  "tx-20261129-0344-nejikuru-9171",
  "tx-20261129-0453-monotaro-2189",
  "tx-20261129-0503-amazon-1022",
  "tx-20261129-0552-amazon-8442",
  "tx-20261129-2113-misumi-836",
  "tx-20261129-2313-misumi-18491",
  "tx-20261130-0321-monotaro-5716",
  "tx-20261130-0332-monotaro-4396",
  "tx-20261130-1046-rakutentravel-18180",
  "tx-20261130-1738-jrc-14320",
  "tx-20261204-1242-jrc-28640",
  "tx-20261204-1247-jrc-14320",
  "tx-20261205-0133-amazon-338040",
].join(), "notices without a captured bot id stay limited");
check(memoPresence([]) === "未確認", "empty evidence stays unconfirmed");
const pageSource = fs.readFileSync(path.join(root, "js/app.js"), "utf8");
check(pageSource.includes("memoStatus"), "page shows the stored memo status");
check(!pageSource.includes("memoPresence("), "page does not reclassify memos");

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log(`ok: memo presence ${passed} checks passed`);
