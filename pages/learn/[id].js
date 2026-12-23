import { useEffect, useState } from "react";
import { query, guest, member } from "../../lib/db";
import { purchased } from "../../lib/courses";
export async function getServerSideProps({ req, res, params: { id } }) {
  res.setHeader("Cache-Control", "private,no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  const user = (await member(req)) || (await guest(req));
  const course = await purchased(user, id);
  if (!course) return { notFound: true };
  const [cert] = await query(
    "SELECT code FROM ak_certificates WHERE buyer=$1 AND product=$2",
    user.id,
    id,
  );
  return {
    props: {
      id,
      title: course.title,
      code: cert?.code || null,
      lessons: course.lessons.map(({ correct, ...safe }) => safe),
    },
  };
}
export default function Learn({ id, title, lessons, code }) {
  const [index, select] = useState(0),
    [choice, set] = useState(""),
    [low, save] = useState(false),
    [result, show] = useState({ code }),
    [error, report] = useState(""),
    [busy, wait] = useState(false);
  useEffect(() => {
    const c = navigator.connection;
    const update = () =>
      save(
        !!(
          c?.saveData ||
          ["slow-2g", "2g", "3g"].includes(c?.effectiveType) ||
          navigator.deviceMemory <= 2
        ),
      );
    update();
    c?.addEventListener("change", update);
    return () => c?.removeEventListener("change", update);
  }, []);
  const lesson = lessons[index],
    formats = (
      low ? ["pdf", "audio", "video"] : ["video", "audio", "pdf"]
    ).filter((k) => lesson[k]),
    format = choice || formats[0];
  async function submit(e) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    wait(true);
    report("");
    try {
      const r = await fetch("/api/v1/grade", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id,
          name: data.get("name"),
          answers: lessons.map((l, i) => Number(data.get("q" + i))),
        }),
      });
      const value = await r.json();
      if (!r.ok) throw Error(value.error);
      show(value);
    } catch (e) {
      report(e.message);
    } finally {
      wait(false);
    }
  }
  return (
    <main className="akiba ug-page core ug-stack">
      <a href="/library">← My library</a>
      <h1>{title}</h1>
      <section className="ug-card ug-stack">
        <label>
          Lesson {index + 1} of 10
          <select
            value={index}
            onChange={(e) => {
              set("");
              select(Number(e.target.value));
            }}
          >
            {lessons.map((l, i) => (
              <option key={i} value={i}>
                {i + 1}. {l.title}
              </option>
            ))}
          </select>
        </label>
        {low && <small>Data saver · lighter formats first</small>}
        <div className="ug-row">
          {formats.map((k) => (
            <button key={k} disabled={format === k} onClick={() => set(k)}>
              {k.toUpperCase()}
            </button>
          ))}
        </div>
        {format === "video" ? (
          <video
            key={lesson.video}
            preload="none"
            playsInline
            controls
            src={lesson.video}
          />
        ) : format === "audio" ? (
          <audio
            key={lesson.audio}
            preload="none"
            controls
            src={lesson.audio}
          />
        ) : (
          <a rel="noreferrer" target="_blank" href={lesson.pdf}>
            Open lesson PDF
          </a>
        )}
        {index < 9 && (
          <button
            onClick={() => {
              set("");
              select(index + 1);
            }}
          >
            Next lesson →
          </button>
        )}
      </section>
      {result.code ? (
        <a href={"/verify/" + result.code}>View certificate and download PDF</a>
      ) : (
        <form className="ug-stack" onSubmit={submit}>
          <h2>Final quiz</h2>
          <p>
            Answer at least 7 of 10 questions correctly to earn your
            certificate.
          </p>
          {lessons.map((l, i) => (
            <fieldset className="ug-card ug-stack" key={i}>
              <legend>
                {i + 1}. {l.question}
              </legend>
              {l.choices.map((a, j) => (
                <label key={j}>
                  <input type="radio" value={j} name={"q" + i} required /> {a}
                </label>
              ))}
            </fieldset>
          ))}
          <label>
            Name to display on your publicly verifiable certificate
            <input required minLength={2} maxLength={80} name="name" />
          </label>
          <button disabled={busy}>Submit quiz</button>
          {result.score != null && (
            <p role="status">
              {result.score}% · Review the lessons and try again.
            </p>
          )}
          {error && <p role="alert">{error}</p>}
        </form>
      )}
    </main>
  );
}
