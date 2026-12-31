import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";

export async function scholarTests(
  t,
  { base, getProps, owner, buyer, signIn, account, product, db },
) {
  const other = await signIn("signup", account());
  const reviewer = await signIn("login", { email: "review@example.org" });
  const api = "/api/scholar/";
  async function post(body, cookie = owner, status = 200, route = "course") {
    const res = await fetch(base + api + route, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    assert.equal(res.status, status, body.action + " " + (data.error || ""));
    return data;
  }
  const category = "scholar/revision-courses";
  const suffix = "?category=" + encodeURIComponent(category);
  const { id } = await post({
    category,
    summary: "Revision course description",
    action: "create",
    title: "Field research",
    instructor: "Alice K.",
  });
  const path = "/scholar/" + id;
  const first = randomUUID(),
    test = randomUUID(),
    work = randomUUID();
  const read = (cookie = buyer) => getProps(path + "/learn", cookie);
  const media = (file, cookie = "", range) =>
    fetch(base + api + "media?id=" + file.id, {
      headers: { cookie, ...(range ? { Range: range } : {}) },
    });
  const upload = (body, cookie = owner, expected = 200) =>
    post(body, cookie, expected, "upload");
  async function attach(purpose, filename, data, cookie = owner) {
    const file = await upload(
      { action: "begin", id, purpose, filename, bytes: data.length },
      cookie,
    );
    for (let i = 0; i < data.length; i += 1048576) {
      await upload(
        {
          action: "part",
          id: file.id,
          part: i / 1048576,
          data: data.subarray(i, i + 1048576).toString("base64"),
        },
        cookie,
      );
    }
    return upload({ action: "finish", id: file.id }, cookie);
  }
  const lesson = (id, type, title) => ({ id, type, title, files: [] });
  const session = await getProps(path + "/edit", owner);
  await t.test(
    "New product opens a private LMS draft in the selected Scholar category",
    async () => {
      const html = await (
        await fetch(base + "/products/new", { headers: { cookie: owner } })
      ).text();
      assert.match(html, /value="lms">LMS course/);
      assert.ok(html.indexOf('name="kind"') < html.indexOf('name="file0"'));
      assert.equal(
        (await getProps("/scholar/new" + suffix, owner)).category,
        category,
      );
      assert.equal(session.course.category, category);
      assert.equal(session.course.summary, "Revision course description");
      assert.equal((await getProps("/products", owner)).courses[0].id, id);
      assert.equal((await getProps("/discover" + suffix)).courses.length, 0);
      assert.match(html, /Create LMS course/);
      assert.match(html, /Downloadable course or tutorial/);
      assert.equal((await getProps("/scholar/new", owner)).category, "");
      assert.ok(
        session.categoryRows.some((row) => row.path === "books/fiction"),
      );
      await post(
        {
          action: "create",
          title: "Unknown category",
          category: "scholar/unknown",
        },
        owner,
        400,
      );
      await post(
        {
          action: "save",
          id,
          revision: 1,
          course: { ...session.course, category: "books/unknown" },
        },
        owner,
        400,
      );
      const otherDraft = await post(
        { action: "create", title: "Study skills", category: "education" },
        other,
      );
      assert.equal(
        (await getProps("/scholar/" + otherDraft.id + "/edit", other)).course
          .category,
        "education",
      );
    },
  );
  await t.test(
    "LMS products use the same category tree as downloads",
    async () => {
      const paths = (await getProps("/products/new", owner)).categoryRows.map(
        (r) => r.path,
      );
      assert.deepEqual(
        session.categoryRows.map((r) => r.path),
        paths,
      );
      for (const category of [
        "books/fiction",
        "build/interiors",
        "shamba/poultry",
        "beats/drum-kits",
        "shots/portraits",
        "3d/3d-assets/accessories/bags",
      ]) {
        const { id } = await post(
          { action: "create", title: "Course draft", category },
          other,
        );
        const draft = await getProps("/scholar/" + id + "/edit", other);
        assert.equal(draft.course.category, category);
        assert.equal(
          (
            await getProps(
              "/scholar/new?category=" + encodeURIComponent(category),
              other,
            )
          ).category,
          category,
        );
        assert.equal(
          (await getProps("/discover?category=" + encodeURIComponent(category)))
            .courses.length,
          0,
        );
      }
      assert.equal(
        (
          await fetch(base + "/scholar/new?category=missing", {
            headers: { cookie: owner },
          })
        ).status,
        404,
      );
    },
  );
  const course = {
    ...session.course,
    summary: "Record your observations",
    sections: [
      {
        id: randomUUID(),
        title: "Recording data",
        lessons: [
          {
            ...lesson(first, "Lesson", "Field notes"),
            body: "Private field notes",
          },
          {
            ...lesson(test, "Quiz", "Knowledge check"),
            pass: 70,
            questions: [
              {
                prompt: "Pick the larger number",
                choices: ["1", "5"],
                answer: 1,
              },
            ],
          },
          {
            ...lesson(work, "Assignment", "Report"),
            body: "Write a report",
            pass: 70,
          },
        ],
      },
    ],
  };
  const items = course.sections[0].lessons;
  const publish = { action: "publish", id, revision: 1, course };
  const enroll = {
    action: "enroll",
    id,
    name: "Kato Musa",
    country: "Uganda",
    institution: "My private school",
    goal: "Build a ledger",
  };
  await t.test(
    "Scholar isolates private drafts, checks seller permissions and validates uploads",
    async () => {
      await post({ action: "create", title: "Test" }, "", 401);
      await post(enroll, buyer, 403);
      await post(publish, other, 403);
      const draft = await post({ action: "create", title: "Draft" }, other);
      await post({ ...publish, id: draft.id }, other, 403);
      await post(
        { ...publish, course: { ...course, sections: [] } },
        owner,
        400,
      );
      await upload(
        {
          action: "begin",
          id,
          purpose: "video",
          filename: "large.webm",
          bytes: 101 * 1048576,
        },
        owner,
        400,
      );
      await upload(
        {
          action: "begin",
          id,
          purpose: "file",
          filename: "file.pdf",
          bytes: 10,
        },
        other,
        403,
      );
      const f = await upload({
        action: "begin",
        id,
        purpose: "video",
        filename: "fake.mp4",
        bytes: 12,
      });
      await upload(
        {
          action: "part",
          id: f.id,
          part: 0,
          data: Buffer.alloc(12).toString("base64"),
        },
        owner,
        400,
      );
      await upload({ action: "finish", id: f.id }, owner, 400);
      course.cover = await attach(
        "cover",
        "cover.png",
        await sharp({
          create: { width: 60, height: 60, channels: 3, background: "orange" },
        })
          .png()
          .toBuffer(),
      );
      items[0].video = await attach(
        "video",
        "intro.mp4",
        Buffer.concat([
          Buffer.from("0000ftyp"),
          Buffer.alloc(1048568, 1),
          Buffer.from("end"),
        ]),
      );
      items[2].files = [
        await attach("file", "template.pdf", Buffer.from("%PDF-template")),
      ];
      await post(publish);
      const discovery = await getProps("/discover" + suffix);
      assert.equal(discovery.courses[0].id, id);
      assert.equal(discovery.courses[0].category, category);
      assert.ok(!("sections" in discovery.courses[0]));
      assert.equal((await getProps("/scholar" + suffix)).rows[0].id, id);
      assert.equal(
        (await getProps("/scholar?category=scholar%2Fstudy-guides")).rows
          .length,
        0,
      );
      assert.equal(
        (await getProps("/discover?category=scholar")).courses[0].id,
        id,
      );
      assert.equal(
        (await getProps("/discover?category=scholar%2Fstudy-guides")).courses
          .length,
        0,
      );
      await post(publish, owner, 409);
      const preview = await getProps(path);
      assert.doesNotMatch(
        JSON.stringify(preview),
        /Private field notes|Larger number|Write a report|template.pdf|intro.mp4/i,
      );
      assert.equal((await getProps("/scholar?q=research")).rows[0].id, id);
      assert.equal((await media(course.cover)).status, 200);
      assert.equal((await media(items[0].video)).status, 403);
      assert.equal((await media(items[0].video, other)).status, 403);
    },
  );
  await t.test(
    "Scholar enforces sequence, keeps notes private, accepts ranges and scores retries on the server",
    async () => {
      await post(enroll, buyer);
      const mine = async () =>
        (await getProps("/scholar/learning", buyer)).learnerProfile;
      assert.equal((await mine()).goal, enroll.goal);
      assert.equal((await mine()).institution, enroll.institution);
      assert.doesNotMatch(
        JSON.stringify(await getProps("/scholar/" + id)),
        /My private school/,
      );
      await post({ action: "profile", name: "X" }, buyer, 400);
      await post(
        {
          action: "profile",
          name: "New learner name",
          member: "someone-else",
          goal: "Another goal",
        },
        buyer,
      );
      await post(enroll, buyer);
      assert.equal((await mine()).name, "New learner name");
      assert.equal((await mine()).country, "Uganda");
      assert.equal((await mine()).goal, "Another goal");
      assert.notEqual(
        (await getProps("/scholar/learning", other)).learnerProfile.name,
        "New learner name",
      );
      assert.equal(
        (await read()).course.sections[0].lessons[0].body,
        "Private field notes",
      );
      assert.equal((await read(other)).view, "locked");
      const clip = await media(items[0].video, buyer, "bytes=1048575-");
      assert.equal(clip.status, 206);
      assert.equal(
        clip.headers.get("content-range"),
        "bytes 1048575-1048578/1048579",
      );
      assert.deepEqual(
        Buffer.from(await clip.arrayBuffer()),
        Buffer.from([1, 101, 110, 100]),
      );
      assert.equal(
        (await media(items[0].video, buyer, "bytes=2000000-")).status,
        416,
      );
      assert.equal((await media(items[2].files[0], buyer)).status, 403);
      await post(
        { action: "quiz", id, lesson: test, answers: [1] },
        buyer,
        403,
      );
      await post(
        { action: "note", id, lesson: first, note: "Private reminder" },
        buyer,
      );
      await post(
        { action: "bookmark", id, lesson: first, bookmark: true },
        buyer,
      );
      await post(
        { action: "ask", id, lesson: first, question: "Which day?" },
        buyer,
      );
      await post({ action: "complete", id, lesson: first }, buyer);
      const page = await read();
      assert.equal(page.progress[first].note, "Private reminder");
      assert.equal(page.progress[first].bookmark, true);
      assert.ok(!("answer" in page.course.sections[0].lessons[1].questions[0]));
      await post({ action: "complete", id, lesson: test }, buyer, 400);
      const attempt = {
        action: "quiz",
        id,
        lesson: test,
        answers: [0],
        score: 100,
      };
      const fail = await post(attempt, buyer);
      assert.equal(fail.score, 0);
      assert.equal(fail.done, false);
      const pass = await post({ ...attempt, answers: [1] }, buyer);
      assert.equal(pass.done, true);
      assert.equal(pass.certificate, null);
      assert.equal((await read()).progress[test].attempts, 2);
      assert.equal((await media(items[2].files[0], buyer)).status, 200);
    },
  );
  let certificate;
  await t.test(
    "Scholar gradebook, instructor feedback, assignment resubmission and verified PDFs",
    async () => {
      const file = await attach(
        "submission",
        "report.txt",
        Buffer.from("Student work"),
        buyer,
      );
      assert.equal((await media(file, owner)).status, 403);
      const submit = {
        action: "submit",
        id,
        lesson: work,
        response: "First report",
        file: file.id,
      };
      await post(submit, buyer);
      await post(submit, buyer, 400);
      assert.equal((await media(file, other)).status, 403);
      assert.equal(await (await media(file, owner)).text(), "Student work");
      const { students } = await getProps(path + "/students", owner);
      assert.equal(
        (await getProps(path + "/students?review=1", owner)).waiting,
        1,
      );
      assert.equal(students.length, 1);
      assert.doesNotMatch(
        JSON.stringify(students),
        /Private reminder|bookmark/,
      );
      const { learner, activities } = students[0];
      await post({
        action: "reply",
        id,
        lesson: first,
        learner,
        reply: "Monday",
      });
      assert.equal((await read()).progress[first].reply, "Monday");
      const grade = {
        action: "grade",
        id,
        lesson: work,
        learner,
        submitted: activities[2].submitted,
        score: 50,
        feedback: "Try again",
      };
      await post(grade, buyer, 403);
      await post(grade);
      assert.equal((await read()).progress[work].feedback, "Try again");
      await post({ ...submit, response: "Revised report" }, buyer);
      await post(grade, owner, 409);
      const result = await post({
        ...grade,
        submitted: (await read()).progress[work].submitted,
        score: 85,
        feedback: "Good",
      });
      certificate = result.certificate;
      const graded = await getProps(path + "/students?review=1", owner);
      assert.equal(graded.finished, 1);
      assert.equal(graded.waiting, 0);
      assert.equal(graded.students.length, 0);
      assert.ok(certificate);
      assert.equal(
        (await getProps("/scholar/learning", buyer)).rows[0].percent,
        100,
      );
      assert.equal(
        (await getProps("/scholar/verify/" + certificate)).record.name,
        enroll.name,
      );
      const pdf = await fetch(base + api + "certificate?id=" + certificate);
      assert.equal(pdf.status, 200);
      assert.equal(
        (await PDFDocument.load(await pdf.arrayBuffer())).getPageCount(),
        1,
      );
    },
  );
  await t.test(
    "Scholar preserves enrolled editions and checks paid access, refunds, moderation and paused enrollment",
    async () => {
      const next = { ...course, product, title: "New edition" };
      await post({ ...publish, revision: 2, course: next });
      assert.equal((await read()).course.title, course.title);
      assert.equal((await getProps(path, buyer)).eligible, true);
      assert.equal(
        (await getProps("/discover?kind=lms&price=paid&currency=USD"))
          .courses[0].id,
        id,
      );
      assert.equal(
        (await getProps("/discover?kind=lms&price=free")).courses.length,
        0,
      );
      await post(enroll, other, 403);
      const learner = (await getProps("/account", other)).user.id,
        receipt = randomUUID();
      db.prepare(
        "INSERT INTO receipts(id,buyer,product,amount,state) VALUES(?,?,?,1250,'paid')",
      ).run(receipt, learner, product);
      await post(enroll, other);
      assert.equal((await read(other)).course.title, next.title);
      const manage = async (action) => {
        const result = await fetch(base + "/api/v1/manage-product", {
          method: "POST",
          headers: { cookie: owner, "Content-Type": "application/json" },
          body: JSON.stringify({ id: product, action }),
        });
        assert.equal(result.status, 200, await result.text());
      };
      await manage("delete");
      assert.equal((await read(other)).course.title, next.title);
      assert.equal((await getProps(path, other)).offer, null);
      await manage("restore");
      assert.equal((await read(other)).course.title, next.title);
      db.prepare("UPDATE receipts SET state='refunded' WHERE id=?").run(
        receipt,
      );
      assert.equal((await read(other)).view, "locked");
      assert.equal((await media(items[0].video, other)).status, 403);
      const hold = { action: "moderate", id, blocked: true, reason: "Review" };
      await post(hold, owner, 403);
      await post(hold, reviewer);
      assert.equal((await getProps("/discover" + suffix)).courses.length, 0);
      assert.equal((await read()).view, "locked");
      assert.equal(
        (await fetch(base + api + "certificate?id=" + certificate)).status,
        404,
      );
      await post({ ...hold, blocked: false }, reviewer);
      await post({ action: "pause", id, revision: 3 });
      assert.equal((await read()).certificate, certificate);
      await post(enroll, other, 403);
      assert.equal((await getProps("/scholar?q=research")).rows.length, 0);
    },
  );

  await t.test(
    "LMS courses follow the published category, including parent collections and hidden branches",
    async () => {
      const category = "3d/3d-assets/accessories/bags";
      const draft = await post({
        action: "create",
        title: "Design bags",
        category,
      });
      const editPath = "/scholar/" + draft.id + "/edit";
      const data = {
        ...(await getProps(editPath, owner)).course,
        summary: "Create a bag from scratch",
        instructor: "Alice K.",
        sections: [
          {
            id: randomUUID(),
            title: "Get started",
            lessons: [
              {
                ...lesson(randomUUID(), "Lesson", "First sketch"),
                body: "Private pattern",
              },
            ],
          },
        ],
      };
      const release = {
        action: "publish",
        id: draft.id,
        course: data,
        revision: 1,
      };
      await post(release);
      const list = async (category, extra = "") =>
        (
          await getProps(
            "/discover?category=" + encodeURIComponent(category) + extra,
          )
        ).courses;
      for (const branch of [category, "3d/3d-assets", "3d", "build"]) {
        const items = await list(branch);
        assert.equal(items[0].id, draft.id);
        assert.equal(items[0].category, category);
        assert.ok(!JSON.stringify(items).includes("Private pattern"));
      }
      assert.equal((await list("scholar")).length, 0);
      assert.equal((await list("3d/3d-assets/accessories/belts")).length, 0);
      assert.equal(
        (
          await list("3d", "&kind=lms&price=free&language=English&sort=price")
        )[0].id,
        draft.id,
      );
      assert.equal((await list("3d", "&kind=lms&language=Luganda")).length, 0);
      assert.equal(await list("3d", "&kind=ebook"), undefined);
      const match = await getProps("/discover?query=Design+bags&kind=lms");
      assert.equal(match.courses[0].id, draft.id);
      assert.equal(match.rows.length, 0);
      assert.equal(
        (await getProps("/scholar?category=build")).rows[0].id,
        draft.id,
      );
      assert.equal(
        (await getProps("/scholar?category=scholar")).rows.length,
        0,
      );
      const update = { ...data, category: "shamba/poultry" };
      await post({ ...release, action: "save", course: update, revision: 2 });
      assert.equal((await list("3d"))[0].id, draft.id);
      assert.equal((await list(update.category)).length, 0);
      await post({ ...release, course: update, revision: 3 });
      assert.equal((await list("3d")).length, 0);
      assert.equal((await list("shamba"))[0].id, draft.id);
      const disable = db.prepare(
        "UPDATE categories SET active=? WHERE path='shamba'",
      );
      disable.run(0);
      try {
        await post(
          { action: "create", title: "Hidden", category: update.category },
          owner,
          400,
        );
        await post({ ...release, course: update, revision: 4 }, owner, 400);
        assert.equal((await getProps("/scholar?q=Design+bags")).rows.length, 0);
        assert.equal((await fetch(base + "/scholar/" + draft.id)).status, 404);
        await post({ ...enroll, id: draft.id }, buyer, 403);
      } finally {
        disable.run(1);
      }
      await post({ ...enroll, id: draft.id }, buyer);
      await post({ action: "pause", id: draft.id, revision: 4 });
    },
  );
}
