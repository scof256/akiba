import { randomBytes } from "node:crypto";
import { query } from "./db";
import { requireValue as check } from "./ak-config";
import { httpsLink } from "./commerce.mjs";
export function courseData(raw, publish) {
  const lessons = JSON.parse(raw);
  if (!Array.isArray(lessons) || lessons.length !== 10)
    throw Error("Ten lessons required.");
  const field = (v, max = 250) =>
    String(v || "")
      .trim()
      .slice(0, max);
  return lessons.map((l) => {
    const title = field(l.title),
      video = httpsLink(l.video),
      audio = httpsLink(l.audio),
      pdf = httpsLink(l.pdf);
    const question = field(l.question, 500),
      choices = l.choices.map((v) => field(v)),
      correct = Number(l.correct);
    if (
      choices.length !== 3 ||
      !Number.isInteger(correct) ||
      correct < 0 ||
      correct > 2
    )
      throw Error("Invalid question");
    if (
      publish &&
      (!title ||
        !(video || audio || pdf) ||
        !question ||
        choices.some((v) => !v) ||
        new Set(choices).size !== 3)
    )
      throw Error("Incomplete lesson");
    return { title, video, audio, pdf, question, choices, correct };
  });
}
export async function purchased(user, id) {
  if (!user) return null;
  const [row] = await query(
    "SELECT c.content,p.title FROM ak_courses c JOIN products p ON p.id=c.product WHERE c.product=$1 AND EXISTS(SELECT 1 FROM receipts r WHERE r.product=c.product AND r.buyer=$2 AND r.state='paid')",
    id,
    user.id,
  );
  return row ? { title: row.title, lessons: JSON.parse(row.content) } : null;
}
export async function grade(user, { id, answers, name }) {
  const course = await purchased(user, String(id));
  check(course, "Course purchase required.", 403);
  check(
    typeof name === "string" &&
      name.trim().length >= 2 &&
      name.length <= 80 &&
      Array.isArray(answers) &&
      answers.length === 10 &&
      answers.every((a) => Number.isInteger(a) && a >= 0 && a <= 2),
    "Enter your name and answer every question.",
  );
  const score = course.lessons.reduce(
    (s, l, i) => s + (l.correct === answers[i] ? 10 : 0),
    0,
  );
  if (score < 70) return { score };
  await query(
    "INSERT INTO ak_certificates VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(buyer,product) DO NOTHING",
    randomBytes(16).toString("hex"),
    user.id,
    id,
    name.trim(),
    course.title,
    score,
    Date.now(),
  );
  const [cert] = await query(
    "SELECT code FROM ak_certificates WHERE buyer=$1 AND product=$2",
    user.id,
    id,
  );
  return { score, code: cert.code };
}
export async function certificate(code) {
  const [cert] = await query(
    "SELECT c.code,c.title,c.learner,c.score,c.issued FROM ak_certificates c WHERE c.code=$1 AND EXISTS(SELECT 1 FROM receipts r WHERE r.product=c.product AND r.buyer=c.buyer AND r.state='paid')",
    String(code),
  );
  return cert || null;
}
