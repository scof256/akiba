import { useState } from "react";
import { starter } from "../lib/starter.mjs";
function empty() {
  return {
    title: "",
    video: "",
    audio: "",
    pdf: "",
    question: "",
    choices: ["", "", ""],
    correct: 0,
  };
}
export default function CourseEditor({ initial, kind, setKind }) {
  const [rows, update] = useState(() =>
    initial ? JSON.parse(initial) : Array.from({ length: 10 }, empty),
  );
  const [draft, setDraft] = useState(),
    [busy, setBusy] = useState(false),
    [language, setLanguage] = useState("en"),
    [prompt, setPrompt] = useState("");
  function edit(i, changes) {
    update(rows.map((l, n) => (n === i ? { ...l, ...changes } : l)));
  }
  async function generate() {
    setBusy(true);
    try {
      const response = await fetch("/api/v1/builder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, language }),
        signal: AbortSignal.timeout(24000),
      });
      if (!response.ok) throw Error();
      setDraft(await response.json());
    } catch {
      setDraft(starter(prompt, language));
    } finally {
      setBusy(false);
    }
  }
  function apply(button, title) {
    const fields = button.form.elements;
    if (
      (fields.title.value ||
        fields.description.value ||
        rows.some((r) => r.title)) &&
      !confirm("Replace title, sales copy, price and lesson titles?")
    )
      return;
    fields.title.value = title;
    fields.price.value = draft.usd;
    fields.description.value = draft.copy;
    if (!fields.body.value)
      fields.body.value = draft.lessons
        .map((l, i) => i + 1 + ". " + l)
        .join("\n");
    fields.published.checked = false;
    setKind("course");
    update(rows.map((l, i) => ({ ...l, title: draft.lessons[i] })));
  }
  return (
    <section className="course-editor">
      <details>
        <summary>AI Starter Builder · English / Luganda</summary>
        <label>
          Draft language
          <select
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
          >
            <option value="en">English</option>
            <option value="lg">Luganda</option>
          </select>
        </label>
        <label>
          What would you like to teach?
          <textarea
            maxLength={1800}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Growing tomatoes in small gardens"
          />
        </label>
        <small>
          When AI is enabled, your prompt goes to OpenAI. Leave out private
          information. If unavailable, an editable template appears.
        </small>
        <p>
          <button
            type="button"
            disabled={busy || prompt.trim().length < 3}
            onClick={generate}
          >
            {busy ? "Writing…" : "Create a draft"}
          </button>
        </p>
        {draft && (
          <div className="ug-stack" aria-live="polite">
            <b>
              {draft.source} · USD {draft.usd} ≈ UGX{" "}
              {draft.ugx.toLocaleString("en-US")}
            </b>
            <ol>
              {draft.lessons.map((l, i) => (
                <li key={i}>
                  {i + 1}. {l}
                </li>
              ))}
            </ol>
            <p>{draft.copy}</p>
            <b>Choose a title to fill in your draft</b>
            {draft.titles.map((t) => (
              <button
                key={t}
                type="button"
                onClick={(e) => apply(e.currentTarget, t)}
              >
                {t}
              </button>
            ))}
          </div>
        )}
      </details>
      {kind === "course" && (
        <>
          <h2>Course lessons</h2>
          <p>
            Before publishing, add at least one HTTPS resource and a quiz
            question per lesson. Use protected media links. Seven correct
            answers earn a certificate.
          </p>
          <input type="hidden" name="course" value={JSON.stringify(rows)} />
          {rows.map((l, i) => (
            <details key={i}>
              <summary>
                {i + 1}. {l.title || "Add a lesson"}
              </summary>
              {["title", "video", "audio", "pdf", "question"].map((k) => (
                <label key={k}>
                  {
                    {
                      title: "Lesson name",
                      video: "Video URL",
                      audio: "Audio URL",
                      pdf: "PDF URL",
                      question: "Quiz question",
                    }[k]
                  }
                  <input
                    value={l[k]}
                    type={
                      ["video", "audio", "pdf"].includes(k) ? "url" : "text"
                    }
                    maxLength={
                      k === "title" ? 250 : k === "question" ? 500 : 2000
                    }
                    onChange={(e) => edit(i, { [k]: e.target.value })}
                  />
                </label>
              ))}
              {l.choices.map((v, j) => (
                <label key={j}>
                  Option {j + 1}
                  <input
                    value={v}
                    maxLength={250}
                    onChange={(e) =>
                      edit(i, {
                        choices: l.choices.map((x, n) =>
                          j === n ? e.target.value : x,
                        ),
                      })
                    }
                  />
                </label>
              ))}
              <label>
                Correct option
                <select
                  value={l.correct}
                  onChange={(e) => edit(i, { correct: Number(e.target.value) })}
                >
                  {[0, 1, 2].map((j) => (
                    <option key={j} value={j}>
                      {j + 1}
                    </option>
                  ))}
                </select>
              </label>
            </details>
          ))}
        </>
      )}
    </section>
  );
}
